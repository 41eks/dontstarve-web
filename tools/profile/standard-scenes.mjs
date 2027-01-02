import { readFileSync } from 'node:fs';

import { defineScene } from './scene-definition.mjs';

/** The work a pumpkin bomb does, whatever the action. */
const WORK_ACTIONS = ['CHOP', 'DIG', 'HAMMER', 'MINE'];

const happened = (scene, entity, name, test = () => true) =>
  scene.operations.some(op => op.entity === entity && op.name === name && test(op));

/** Whether one of `later` happened to the entity after one of `first` had. */
function followed({ operations }, entity, first, later) {
  const since = operations.findIndex(op => op.entity === entity && first.includes(op.name));
  return since >= 0 && operations.slice(since + 1).some(op => op.entity === entity && later.includes(op.name));
}

/** The tag of those the circles of Klaus's deer leave alone: himself and the deer (deer_fx.lua). */
const CIRCLE_PROOF = 'deergemresistance';
/** IGNORE_WALKABLE_PLATFORM_TAGS_ON_REMOVE of walkableplatform.lua: what a sinking boat leaves alone. */
const BOAT_PROOF = ['ignorewalkableplatforms', 'ignorewalkableplatformdrowning', 'flying'];

/** Whom the entity followed in the scene, and since which operation: won over by a gift, or by what the leader wears. */
function hired(scene, entity) {
  const since = scene.operations.findIndex(op => op.entity === entity && op.name === 'startfollowing');
  return since < 0 ? undefined : { leader: scene.operations[since].data?.leader?.entity, since };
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
    // A burnable cooker is itself the fire: it goes out when its fuel is spent, and is never burnt.
    applies: ({ components }) =>
      components.includes('burnable') && components.includes('propagator') && !components.includes('cooker'),
    // Burnt down, dead of its fire before that, as a rabbit, or lit by the heat and still there after it put itself out, as the
    // stagehand does.
    reached: (scene, entity) =>
      happened(scene, entity, 'onburnt') ||
      followed(scene, entity, ['onignite'], ['death']) ||
      (followed(scene, entity, ['burnable:StartWildfire'], ['onignite']) &&
        followed(scene, entity, ['onignite'], ['onextinguish']) &&
        scene.states.at(-1).entities.some(state => state.entity === entity && state.valid)),
  },
  freeze: {
    applies: ({ components, tags }) => components.includes('freezable') && !tags.includes(CIRCLE_PROOF),
    // Frozen until it thawed or a blow broke the ice.
    reached: (scene, entity) => followed(scene, entity, ['freeze'], ['unfreeze']),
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
  ignite: {
    // What burns alive: a building or an item burns down, which is `fire`.
    applies: ({ components, tags }) =>
      components.includes('burnable') && components.includes('health') && !tags.includes(CIRCLE_PROOF),
    // Until the fire went out, or it died of it.
    reached: (scene, entity) => followed(scene, entity, ['onignite'], ['onburnt', 'onextinguish', 'death']),
  },
  sinking: {
    applies: ({ components, tags }) =>
      (components.includes('inventoryitem') || tags.includes('structure')) &&
      !tags.some(tag => BOAT_PROOF.includes(tag)),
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

/** Those of the prefab that something in the scene spawned, as a plant its vines. */
const spawned = (scene, prefab) =>
  [...new Set(scene.operations.map(({ entity }) => entity))]
    .filter(id => id?.startsWith(`${prefab}#`))
    .map(id => ({ id }));

const reaches = (chain, traits, scenes = [], prefab) =>
  scenes.some(scene =>
    [
      ...scene.entities.filter(
        entity => entity.prefab !== undefined && (prefab === undefined || entity.prefab === prefab),
      ),
      ...(prefab === undefined ? [] : spawned(scene, prefab)),
    ].some(({ id }) => STANDARD_CHAINS[chain].reached(scene, id, traits)),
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

function base(
  name,
  { seed = 42, prefabFiles = [], animations = {}, extraModules = [], calls = {}, quiet = [], ...rest },
) {
  return defineScene(name, seed, {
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

/** `hire` wins `subject` over with `item`, it fights twice for its leader, `fight` ticks each, and `part` ends it. */
const hiredFights = (
  name,
  {
    prefab,
    item,
    hire,
    part,
    leaderTags,
    nearAt = [-8, 0, 0],
    fight = 240,
    contents: _contents,
    settle,
    calls,
    ...options
  },
) =>
  base(name, {
    ...options,
    noEvent: true,
    entities: [
      { id: 'subject', prefab, position: [0, 0, 0] },
      { id: 'near', prefab, position: nearAt },
      leader([3, 0, 0], leaderTags),
      item,
      { id: 'foe', health: 60, damage: 10, radius: 0.5, position: [6, 0, 0] },
      { id: 'prey', health: 60, damage: 10, radius: 0.5, position: [6, 0, 6] },
    ],
    steps: [
      { advance: settle },
      ...hire,
      { attack: ['foe', 'leader'] },
      { advance: fight },
      { target: ['leader', 'prey'] },
      { advance: fight },
      ...part,
    ],
    calls: { combat: ['DoAttack', 'GetAttacked_Internal', 'ShareTarget', 'SuggestTarget'], ...HIRED_CALLS, ...calls },
  });

/** The banks of a circle of deer_fx.lua and of what it spawns. */
const circleAnimations = names => Object.fromEntries(names.map(name => [`deer_${name}`, [`deer_${name}.zip`]]));

const BUILDERS = {
  /**
   * A pumpkin bomb 1 away. `far` stands outside its 3.5. `prepare` are the steps that let `subject` be worked, if it
   * cannot be from the start, and `at` moves all of it along x: the world itself is at 0, and in the blast there.
   */
  blast: ({ prefab, contents, settle, prepare = [], at = 0, prefabFiles = [], animations, ...options }) =>
    base('standard-blast', {
      ...options,
      entities: [
        { id: 'subject', prefab, position: [at, 0, 0] },
        { id: 'far', prefab, position: [at + 8, 0, 0] },
        ...contents.map(item => ({ id: item, prefab: item })),
        { id: 'bomb', prefab: 'pumpkin_bomb', position: [at + 1, 0, 0] },
      ],
      steps: [
        ...contents.map(item => ({ store: [item, 'subject'] })),
        { advance: settle },
        ...prepare,
        { call: ['bomb', 'ExplodeOnChew'] },
        { advance: 60 },
      ],
      prefabFiles: [...prefabFiles, 'prefabs/pumpkin_bomb.lua'],
      animations: { ...animations, pumpkin_bomb: ['pumpkin_bomb.zip'] },
    }),
  /**
   * A player with a spear's damage strikes it, and 3 s later kills it. `near` stands where it can come to its aid, `far`
   * beyond any call for help. The blow that kills is given wherever the fight has taken `subject`. `attackerComponents` are
   * more components of the player, for what a death does to those around it, `attackerTags` more tags: only one that is
   * `crazy` can strike a shadow creature. `attackerUserid` makes it one of AllPlayers,
   * for a brain that runs from the closest of them.
   */
  combat: ({ prefab, contents, settle, calls, attackerComponents, attackerTags = [], attackerUserid, ...options }) =>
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
          tags: ['character', ...attackerTags],
          health: 1000,
          damage: SPEAR_DAMAGE,
          radius: 0.5,
          position: [1.5, 0, 0],
          inventory: true,
          ...(attackerComponents ? { components: attackerComponents } : {}),
          ...(attackerUserid ? { userid: attackerUserid } : {}),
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
  /**
   * For what takes no heat, as a creature: a player sets it on fire, and it burns until the fire is out. `near` stands
   * where the fire hurts, `far` where it does not. No chain asks for this scene; it counts as `fire`.
   */
  setOnFire: ({ prefab, contents: _contents, settle, prepare = [], prefabFiles = [], animations, calls, ...options }) =>
    base('standard-set-on-fire', {
      ...options,
      noEvent: true,
      entities: [
        { id: 'subject', prefab, position: [0, 0, 0] },
        { id: 'near', prefab, position: [1.5, 0, 0] },
        { id: 'far', prefab, position: [40, 0, 0] },
        {
          id: 'igniter',
          player: true,
          tags: ['character'],
          health: 1000,
          damage: SPEAR_DAMAGE,
          radius: 0.5,
          position: [80, 0, 0],
          inventory: true,
        },
      ],
      // A character burns for 8 s, a large one for 10.
      steps: [{ advance: settle }, ...prepare, { ignite: ['subject', 'igniter'] }, { advance: 360 }],
      prefabFiles: [
        ...prefabFiles,
        'prefabs/character_fire.lua',
        'prefabs/fire.lua',
        'prefabs/firefx_light.lua',
        'prefabs/smoke_plant.lua',
      ],
      animations: { ...animations, fire_large_character: ['fire_large_character.zip'] },
      calls: { ...calls, health: ['DoFireDamage'] },
    }),
  /** A dwarf star 2 away burns it down, then a bomb takes what is left. `far` stands out of reach of star and fire. `prepare` as for `blast`. */
  fire: ({ prefab, contents, settle, prepare = [], prefabFiles = [], animations, calls, ...options }) =>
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
        ...prepare,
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
   * The ice circle of Klaus's blue deer, which chills each up to its own resistance. `subject` and `struck` are put into it
   * once it freezes: the one thaws after it, a blow of `attacker` breaks the other's ice. `far` stands outside.
   * `playerAt` is where the player stands, for what must come out at it before the circle finds it, and
   * `prepare` the steps before the circle freezes.
   */
  freeze: ({
    prefab,
    contents: _contents,
    settle,
    prepare = [],
    playerAt = [-12, 0, 0],
    prefabFiles = [],
    animations,
    calls,
    ...options
  }) =>
    base('standard-freeze', {
      ...options,
      noEvent: true,
      entities: [
        { id: 'circle', prefab: 'deer_ice_circle', position: [0, 0, 0] },
        { id: 'subject', prefab, position: [12, 0, 0] },
        { id: 'struck', prefab, position: [12, 0, 3] },
        { id: 'far', prefab, position: [16, 0, 0] },
        {
          id: 'attacker',
          player: true,
          tags: ['character'],
          health: 1000,
          damage: SPEAR_DAMAGE,
          radius: 0.5,
          position: playerAt,
        },
      ],
      steps: [
        // It grows by 2% of what is left to its 3 each tick.
        { advance: Math.max(settle, 60) },
        ...prepare,
        { call: ['circle', 'TriggerFX'] },
        { moveTo: ['subject', 0, 0, 0] },
        { moveTo: ['struck', 0, 0, 1.5] },
        { advance: 30 },
        { call: ['circle', 'KillFX'] },
        { advance: 10 },
        { hit: ['struck', 'attacker', SPEAR_DAMAGE] },
        // A second frozen and 10 thawing.
        { advance: 360 },
      ],
      prefabFiles: [...prefabFiles, 'prefabs/deer_fx.lua', 'prefabs/shatter.lua'],
      animations: {
        ...animations,
        ...circleAnimations(['ice_circle', 'ice_fx', 'ice_burst', 'ice_flakes']),
        frozen_shatter: ['frozen_shatter.zip'],
      },
      calls,
    }),
  /**
   * The fire circle of Klaus's red deer, which lights what has stood in it for a second; no star lights what is alive.
   * `subject` is put into it, and burns until its fire is out, for `burnFor` ticks at most. `far` stands outside.
   */
  ignite: ({ prefab, contents: _contents, settle, burnFor = 360, prefabFiles = [], animations, calls, ...options }) =>
    base('standard-ignite', {
      ...options,
      noEvent: true,
      entities: [
        { id: 'circle', prefab: 'deer_fire_circle', position: [0, 0, 0] },
        { id: 'subject', prefab, position: [12, 0, 0] },
        { id: 'far', prefab, position: [16, 0, 0] },
      ],
      steps: [
        { advance: Math.max(settle, 30) },
        { moveTo: ['subject', 0, 0, 0] },
        { advance: 40 },
        { call: ['circle', 'KillFX'] },
        // MakeLargeBurnableCharacter burns for 10 s.
        { advance: burnFor },
      ],
      prefabFiles: [
        ...prefabFiles,
        'prefabs/deer_fx.lua',
        'prefabs/fire.lua',
        'prefabs/character_fire.lua',
        'prefabs/firefx_light.lua',
        'prefabs/ash.lua',
      ],
      animations: {
        ...animations,
        ...circleAnimations(['fire_circle', 'fire_burst', 'fire_flakes']),
        fire: ['fire.zip'],
        fire_large_character: ['fire_large_character.zip'],
        ashes: ['ash.zip'],
      },
      calls: { health: ['DoFireDamage'], ...calls },
    }),
  /**
   * Hired with `gift`, it goes for what strikes its leader, then for what its leader targets, and leaves the leader who
   * strikes it. `near`, not hired, stays out of the first two fights and joins the third. `nearAt` puts it elsewhere: out
   * of reach of a gift that wins over those around as well.
   */
  hiredCombat: ({ gift, nearAt, ...options }) =>
    hiredFights('standard-hired-combat', {
      ...options,
      nearAt,
      item: { id: 'gift', prefab: gift },
      // It eats the gift first.
      hire: [{ give: ['gift', 'subject', 'leader'] }, { advance: 150 }],
      part: [
        // From further off it may have wandered out of earshot.
        ...(nearAt ? [{ moveTo: ['near', ...nearAt] }] : []),
        { hit: ['subject', 'leader', SPEAR_DAMAGE] },
        { advance: 90 },
      ],
    }),
  /**
   * The same two fights for a leader whose `hat` wins over what is around. Without it they are strangers again, and it goes
   * for them. No chain asks for this scene; it counts as `hiredCombat`.
   */
  hiredByHat: ({ hat, gift: _gift, leaderTags: _leaderTags, settle: _settle, ...options }) =>
    hiredFights('standard-hired-by-hat', {
      ...options,
      // It goes on winning over what comes near: `near` stays out of its reach however it wanders.
      nearAt: [-40, 0, 0],
      // The hat is on before anything can take its wearer for prey.
      settle: 0,
      item: { id: 'hat', prefab: hat },
      hire: [{ equip: ['hat', 'leader'] }, { advance: 90 }],
      part: [{ unequip: ['leader', 'HEAD'] }, { advance: 90 }],
    }),
  /**
   * Hired with `gift`, it starts to chop when its leader does, goes on with the next tree when the leader has stopped, and
   * leaves the last one standing to follow the leader away. `near`, not hired, chops nothing.
   */
  hiredWork: ({
    prefab,
    gift,
    leaderTags,
    nearAt = [-8, 0, 0],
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
        { id: 'near', prefab, position: nearAt },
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
  /**
   * Aboard a boat whose last health a leak takes. `sinkFor` is how long it goes on: 4 s after it went under, a creature
   * that can drown is washed ashore.
   */
  sinking: ({ prefab, contents, sinkFor = 240, prefabFiles = [], animations, settle: _settle, ...options }) =>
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
        { advance: sinkFor },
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
 * `leaderTags` besides the usual, and `hat` the one that does so for `hiredByHat`; `fight`
 * is how long it has to kill 60 health. `seed` is for what strikes by chance. `prefabFiles`, `animations` and the rest are
 * defineScene's: the prefab's own file and bank, and those of its contents, loot and children.
 */
export const standardScenes = (prefab, { chains, contents = [], settle = 5, ...options }) =>
  chains.map(chain => BUILDERS[chain]({ prefab, contents, settle, ...options }));
