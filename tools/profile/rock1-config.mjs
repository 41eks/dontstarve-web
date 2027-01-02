import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  snapshotClips,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'RockInstance';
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
 * prefabs/rocks.lua rock1_fn through baserock_fn. No SG or brain. The MasterSim works the rock down
 * through the med and low poses and then mines it out, so the work callback's drop and remove run. A second seed
 * exposes the random tint. Every SetSharedLootTable runs at file load, so the one snapshot carries all the rock
 * tables.
 */
const profile = {
  file: 'prefabs/rocks.lua',
  scenes: standardScenes('rock1', {
    chains: ['blast'],
    prefabFiles: ['prefabs/rocks.lua'],
    animations: { rock: ['rock.zip'] },
    extraModules: ['components/lootdropper'],
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      tuning,
      spawnStubs: ['rock_break_fx'],
      steps: [
        { work: ['SetOnWorkCallback', 3] },
        { work: ['SetOnWorkCallback', 1] },
        { work: ['SetOnWorkCallback', 0] },
      ],
    },
    { name: 'master-seed-43', master: true, seed: 43, tuning },
  ],
  typeImports: [[instance, '../rocks']],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const client = recordings.client;
  const master = recordings.master;
  const otherSeed = recordings['master-seed-43'];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  if (archives.length !== 1 || animation !== `anim/${build}.zip` || facings(client) !== 1) {
    throw new Error('Unsupported rock1 art layout');
  }
  const [minimapIcon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const [workLeft] = args(master, 'components.workable', 'SetWorkLeft', { kind: 'call' });
  const [chanceLootTable] = args(master, 'components.lootdropper', 'SetChanceLootTable');
  const [hauntCooldown] = args(master, 'components.hauntable', 'cooldown', { kind: 'write' });
  const tables = Object.fromEntries(
    ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).map(op => [op.args[0], op.args[1]]),
  );
  if (chanceLootTable !== 'rock1' || tables.rock1 === undefined) {
    throw new Error('Expected rock1 to use its shared loot table');
  }
  const colours = [master, otherSeed].map(recording => args(recording, 'AnimState', 'SetMultColour')[0]);
  if (colours.some(colour => typeof colour !== 'number' || colour < 0.5 || colour >= 1) || colours[0] === colours[1]) {
    throw new Error('Unexpected rock1 tint draws');
  }
  const workClips = [
    ...new Set(
      ops(master, 'AnimState', 'PlayAnimation')
        .map(op => op.args[0])
        .filter(clip => ['full', 'med', 'low'].includes(clip)),
    ),
  ];
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    // Lua omits the loop argument, which the engine defaults to false.
    loop: loop ?? false,
    ...snapshotClips(snapshot, animation, bank, 1),
    facings: 1,
    tags: tagsOf(client, snapshot.file),
    minimapIcon,
    workable: { action: workAction.name.slice('ACTIONS.'.length), workLeft },
    lootTables: tables,
    hauntable: { cooldown: hauntCooldown },
    tint: { base: 0.5, span: 0.5 },
    workClips,
    tuning: master.tuning,
  };
}

const tagsOf = (recording, file) => firstArgs(ops(recording, 'inst', 'AddTag').filter(op => op.source.file === file));

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      rock1_fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'rock1', profile, config, signatures };
