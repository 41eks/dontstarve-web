import { readFileSync } from 'node:fs';

import { defineScene } from './scene-definition.mjs';

/** The work a pumpkin bomb does, whatever the action. */
const WORK_ACTIONS = ['CHOP', 'DIG', 'HAMMER', 'MINE'];

const happened = (scene, entity, name, test = () => true) =>
  scene.operations.some(op => op.entity === entity && op.name === name && test(op));

/** Who the entity followed in the scene, and since which operation: only what a gift won over, after its `trade`. */
function hired(scene, entity) {
  const trade = scene.operations.findIndex(op => op.entity === entity && op.name === 'trade');
  const giver = scene.operations[trade]?.data?.giver?.entity;
  const follows = scene.operations.some(
    op => op.entity === entity && op.name === 'startfollowing' && op.data?.leader?.entity === giver,
  );
  return giver !== undefined && follows ? { leader: giver, since: trade } : undefined;
}

/** A gift makes it follow the giver. A beefalo trades too, but follows its bell. */
const canBeHired = ({ components }) =>
  ['combat', 'follower', 'trader'].every(name => components.includes(name)) && !components.includes('rideable');

/**
 * The chains several real entities share, by name. `applies` tells from what a prefab puts on its inst whether the chain
 * can reach it, and `reached`, from what a scene recorded and not from its name, whether it did reach an entity.
 */
export const STANDARD_CHAINS = {
  blast: {
    applies: ({ components, workActions }) =>
      components.includes('workable') && workActions.some(action => WORK_ACTIONS.includes(action)),
    reached: (scene, entity) =>
      happened(scene, entity, 'workable:WorkedBy', ({ args }) => {
        const worker = scene.entities.find(({ id }) => id === args[0]?.entity);
        return worker?.prefab === 'pumpkin_bomb';
      }),
  },
  combat: {
    applies: ({ components }) => components.includes('combat') && components.includes('health'),
    // Struck by another entity, and killed unless a minimum of health keeps it alive.
    reached: (scene, entity, { immortal }) =>
      happened(
        scene,
        entity,
        'attacked',
        ({ data }) => data?.attacker?.entity !== undefined && data.attacker.entity !== entity,
      ) &&
      (immortal || happened(scene, entity, 'death')),
  },
  fire: {
    applies: ({ components }) => components.includes('burnable') && components.includes('propagator'),
    reached: (scene, entity) => happened(scene, entity, 'onburnt'),
  },
  hiredCombat: {
    applies: canBeHired,
    // It strikes, as a follower, what struck its leader.
    reached: (scene, entity) => {
      const hire = hired(scene, entity);
      const struckBy = (op, id) => op.name === 'attacked' && op.data?.attacker?.entity === id;
      return scene.operations.some(
        (op, index) =>
          hire !== undefined &&
          index > hire.since &&
          op.entity !== hire.leader &&
          struckBy(op, entity) &&
          scene.operations
            .slice(hire.since, index)
            .some(earlier => earlier.entity === hire.leader && struckBy(earlier, op.entity)),
      );
    },
  },
  hiredWork: {
    applies: traits => canBeHired(traits) && traits.graphActions.includes('CHOP'),
    // It fells a tree for its leader.
    reached: (scene, entity) => {
      const hire = hired(scene, entity);
      return scene.operations.some(
        (op, index) =>
          hire !== undefined && index > hire.since && op.name === 'workfinished' && op.data?.worker?.entity === entity,
      );
    },
  },
  sinking: {
    applies: ({ components, tags }) => components.includes('inventoryitem') || tags.includes('structure'),
    reached: (scene, entity) => happened(scene, entity, 'onsink'),
  },
};

/** What the prefab puts on its inst: from its MasterSim scenarios, or for a profile of scenes alone from those. */
export function prefabTraits({ prefab, recordings = [], traits, declarations }) {
  const own = recordings
    .filter(({ scenario }) => scenario.master && (scenario.prefab ?? prefab) === prefab)
    .flatMap(({ entity, operations }) => operations.filter(op => op.entity === entity && op.kind === 'call'));
  const names = name => own.filter(op => op.name === name).map(({ args }) => args[0]);
  return {
    components: [...new Set([...names('AddComponent'), ...(traits?.components ?? [])])],
    tags: [...new Set([...names('AddTag'), ...(traits?.structure ? ['structure'] : [])])],
    workActions: [
      ...new Set([
        ...names('SetWorkAction').map(action => String(action?.name ?? action).replace(/^ACTIONS\./, '')),
        ...(traits?.workAction ? [traits.workAction] : []),
      ]),
    ],
    // The actions its stategraphs handle.
    graphActions: [
      ...new Set(
        (declarations?.stategraphs ?? [])
          .flatMap(({ graphs }) => graphs)
          .flatMap(({ actions }) => actions.map(({ action }) => String(action).replace(/^ACTIONS\./, ''))),
      ),
    ],
    immortal: names('SetMinHealth').some(health => health > 0),
  };
}

