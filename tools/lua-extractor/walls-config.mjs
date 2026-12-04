import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  hammerWorkable,
  one,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from './stickhead-signatures.mjs';

const instance = 'WallInstance';
/** walls.lua walldata, in its order: the wall_<name> and wall_<name>_item prefabs the file returns. */
const NAMES = ['stone', 'stone_2', 'wood', 'hay', 'ruins', 'ruins_2', 'moonrock', 'dreadstone', 'scrap'];
const FLAMMABLE = ['wood', 'hay'];
const wall = name => `wall_${name}`;
const item = name => `wall_${name}_item`;

const health = (from, to) => ({ field: ['health', 'ondelta', 'self', from, to] });
const dirty = { event: ['onispathfindingdirty'] };
const hit = { work: ['SetOnWorkCallback', 2] };
const finish = { work: ['SetOnFinishCallback', 0] };
/** Hammered out again at full health, which gives data.maxloots. */
const full = { component: ['health', 'SetPercent', 1] };
const repaired = { field: ['repairable', 'onrepaired', 'self'] };
const repairTest = { field: ['repairable', 'testvalidrepairfn', 'self'] };
/** Every percent in steps of 1%: the thresholds of resolveanimtoplay's table are read off these. */
const PERCENTS = Array.from({ length: 101 }, (_, i) => i / 100);
/** Where the full pose is sampled, in DST units. */
const SAMPLES = [
  [0.5, 0.5],
  [1.5, 0.5],
  [2.5, 0.5],
  [-3.5, 7.5],
  [12.5, -8.5],
  [101.5, 33.5],
];

const master = (prefab, name, options = {}) => ({
  name: `${prefab}-${name}`,
  prefab,
  master: true,
  seed: 42,
  spawnStubs: ['collapse_small'],
  ...options,
});
const player = (position, options = {}) => ({ position, ...options });

const profile = {
  file: 'prefabs/walls.lua',
  requires: ['prefabutil'],
  scenarios: [
    ...NAMES.flatMap(name => [
      { name: `${wall(name)}-client`, prefab: wall(name), master: false, seed: 42 },
      master(wall(name), 'master', { skins: true, steps: [hit, finish, full, finish, repaired] }),
      ...(FLAMMABLE.includes(name) ? [master(wall(name), 'master-2', { seed: 43 })] : []),
      { name: `${item(name)}-client`, prefab: item(name), master: false, seed: 42 },
      master(item(name), 'master', {
        skins: true,
        tuning: ['LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'],
        steps: [{ field: ['deployable', 'ondeploy', 'self', { x: 3.2, y: 0, z: -1.7 }, 'self'] }],
      }),
      ...(FLAMMABLE.includes(name) ? [master(item(name), 'master-2', { seed: 43 })] : []),
    ]),
    // The pose at each percent, then a wall breaking, being repaired and taking a hit while broken.
    master('wall_stone', 'percents', { steps: PERCENTS.map(percent => health(0.5, percent)) }),
    master('wall_stone', 'full', {
      steps: SAMPLES.flatMap(([x, z]) => [{ position: [x, 0, z] }, health(0.5, 1)]),
    }),
    master('wall_stone', 'broken', {
      position: [4.5, 0, -2.5],
      steps: [
        { task: true },
        { run: ['combat', 'SetKeepTargetFunction', 'self'] },
        health(0.5, 0),
        dirty,
        dirty,
        health(0, 0),
        { component: ['health', 'SetCurrentHealth', 0] },
        hit,
        { call: ['OnLoad', {}] },
        { field: ['repairable', 'onrepaired', 'self'] },
        dirty,
        health(0, 0.5),
        { call: ['OnLoad'] },
        { call: ['OnRemoveEntity'] },
      ],
    }),
    master('wall_stone_2', 'gridnudge', {
      position: [10.25, 0, -3.75],
      steps: [{ call: ['OnLoad', { gridnudge: true }] }],
    }),
    master('wall_stone_2', 'gridnudge-half', {
      position: [10.75, 0, -4],
      steps: [{ call: ['OnLoad', { gridnudge: true }] }],
    }),
    master('wall_stone', 'repair-standing', { steps: [repairTest] }),
    master('wall_stone', 'repair-above', { ground: 'above', steps: [health(0.5, 0), repairTest] }),
    master('wall_stone', 'repair-nowhere', { steps: [health(0.5, 0), repairTest] }),
    master('wall_stone', 'repair-blocked', {
      ground: 'visual',
      position: [4.5, 0, -2.5],
      findEntities: [
        player([4.5, 0, -2.5], { hidden: true }),
        player([4.5, 0, -2.5], { placer: true }),
        player([4.5, 0, -2.5], { parented: true }),
        player([5.2, 0, -2.5]),
        player([4.1, 0, -2.9]),
      ],
      steps: [health(0.5, 0), repairTest],
    }),
    master('wall_stone', 'repair-beside', {
      ground: 'visual',
      position: [4.5, 0, -2.5],
      findEntities: [player([5.2, 0, -2.5])],
      steps: [health(0.5, 0), repairTest],
    }),
  ],
  // resolveanimtoplay returns an entry of the file's `anims` table.
  clipDomains: source => {
    const table = source.slice(source.indexOf('local anims ='), source.indexOf('local function resolveanimtoplay'));
    const clips = [...table.matchAll(/"(\w+)"/g)].map(([, clip]) => clip);
    return { 'resolveanimtoplay(inst, new_percent)': clips, 'resolveanimtoplay(inst, healthpercent)': clips };
  },
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['Vector3', 'three'],
    [instance, '../walls'],
    ['WallPose', '../walls'],
  ],
};

