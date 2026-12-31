import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'PetrifiedTreeInstance';
const SIZES = [4, 3, 1, 2];
const tuning = [
  'ROCKS_MINE',
  'ROCKS_MINE_MED',
  'ROCKS_MINE_LOW',
  'PETRIFIED_TREE_OLD',
  'PETRIFIED_TREE_TALL',
  'PETRIFIED_TREE_SMALL',
  'PETRIFIED_TREE_NORMAL',
  'MINE_SPOOKED_MULT_HIGH',
  'MINE_SPOOKED_MULT_LOW',
];

/**
 * prefabs/rocks.lua rock_petrified_tree through rock_petrified_tree_common. No SG or brain. The load scenario
 * calls OnLoad with each saved size, so every setPetrifiedTreeSize branch runs; a MasterSim mines one out for
 * OnWork's drop and cloud branch; the client records the art.
 */
const profile = {
  file: 'prefabs/rocks.lua',
  scenes: standardScenes('rock_petrified_tree', {
    chains: ['blast'],
    prefabFiles: ['prefabs/rocks.lua', 'prefabs/veggies.lua', 'prefabs/rock_break_fx.lua', 'prefabs/inv_rocks.lua'],
    animations: {
      petrified_tree_tall: ['petrified_tree_tall.zip'],
      petrified_tree_short: ['petrified_tree_short.zip'],
      farm_plant_seeds: ['farm_plant_seeds.zip'],
      rocks: ['rocks.zip'],
    },
    extraModules: ['components/lootdropper'],
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, tuning },
    {
      name: 'master-load',
      master: true,
      seed: 42,
      tuning,
      steps: SIZES.map(treeSize => ({ call: ['OnLoad', { treeSize }] })),
    },
    {
      name: 'master-work',
      master: true,
      seed: 42,
      tuning,
      spawnStubs: ['rock_break_fx', 'collapse_small'],
      steps: [{ work: ['SetOnWorkCallback', 0] }],
    },
    { name: 'master-save', master: true, seed: 42, tuning, steps: [{ save: {} }] },
  ],
  typeImports: [[instance, '../rocks']],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const client = recordings.client;
  const master = recordings.master;
  const load = recordings['master-load'];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const queued = firstArgs(ops(client, 'AnimState', 'PushAnimation'));
  const archives = animAssets(client);
  const [animation] = archives;
  if (!archives.includes(`anim/${build}.zip`) || archives.length !== 4 || facings(client) !== 1) {
    throw new Error('Unsupported rock_petrified_tree art layout');
  }
  const [minimapIcon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const tables = Object.fromEntries(
    ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).map(op => [op.args[0], op.args[1]]),
  );
  // The first entries are the constructor's default art and its random size; the last four are OnLoad's 4, 3, 1, 2.
  const builds = firstArgs(ops(load, 'AnimState', 'SetBuild')).slice(-SIZES.length);
  const banks = firstArgs(ops(load, 'AnimState', 'SetBank')).slice(-SIZES.length);
  const lootTables = firstArgs(ops(load, 'components.lootdropper', 'SetChanceLootTable')).slice(-SIZES.length);
  const workLefts = ops(load, 'components.workable', 'SetWorkLeft')
    .map(op => op.args[0])
    .slice(-SIZES.length);
  const capsules = ops(load, 'Physics', 'SetCapsule')
    .map(op => op.args)
    .slice(-SIZES.length);
  // baserock_fn writes the initial clip, then the random-size path overwrites it with full.
  const scrapbookAnim = ops(master, 'inst', 'scrapbook_anim', { kind: 'write' }).at(-1)?.args[0];
  const scrapbookBank = written(master, 'inst', 'scrapbook_bank');
  const scrapbookBuild = written(master, 'inst', 'scrapbook_build');
  if (
    builds.length !== SIZES.length ||
    banks.length !== SIZES.length ||
    lootTables.length !== SIZES.length ||
    workLefts.length !== SIZES.length ||
    capsules.length !== SIZES.length
  ) {
    throw new Error('Expected one petrified tree configuration per size');
  }
  const sizes = Object.fromEntries(
    SIZES.map((size, index) => [
      size,
      {
        build: builds[index].replace(/\.zip$/, ''),
        bank: banks[index],
        loot: lootTables[index],
        work: workLefts[index],
        capsule: capsules[index][0],
        height: capsules[index][1],
      },
    ]),
  );
  for (const size of SIZES) {
    if (tables[sizes[size].loot] === undefined) {
      throw new Error(`Missing loot table ${sizes[size].loot}`);
    }
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    buildArchives: archives.map(archiveName),
    bank,
    build,
    initialClips: [{ name: initialClip, loop: loop ?? false }, ...queued.map(name => ({ name, loop: false }))],
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags: tags(client, snapshot.file),
    minimapIcon,
    workable: { action: workAction.name.slice('ACTIONS.'.length) },
    lootTables: tables,
    sizes,
    scrapbook: { anim: scrapbookAnim, bank: scrapbookBank, build: scrapbookBuild },
    lunarHail: 4,
    tuning: master.tuning,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      rock_petrified_tree_common: { parameters: ['unknown'], returnType: instance },
    },
  });
}

export default { prefab: 'rock_petrified_tree', profile, config, signatures };