const reaches = (chain, traits, scenes = [], prefab) =>
  scenes.some(scene =>
    scene.entities.some(
      entity =>
        entity.prefab !== undefined &&
        (prefab === undefined || entity.prefab === prefab) &&
        STANDARD_CHAINS[chain].reached(scene, entity.id, traits),
    ),
  );

/**
 * The chains that apply to the snapshot's prefab and that no scene of it reaches it with. `references` names, by chain,
 * the profile whose scene has recorded it instead: of this prefab, or of one that shares all its callbacks.
 */
export function missingStandardScenes(snapshot, references = {}, read = readSnapshot) {
  const traits = prefabTraits(snapshot);
  for (const [chain, profile] of Object.entries(references)) {
    if (!STANDARD_CHAINS[chain]?.applies(traits)) {
      throw new Error(`${snapshot.prefab} refers to ${profile} for "${chain}", which does not apply to it`);
    }
    if (!reaches(chain, traits, read(profile).scenes)) {
      throw new Error(`${snapshot.prefab} refers to ${profile} for "${chain}", which no scene of it reaches`);
    }
  }
  return Object.keys(STANDARD_CHAINS).filter(
    chain =>
      STANDARD_CHAINS[chain].applies(traits) &&
      !Object.hasOwn(references, chain) &&
      !reaches(chain, traits, snapshot.scenes, snapshot.prefab),
  );
}

function readSnapshot(prefab) {
  return JSON.parse(readFileSync(new URL(`snapshots/${prefab}.json`, import.meta.url), 'utf8'));
}

const EXEMPT_FILE = new URL('standard-scenes-exempt.json', import.meta.url);
/** The chains each prefab profiled before this check still lacks. Entries only go: port or change one, and record them. */
export const readExempt = () => JSON.parse(readFileSync(EXEMPT_FILE, 'utf8'));

/** Why the snapshot fails the check, or undefined: a chain neither recorded nor exempt, or an exemption without use. */
export function standardScenesProblem(snapshot, references, exempt = readExempt()) {
  const missing = missingStandardScenes(snapshot, references);
  const allowed = exempt[snapshot.prefab] ?? [];
  const lacking = missing.filter(chain => !allowed.includes(chain));
  if (lacking.length) {
    return `${snapshot.prefab} has no scene for ${lacking.join(', ')}: add standardScenes, or name the profile that has it in standardSceneReferences`;
  }
  const stale = allowed.filter(chain => !missing.includes(chain));
  return stale.length
    ? `${snapshot.prefab} no longer lacks ${stale.join(', ')}: take it out of standard-scenes-exempt.json`
    : undefined;
}

/** TUNING.SPEAR_DAMAGE. */
const SPEAR_DAMAGE = 34;

/** The player who hires `subject` with a gift, and whom it can remember. */
const leader = (position, tags = []) => ({
  id: 'leader',
  player: true,
  userid: 'KU_leader',
  tags: ['character', ...tags],
  health: 1000,
  damage: SPEAR_DAMAGE,
  radius: 0.5,
  position,
  inventory: true,
  components: ['leader'],
});
/** What the scenes of a hired one record besides: the gift, and who follows whom. */
const HIRED_CALLS = { trader: ['AcceptGift'], follower: ['SetLeader', 'AddLoyaltyTime'] };

const LOOT = ['boards', 'charcoal', 'cutstone', 'twigs'];

function base(name, { prefabFiles = [], animations = {}, extraModules = [], calls = {}, quiet = [], ...rest }) {
  return defineScene(name, 42, {
    ...rest,
    // The loot of a building is that of its recipe, and cooking.lua reads the tiles that fish live in.
    extraModules: ['tiledefs', 'recipes', 'ocean_util', 'prefabutil', ...extraModules],
    prefabFiles: [
      ...new Set([
        'prefabs/structure_collapse_fx.lua',
        'prefabs/container_classified.lua',
        ...LOOT.map(item => `prefabs/${item}.lua`),
        ...prefabFiles,
      ]),
    ],
    animations: { ...Object.fromEntries(LOOT.map(item => [item, [`${item}.zip`]])), ...animations },
    calls: {
      workable: ['WorkedBy', 'Destroy'],
      burnable: ['StartWildfire', 'Ignite', 'Extinguish'],
      container: ['DropEverything'],
      lootdropper: ['DropLoot'],
      inventoryitem: ['SetLanded'],
      ...calls,
    },
    quiet: ['perishchange', 'percentusedchange', 'stopturning', ...quiet],
  });
}