const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected walls.lua ${what}: ${JSON.stringify(actual)}`);
  }
};
const returned = (recording, target, name) => firstArgs(ops(recording, target, name, { kind: 'return' }));
const has = (recording, name) => firstArgs(ops(recording, 'inst', 'AddComponent')).includes(name);

/** Each skin's build archive; its init_fn only sets the skin build over `build`, with `extra` calls allowed. */
function skinArchives(recording, build, extra = []) {
  return Object.fromEntries(
    recording.skins.map(({ name, operations }) => {
      const sets = operations.filter(op => op.name === 'SetSkin');
      const rest = operations.filter(op => op.name !== 'SetSkin' && !extra.includes(op.name));
      if (sets.length !== 1 || sets[0].args[1] !== build || rest.length) {
        throw new Error(`Unsupported ${name} init_fn`);
      }
      return [name, `dynamic/${sets[0].args[0]}.zip`];
    }),
  );
}

/** MakeSmallBurnable / MakeMediumBurnable and their propagator, or nothing. */
function burning(recordings, preset) {
  const [first] = recordings;
  if (!has(first, 'burnable')) {
    return {};
  }
  const read = name => ops(first, 'components.burnable', name, { kind: 'write' })[0]?.args[0];
  const flashpoints = recordings.map(recording =>
    ops(recording, 'components.propagator', 'flashpoint', { kind: 'write' }).map(op => op.args[0]),
  );
  return {
    burnable: {
      fxLevel: args(first, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(first, 'components.burnable', 'SetBurnTime')[0],
      ...(read('flammability') === undefined ? {} : { flammability: read('flammability') }),
      ...(read('nocharring') === undefined ? {} : { nocharring: read('nocharring') }),
      propagator: propagator(recordings, preset),
      // The wood wall draws its flashpoint again, as 30 + math.random() * 10.
      ...(flashpoints[0].length > 1 ? { flashpoint: woodFlashpoint(flashpoints) } : {}),
    },
  };
}

function woodFlashpoint(flashpoints) {
  const draws = flashpoints.map(writes => writes[1]);
  if (draws.some(value => !(value >= 30 && value <= 40)) || new Set(draws).size !== draws.length) {
    throw new Error(`Unexpected wood wall flashpoint ${draws}`);
  }
  return { base: 30, random: 10 };
}

function lightOverride(recording) {
  const calls = ops(recording, 'AnimState', 'SetSymbolLightOverride');
  return calls.length ? { symbolLightOverride: { symbol: calls[0].args[0], value: calls[0].args[1] } } : {};
}

function wallConfig(snapshot, find, name) {
  const prefab = wall(name);
  const client = find(`${prefab}-client`);
  const recordings = [find(`${prefab}-master`), ...(FLAMMABLE.includes(name) ? [find(`${prefab}-master-2`)] : [])];
  const [recording] = recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  same(animAssets(client), ['anim/wall.zip', `anim/${build}.zip`], `${prefab} assets`);
  same(args(client, 'AnimState', 'PlayAnimation'), ['half'], `${prefab} clip`);
  same(facings(client), 8, `${prefab} facings`);
  const maxhealth = args(recording, 'components.health', 'SetMaxHealth')[0];
  const absorb = ops(recording, 'components.health', 'SetAbsorptionAmountFromPlayer');
  const colour = ops(client, 'AnimState', 'SetMultColour');
  // onhammered drops max(1, floor(maxloots * percent)): one at the constructor's half health, then maxloots at full.
  const drops = firstArgs(ops(recording, 'components.lootdropper', 'SpawnLootPrefab'));
  const loot = [...new Set(drops)];
  same(loot.length, 1, `${prefab} loot`);
  const [hitSound, buildSound, ...sounds] = firstArgs(ops(recording, 'SoundEmitter', 'PlaySound'));
  same(sounds, [], `${prefab} sounds`);
  const materials = new Set(firstArgs(ops(recording, 'inst', 'SetMaterial', { entity: null })));
  same(materials.size, 1, `${prefab} collapse materials`);
  return {
    bank,
    build,
    archive: `${build}.zip`,
    animationArchive: `${bank}.zip`,
    ...(colour.length ? { multColour: colour[0].args.slice(0, 3) } : {}),
    ...lightOverride(client),
    tags: tags(client),
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physicsRadius: args(client, 'Physics', 'SetCapsule')[0],
    components: firstArgs(ops(recording, 'inst', 'AddComponent')),
    repairMaterial: ops(recording, 'components.repairable', 'repairmaterial', { kind: 'write' }).at(-1).args[0],
    maxhealth,
    health: args(recording, 'components.health', 'SetCurrentHealth')[0],
    nofadeout: written(recording, 'components.health', 'nofadeout'),
    canheal: written(recording, 'components.health', 'canheal'),
    ...(absorb.length ? { playerAbsorption: absorb[0].args[0] } : {}),
    ...(FLAMMABLE.includes(name)
      ? {}
      : { fireDamageScale: written(recording, 'components.health', 'fire_damage_scale') }),
    ...burning(recordings, 'large'),
    workable: hammerWorkable(recording, prefab),
    hauntCooldown: written(recording, 'components.hauntable', 'cooldown'),
    loot: loot[0],
    maxloots: drops.length - 1,
    collapseMaterial: [...materials][0],
    hitSound,
    buildSound,
    skins: skinArchives(recording, build),
  };
}

function itemConfig(snapshot, find, name) {
  const prefab = item(name);
  const client = find(`${prefab}-client`);
  const recordings = [find(`${prefab}-master`), ...(FLAMMABLE.includes(name) ? [find(`${prefab}-master-2`)] : [])];
  const [recording] = recordings;
  same(args(client, 'AnimState', 'PlayAnimation'), ['idle'], `${prefab} clip`);
  const spawned = one(recording, 'global', 'SpawnPrefab', { entity: 0 });
  same(spawned.args[0], wall(name), `${prefab} ondeploy`);
  same(one(recording, 'Physics', 'Teleport', { entity: null }).args, [3.5, 0, -1.5], `${prefab} ondeploy position`);
  const buildSound = one(recording, 'SoundEmitter', 'PlaySound', { entity: null }).args[0];
  // linked_skinname is the world wall's skin of the same build.
  const linkedSkins = Object.fromEntries(
    recording.skins.map(skin => [skin.name, skin.operations.find(op => op.name === 'linked_skinname').args[0]]),
  );
  const read = (component, field) => written(recording, `components.${component}`, field);
  return {
    wall: spawned.args[0],
    tags: tags(client),
    ...lightOverride(client),
    components: firstArgs(ops(recording, 'inst', 'AddComponent')),
    maxStack: read('stackable', 'maxsize'),
    sinks: ops(recording, 'components.inventoryitem', 'SetSinks').length === 1,
    repairer: {
      material: read('repairer', 'repairmaterial'),
      healthValue: read('repairer', 'healthrepairvalue'),
    },
    ...(has(recording, 'fuel') ? { fuel: read('fuel', 'fuelvalue') } : {}),
    ...burning(recordings, 'small'),
    deployMode: args(recording, 'components.deployable', 'SetDeployMode')[0],
    haunt: launchHaunt(recording),
    buildSound,
    skins: skinArchives(recording, wall(name), ['linked_skinname', 'ChangeImageName', 'IsFloating']),
    linkedSkins,
  };
}

/** The pose table of resolveanimtoplay: each clip's highest percent, from the recorded pose at every 1%. */
function healthAnims(find) {
  const percents = find('wall_stone-percents');
  const played = firstArgs(ops(percents, 'AnimState', 'PlayAnimation')).slice(1);
  same(played.length, PERCENTS.length, 'poses');
  const full = find('wall_stone-full');
  const variants = firstArgs(ops(full, 'AnimState', 'PushAnimation'));
  const anims = [];
  PERCENTS.forEach((percent, i) => {
    const clip = played[i].replace(/_hit$/, '');
    if (percent === 0 ? played[i] !== clip : played[i] !== `${clip}_hit`) {
      throw new Error(`Unexpected walls.lua pose ${played[i]} at ${percent}`);
    }
    if (anims.at(-1)?.clips[0] === clip) {
      anims.at(-1).threshold = percent;
    } else {
      anims.push({ threshold: percent, clips: [clip] });
    }
  });
  anims.at(-1).clips = [...new Set(variants)].sort();
  same(anims.at(-1).clips.length, 3, 'full poses');
  return { healthAnims: anims, fullSamples: SAMPLES.map(([x, z], i) => ({ x, z, clip: variants[i] })) };
}

function config(snapshot) {
  const find = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const walls = Object.fromEntries(NAMES.map(name => [wall(name), wallConfig(snapshot, find, name)]));
  const items = Object.fromEntries(NAMES.map(name => [item(name), itemConfig(snapshot, find, name)]));
  for (const name of NAMES) {
    const linked = items[item(name)];
    for (const [skin, world] of Object.entries(linked.linkedSkins)) {
      if (!Object.hasOwn(walls[wall(name)].skins, world)) {
        throw new Error(`${skin} links to the unknown skin ${world}`);
      }
    }
  }
  // itemfn's idle is the item's; the wall's clips must cover the eight facings.
  const placed = { ...snapshot, clipPlays: snapshot.clipPlays.filter(({ within }) => within !== 'itemfn') };
  const banks = Object.fromEntries(
    [...new Set(Object.values(walls).map(({ bank }) => bank))].map(bank => [
      bank,
      snapshotClips(placed, `anim/${bank}.zip`, bank, 8),
    ]),
  );
  const [shared, ...others] = Object.values(banks);
  for (const other of others) {
    same(other, shared, 'clips of another bank');
  }
  // `anim_to_play.."_hit"` is enumerated over every pose; the callbacks never hit a broken wall.
  same(Object.keys(shared.clipsNotInBank), ['broken_hit'], 'clips outside the bank');
  same(shared.dynamicClips, [], 'dynamic clips');

  const broken = find('wall_stone-broken');
  same(
    firstArgs(ops(broken, 'Physics', 'SetActive')),
    [true, false, false, true, true, false],
    'obstacle over a wall breaking',
  );
  const pathfinder = name => ops(broken, 'Pathfinder', name, { entity: 0 }).map(op => op.args);
  const at = [4.5, 0, -2.5];
  same(
    [pathfinder('AddWall'), pathfinder('RemoveWall')],
    [
      [at, at],
      [at, at],
    ],
    'path finding',
  );
  same(
    ['standing', 'above', 'nowhere', 'blocked', 'beside'].map(
      name => returned(find(`wall_stone-repair-${name}`), 'components.repairable', 'testvalidrepairfn')[0],
    ),
    [true, true, true, false, true],
    'repair tests',
  );
  same(
    ['gridnudge', 'gridnudge-half'].map(name => args(find(`wall_stone_2-${name}`), 'Transform', 'SetPosition')),
    [
      [10.5, 0, -3.5],
      [10.5, 0, -3.5],
    ],
    'grid nudge',
  );
  return {
    prefab: snapshot.prefab,
    facings: 8,
    initialClip: 'half',
    itemClip: 'idle',
    ...shared,
    ...healthAnims(find),
    repairSearchRadius: ops(find('wall_stone-repair-blocked'), 'global', 'FindEntities', { entity: 0 })[0].args[3],
    walls,
    items,
  };
}

const callback = { parameters: [instance], returnType: 'void' };
function signatures(snapshot) {
  const field = (component, name, parameters, returnType = 'void') => ({
    target: `components.${component}`,
    name,
    kind: 'write',
    parameters,
    returnType,
  });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      makeobstacle: callback,
      clearobstacle: callback,
      resolveanimtoplay: { parameters: [instance, 'number'], returnType: 'WallPose' },
      normalize: { parameters: ['number'], returnType: 'number' },
      itemfn: { parameters: [], returnType: 'ItemEntity' },
      fn: { parameters: [], returnType: instance },
    },
    registrations: [
      ...workableRegistrations(instance),
      { target: 'inst', name: 'DoTaskInTime', kind: 'call', state: 0, ...callback },
      { target: 'inst', name: 'ListenForEvent', kind: 'call', state: 'onispathfindingdirty', ...callback },
      { target: 'inst', name: 'OnRemoveEntity', kind: 'write', ...callback },
      ...persistRegistrations(instance, ['OnLoad']),
      field('repairable', 'onrepaired', [instance]),
      field('repairable', 'testvalidrepairfn', [instance], 'boolean'),
      field('combat', 'onhitfn', [instance]),
      field('health', 'ondelta', [instance, 'number', 'number']),
      field('deployable', 'ondeploy', ['ItemEntity', 'Vector3', 'unknown'], 'void'),
      {
        target: 'components.combat',
        name: 'SetKeepTargetFunction',
        kind: 'call',
        parameters: [],
        returnType: 'boolean',
      },
    ],
  });
}

export default {
  prefab: 'walls',
  profile,
  config,
  signatures,
  catalogSection: 'walls',
  // The save archive picker and the save converter read these rows.
  catalog: ({ walls }) =>
    Object.fromEntries(
      Object.entries(walls).map(([id, { archive, animationArchive, multColour, maxhealth, skins }]) => [
        id,
        {
          ...(animationArchive === 'wall.zip' ? {} : { animationArchive }),
          archive,
          ...(multColour ? { multColour } : {}),
          maxhealth,
          skinArchives: skins,
        },
      ]),
    ),
};
