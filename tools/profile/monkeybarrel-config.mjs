import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'MonkeyBarrelInstance';
const tuning = [
  'MONKEYBARREL_SPAWN_PERIOD',
  'MONKEYBARREL_REGEN_PERIOD',
  'MONKEYBARREL_CHILDREN',
  'MONKEYBARREL_ENABLED',
  'HAUNT_CHANCE_HALF',
  'HAUNT_SMALL',
];

const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  tuning,
  state: { isacidraining: false, ...options.state },
  ...options,
});

/**
 * prefabs/monkeybarrel.lua fn: the barrel that spawns monkeys, shakes, burns and can be hammered.
 * The scenarios run the periodic shake, the work callbacks, the danger / safe-to-spawn cycle and the acid-rain
 * response. Two seeds expose the max-children draw and the shake clip choice.
 */
const profile = {
  file: 'prefabs/monkeybarrel.lua',
  requires: ['util'],
  scenes: standardScenes('monkeybarrel', {
    chains: ['blast', 'fire'],
    extraModules: ['components/lootdropper', 'behaviours/faceentity', 'behaviours/follow'],
    prefabFiles: [
      'prefabs/monkeybarrel.lua',
      'prefabs/poop.lua',
      'prefabs/cave_banana_tree.lua',
      'prefabs/monkey.lua',
      'prefabs/ash.lua',
      'prefabs/fx.lua',
      'prefabs/flies.lua',
      'prefabs/veggies.lua',
    ],
    animations: {
      barrel: ['monkey_barrel.zip'],
      poop: ['poop.zip'],
      cave_banana: ['cave_banana.zip'],
      ashes: ['ash.zip'],
      kiki: ['kiki_basic.zip'],
      flies: ['flies.zip'],
      small_puff: ['smoke_puff_small.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      taskHandles: true,
      steps: [
        { random: 0.9, periodic: true },
        { random: 0.1, periodic: true },
      ],
    }),
    master('master-seed-43', 43, { steps: [{ periodic: true }] }),
    master('master-hit', 42, {
      taskHandles: true,
      steps: [{ work: ['SetOnWorkCallback'] }, { periodic: true }, { event: ['onignite'] }],
    }),
    master('master-hammered', 42, {
      taskHandles: true,
      spawnStubs: ['collapse_small'],
      steps: [{ work: ['SetOnFinishCallback'] }],
    }),
    master('master-danger', 42, {
      steps: [{ event: ['monkeydanger'] }, { task: true }, { event: ['safetospawn'] }],
    }),
    master('master-acid', 42, {
      taskHandles: true,
      state: { isacidraining: true },
      steps: [{ watch: ['isacidraining', true] }, { task: true }, { event: ['safetospawn'] }, { task: true }],
    }),
    master('master-preload', 42, {
      steps: [{ call: ['OnPreLoad', { childspawner: { timetonextspawn: 10, timetonextregen: 20 } }] }],
    }),
  ],
  typeImports: [[instance, '../monkeybarrel']],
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
  if (archives.length !== 1 || animation !== `anim/${build}.zip` || loop !== true || facings(client) !== 1) {
    throw new Error('Unsupported monkeybarrel art layout');
  }
  const [minimapIcon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [mass] = args(client, 'Physics', 'SetMass');
  const [capsuleRadius] = args(client, 'Physics', 'SetCapsule');
  const [spawnPeriod] = args(master, 'components.childspawner', 'SetSpawnPeriod');
  const [regenPeriod] = args(master, 'components.childspawner', 'SetRegenPeriod');
  const childname = written(master, 'components.childspawner', 'childname');
  const { min: childrenMin, max: childrenMax } = master.tuning.MONKEYBARREL_CHILDREN;
  const maxChildren = [master, otherSeed].map(
    recording => args(recording, 'components.childspawner', 'SetMaxChildren')[0],
  );
  if (
    spawnPeriod !== master.tuning.MONKEYBARREL_SPAWN_PERIOD ||
    regenPeriod !== master.tuning.MONKEYBARREL_REGEN_PERIOD ||
    childname !== 'monkey' ||
    maxChildren.some(value => !Number.isInteger(value) || value < childrenMin || value > childrenMax) ||
    maxChildren[0] === maxChildren[1]
  ) {
    throw new Error('Unexpected monkeybarrel child spawner or tuning values');
  }
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const [workLeft] = args(master, 'components.workable', 'SetWorkLeft');
  const [chanceLootTable] = args(master, 'components.lootdropper', 'SetChanceLootTable');
  const [lootTable, lootEntries] = ops(master, 'global', 'SetSharedLootTable', { entity: 0 })[0]?.args ?? [];
  const [hauntValue] = args(master, 'components.hauntable', 'SetHauntValue');
  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const [burnFx] = args(master, 'components.burnable', 'AddBurnFX');
  const shakePeriods = [master, otherSeed].map(
    recording => args(recording, 'inst', 'DoPeriodicTask', { kind: 'call' })[0],
  );
  if (
    workAction?.name !== 'ACTIONS.HAMMER' ||
    !Number.isSafeInteger(workLeft) ||
    chanceLootTable !== lootTable ||
    lootTable !== 'monkey_barrel' ||
    hauntValue !== master.tuning.HAUNT_SMALL ||
    shakePeriods.some(period => typeof period !== 'number' || period < 7 || period > 13)
  ) {
    throw new Error('Unexpected monkeybarrel workable, loot or tuning values');
  }
  const shakeClips = new Set(
    ops(master, 'AnimState', 'PlayAnimation')
      .map(op => op.args[0])
      .filter(clip => clip === 'move1' || clip === 'move2'),
  );
  if (shakeClips.size !== 2) {
    throw new Error(`Expected both shake clips, got ${JSON.stringify([...shakeClips])}`);
  }
  const dangerDelays = ops(recordings['master-danger'], 'inst', 'DoTaskInTime').map(op => op.args[0]);
  if (dangerDelays.some(delay => typeof delay !== 'number' || delay < 60 || delay > 120)) {
    throw new Error('Unexpected monkeybarrel danger delay');
  }
  const acidDelays = ops(recordings['master-acid'], 'inst', 'DoTaskInTime')
    .map(op => op.args[0])
    .filter(delay => delay < 60);
  if (acidDelays.some(delay => typeof delay !== 'number' || delay < 3 || delay > 10)) {
    throw new Error('Unexpected monkeybarrel acid response delay');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags: tags(client, snapshot.file),
    minimapIcon,
    physics: { radius: capsuleRadius, height: 2, mass },
    childspawner: {
      childname,
      minChildren: childrenMin,
      maxChildren: childrenMax,
      spawnPeriod,
      regenPeriod,
      enabled: master.tuning.MONKEYBARREL_ENABLED,
    },
    workable: { action: workAction.name.slice('ACTIONS.'.length), workLeft },
    loot: { table: lootTable, entries: lootEntries },
    hauntable: { hauntValue, chanceHalf: master.tuning.HAUNT_CHANCE_HALF },
    burnable: { fxLevel, burnTime, burnFx },
    propagator: propagator([master, otherSeed], 'large'),
    shake: { base: 10, variance: 3, clips: ['move1', 'move2', 'idle'] },
    dangerDelay: { min: 60, max: 120 },
    acidResponseDelay: { base: 3, span: 7 },
    events: firstArgs(ops(master, 'inst', 'ListenForEvent')),
    watches: firstArgs(ops(master, 'inst', 'WatchWorldState')),
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'monkeybarrel', profile, config, signatures };