const BUILDERS = {
  /** A pumpkin bomb 1 away. `far` stands outside its 3.5. */
  blast: ({ prefab, contents, settle, prefabFiles = [], animations, ...options }) =>
    base('standard-blast', {
      ...options,
      entities: [
        { id: 'subject', prefab, position: [0, 0, 0] },
        { id: 'far', prefab, position: [8, 0, 0] },
        ...contents.map(item => ({ id: item, prefab: item })),
        { id: 'bomb', prefab: 'pumpkin_bomb', position: [1, 0, 0] },
      ],
      steps: [
        ...contents.map(item => ({ store: [item, 'subject'] })),
        { advance: settle },
        { call: ['bomb', 'ExplodeOnChew'] },
        { advance: 60 },
      ],
      prefabFiles: [...prefabFiles, 'prefabs/pumpkin_bomb.lua'],
      animations: { ...animations, pumpkin_bomb: ['pumpkin_bomb.zip'] },
    }),
  /**
   * A player with a spear's damage strikes it, and 3 s later kills it. `near` stands where it can come to its aid, `far`
   * beyond any call for help. The blow that kills is given wherever the fight has taken `subject`.
   */
  combat: ({ prefab, contents, settle, calls, ...options }) =>
    base('standard-combat', {
      ...options,
      noEvent: true,
      entities: [
        { id: 'subject', prefab, position: [0, 0, 0] },
        { id: 'near', prefab, position: [-6, 0, 0] },
        { id: 'far', prefab, position: [80, 0, 0] },
        ...contents.map(item => ({ id: item, prefab: item })),
        {
          id: 'attacker',
          player: true,
          tags: ['character'],
          health: 1000,
          damage: SPEAR_DAMAGE,
          radius: 0.5,
          position: [1.5, 0, 0],
          inventory: true,
        },
      ],
      steps: [
        ...contents.map(item => ({ store: [item, 'subject'] })),
        { advance: settle },
        { attack: ['attacker', 'subject'] },
        { advance: 90 },
        { health: ['subject', 1] },
        { hit: ['subject', 'attacker', SPEAR_DAMAGE] },
        { advance: 90 },
      ],
      calls: { combat: ['DoAttack', 'GetAttacked_Internal', 'ShareTarget'], ...calls },
    }),
  /** A dwarf star 2 away burns it down, then a bomb takes what is left. `far` stands out of reach of star and fire. */
  fire: ({ prefab, contents, settle, prefabFiles = [], animations, calls, ...options }) =>
    base('standard-fire', {
      ...options,
      entities: [
        { id: 'star', prefab: 'stafflight', position: [0, 0, 0] },
        { id: 'subject', prefab, position: [2, 0, 0] },
        { id: 'far', prefab, position: [20, 0, 0] },
        ...contents.map(item => ({ id: item, prefab: item })),
        { id: 'bomb', prefab: 'pumpkin_bomb', position: [60, 0, 0] },
      ],
      steps: [
        ...contents.map(item => ({ store: [item, 'subject'] })),
        { advance: settle },
        // Smoldering takes up to 45 s here, the fire of a building 20 s more.
        { advance: 2400 },
        { moveTo: ['bomb', 3, 0, 0] },
        { call: ['bomb', 'ExplodeOnChew'] },
        { advance: 60 },
      ],
      prefabFiles: [
        ...prefabFiles,
        'prefabs/stafflight.lua',
        'prefabs/fire.lua',
        'prefabs/firefx_light.lua',
        'prefabs/smoke_plant.lua',
        'prefabs/pumpkin_bomb.lua',
      ],
      animations: { ...animations, star_hot: ['star_hot.zip'], pumpkin_bomb: ['pumpkin_bomb.zip'] },
      calls: { ...calls, propagator: ['AddHeat'] },
    }),
  /**
   * Hired with `gift`, it goes for what strikes its leader, then for what its leader targets, and leaves the leader who
   * strikes it. `near`, not hired, stays out of the first two fights and joins the third.
   */
  hiredCombat: ({ prefab, gift, leaderTags, contents: _contents, settle, calls, ...options }) =>
    base('standard-hired-combat', {
      ...options,
      noEvent: true,
      entities: [
        { id: 'subject', prefab, position: [0, 0, 0] },
        { id: 'near', prefab, position: [-8, 0, 0] },
        leader([3, 0, 0], leaderTags),
        { id: 'gift', prefab: gift },
        { id: 'foe', health: 60, damage: 10, radius: 0.5, position: [6, 0, 0] },
        { id: 'prey', health: 60, damage: 10, radius: 0.5, position: [6, 0, 6] },
      ],
      steps: [
        { advance: settle },
        { give: ['gift', 'subject', 'leader'] },
        // It eats the gift first.
        { advance: 150 },
        { attack: ['foe', 'leader'] },
        { advance: 240 },
        { target: ['leader', 'prey'] },
        { advance: 240 },
        { hit: ['subject', 'leader', SPEAR_DAMAGE] },
        { advance: 90 },
      ],
      calls: { combat: ['DoAttack', 'GetAttacked_Internal', 'ShareTarget', 'SuggestTarget'], ...HIRED_CALLS, ...calls },
    }),
  /**
   * Hired with `gift`, it starts to chop when its leader does, goes on with the next tree when the leader has stopped, and
   * leaves the last one standing to follow the leader away. `near`, not hired, chops nothing.
   */
  hiredWork: ({
    prefab,
    gift,
    leaderTags,
    contents: _contents,
    settle,
    calls,
    prefabFiles = [],
    animations,
    ...options
  }) =>
    base('standard-hired-work', {
      ...options,
      noEvent: true,
      positions: true,
      entities: [
        { id: 'subject', prefab, position: [0, 0, 0] },
        { id: 'near', prefab, position: [-8, 0, 0] },
        leader([3, 0, 0], leaderTags),
        { id: 'gift', prefab: gift },
        { id: 'tree', prefab: 'evergreen_short', position: [3, 0, 4] },
        { id: 'next', prefab: 'evergreen_short', position: [6, 0, 5] },
        { id: 'last', prefab: 'evergreen_tall', position: [9, 0, 4] },
      ],
      steps: [
        { advance: settle },
        { give: ['gift', 'subject', 'leader'] },
        // It eats the gift first.
        { advance: 150 },
        { stateTags: ['leader', 'chopping'] },
        { advance: 30 },
        { stateTags: ['leader'] },
        { advance: 420 },
        { moveTo: ['leader', -25, 0, 0] },
        { advance: 150 },
      ],
      prefabFiles: [
        ...prefabFiles,
        'prefabs/evergreens.lua',
        'prefabs/log.lua',
        'prefabs/pinecone.lua',
        'prefabs/fx.lua',
      ],
      animations: {
        ...animations,
        evergreen_short: ['evergreen_short_normal.zip', 'evergreen_tall_old.zip'],
        log: ['log.zip'],
        pinecone: ['pinecone.zip'],
      },
      calls: { workable: ['WorkedBy'], ...HIRED_CALLS, ...calls },
    }),
  /** Aboard a boat whose last health a leak takes. */
  sinking: ({ prefab, contents, prefabFiles = [], animations, settle: _settle, ...options }) =>
    base('standard-sinking', {
      ...options,
      ocean: true,
      entities: [
        { id: 'boat', prefab: 'boat' },
        { id: 'subject', prefab, position: [1.5, 0, 0] },
        ...contents.map(item => ({ id: item, prefab: item })),
      ],
      steps: [
        ...contents.map(item => ({ store: [item, 'subject'] })),
        { advance: 5 },
        { health: ['boat', 1] },
        { leak: ['boat', 'med_leak', -1, -1] },
        { advance: 240 },
      ],
      prefabFiles: [
        ...prefabFiles,
        'prefabs/boat.lua',
        'prefabs/boatlip.lua',
        'prefabs/walkingplank.lua',
        'prefabs/burnable_locator_medium.lua',
        'prefabs/boat_leak.lua',
        'prefabs/fx.lua',
      ],
      animations: {
        ...animations,
        boat_01: ['boat_test.zip'],
        plank: ['boat_plank.zip'],
        boat_leak: ['boat_leak.zip'],
      },
    }),
};

/**
 * The standard scenes of `prefab` for `chains`: `subject` is the prefab, `contents` the items it holds, and `settle` the
 * ticks before anything happens to it, for what its init tasks do. `gift` is the item that hires it, from a player with
 * `leaderTags` besides the usual. `prefabFiles`, `animations` and the rest are
 * defineScene's: the prefab's own file and bank, and those of its contents, loot and children.
 */
export const standardScenes = (prefab, { chains, contents = [], settle = 5, ...options }) =>
  chains.map(chain => BUILDERS[chain]({ prefab, contents, settle, ...options }));
