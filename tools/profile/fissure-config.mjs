import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { fissureScenes } from './nightmare-scenes.mjs';

const instance = 'FissureInstance';
const FISSURES = ['fissure', 'fissure_lower', 'fissure_grottowar'];
const FX_FILE = 'prefabs/nightmarelightfx.lua';
const PHASES = ['calm', 'warn', 'wild', 'dawn'];
const tuning = [
  'NIGHTMAREFISSURE_RELEASE_TIME',
  'NIGHTMAREFISSURE_REGEN_TIME',
  'NIGHTMAREFISSURE_MAXCHILDREN',
  'NIGHTMAREFISSURE_ENABLED',
  'FISSURE_DREADSTONE_WORK',
  'RUINSNIGHTMARE_SPAWN_CHANCE',
  'RUINSNIGHTMARE_SPAWN_CHANCE_RIFTS',
];
const manager = {
  shadowthrallmanager: [
    'GetControlledFissure',
    'RegisterFissure',
    'UnregisterFissure',
    'OnFissureAnimationsFinished',
    'OnFissureMinedFinished',
  ],
};
const call = (...values) => ({ call: values });
const phaseChanged = (phase, instant) => call('OnNightmarePhaseChanged', phase, instant);
const watch = phase => ({ watch: ['nightmarephase', phase] });
/** The newest one-shot task: the delayed ShowPhaseState, or the 7-frame dreadstone task. */
const task = { task: true };
const light = { periodic: true };
const rareChild = (random, target) => ({ run: ['childspawner', 'SetRareChild', 'self', false, target], random });
const event = name => ({ event: [name] });
const world = (phase, state = {}) => ({ nightmarephase: phase, isnightmarecalm: phase === 'calm', ...state });
const master = (name, seed, phase, steps = [], options = {}) => ({
  name,
  master: true,
  seed,
  state: world(phase),
  taskHandles: true,
  tuning,
  spawnStubs: ['dreadstone_spawn_fx'],
  // workable:CanBeWorked: no dreadstone stands, or it was mined out.
  queries: { workable: { CanBeWorked: false } },
  steps,
  ...options,
});
const CHILD = ['combat', 'lootdropper', 'health'];

/**
 * prefabs/nightmarefissure.lua Make for its three prefabs. There is no stategraph (stategraphs/SGfissure.lua is loaded
 * by nothing) and no brain: `states` and its callbacks run from the world state, tasks, the animover listener and the
 * shadowthrallmanager, whose five methods are recorded stand-ins.
 */
const profile = {
  file: 'prefabs/nightmarefissure.lua',
  prefabFiles: [FX_FILE],
  requires: ['strings', 'util', 'simutil', 'componentutil'],
  prefabConstants: ['MAX_LIGHT_ON_FRAME', 'MAX_LIGHT_OFF_FRAME'],
  scenes: fissureScenes,
  scenarios: [
    ...FISSURES.map(prefab => ({
      name: prefab === 'fissure' ? 'client' : `${prefab}-client`,
      prefab,
      master: false,
      seed: 42,
      taskHandles: true,
      steps: prefab === 'fissure' ? [event('lightdirty')] : [],
    })),
    // The whole nightmare cycle, each change after its random delay; the light fades one frame, and the calm one to its
    // last frame, which cancels its task.
    master('master', 42, 'calm', [
      { save: true },
      { childrenOutside: [CHILD, []] },
      ...['warn', 'wild', 'dawn', 'calm'].flatMap(phase => [watch(phase), task, light]),
      light,
      light,
      rareChild(0.4),
      rareChild(0.41),
      call('OnEntitySleep'),
      call('OnEntityWake'),
    ]),
    // A second change before the first one's delay runs cancels it.
    master('master-replaced-phase', 43, 'warn', [watch('wild'), watch('dawn'), task]),
    // Each phase the fissure is made in, and an asleep one that follows the phase at once.
    ...PHASES.slice(2).map((phase, i) =>
      master(`master-${phase}`, 44 + i, phase, [call('OnEntitySleep'), call('OnEntityWake')]),
    ),
    master('master-asleep', 46, 'warn', [watch('wild'), watch('calm')], { asleep: true }),
    // Sleeping with a phase change pending shows the world's phase at once.
    master('master-sleep-pending', 47, 'calm', [watch('wild'), call('OnEntitySleep'), call('OnEntityWake')], {
      worldComponents: manager,
    }),
    // shadowthrallmanager:ControlFissure from each phase, the queue reaching idle_open_rift, the dreadstone growing and
    // mined, and the release.
    master(
      'master-controlled',
      48,
      'calm',
      [
        phaseChanged('controlled', false),
        task,
        event('animover'),
        { currentAnimation: 'idle_open_rift' },
        event('animover'),
        call('OnDreadstoneMineCooldown'),
        task,
        call('displaynamefn'),
        { work: ['SetOnFinishCallback'] },
        call('displaynamefn'),
        { currentAnimation: 'idle_open_rift' },
        call('OnReleasedFromControl'),
        task,
      ],
      { worldComponents: manager },
    ),
    ...['warn', 'wild', 'dawn'].map((phase, i) =>
      master(
        `master-controlled-${phase}`,
        49 + i,
        phase,
        [
          phaseChanged('controlled', false),
          task,
          call('OnDreadstoneMineCooldown'),
          task,
          // CanBeWorked: the dreadstone goes down before the release's 7-frame task closes the rift.
          call('OnReleasedFromControl'),
          task,
          task,
        ],
        { worldComponents: manager, queries: { workable: { CanBeWorked: true } } },
      ),
    ),
    // LoadPostPass's `controlled`, fromload dreadstone, then changes the manager's hold turns into `controlled`.
    master(
      'master-controlled-load',
      52,
      'wild',
      [
        phaseChanged('controlled', true),
        call('OnDreadstoneMineCooldown', true),
        watch('calm'),
        call('OnReleasedFromControl'),
      ],
      {
        worldComponents: manager,
        worldReturns: { GetControlledFissure: 'self' },
        queries: { workable: { CanBeWorked: true } },
        asleep: true,
      },
    ),
    // MakeTempFissure, a phase it ignores, its control and its erosion on release.
    master(
      'master-temp',
      53,
      'wild',
      [
        call('MakeTempFissure'),
        { save: true },
        watch('wild'),
        task,
        { set: ['inst', 'persists', true] },
        phaseChanged('controlled', false),
        task,
        watch('dawn'),
        call('OnReleasedFromControl'),
        task,
      ],
      { worldComponents: manager },
    ),
    master('master-temp-sleep', 54, 'wild', [
      call('OnPreLoad', { temp: true }),
      phaseChanged('controlled', false),
      call('OnEntitySleep'),
      { save: true },
    ]),
    master('master-preload', 55, 'dawn', [
      call('OnPreLoad', {
        childspawner: { timetonextspawn: 99, timetonextregen: 2.5, spawning: true, regening: false },
      }),
      call('OnPreLoad'),
    ]),
    master('master-rift', 56, 'wild', [rareChild(0.9), rareChild(0.91)], {
      worldComponents: { riftspawner: ['IsShadowPortalActive'] },
      worldReturns: { IsShadowPortalActive: true },
    }),
    master('master-disabled', 57, 'wild', [], {
      tuning: undefined,
      tuningOverrides: { NIGHTMAREFISSURE_ENABLED: false },
    }),
    master('fissure_lower-master', 58, 'wild', [phaseChanged('controlled', true), call('OnReleasedFromControl')], {
      prefab: 'fissure_lower',
      worldComponents: manager,
    }),
    master(
      'fissure_grottowar-master',
      59,
      'wild',
      [call('OnEntityWake'), call('OnEntitySleep'), { run: ['childspawner', 'SetSpawnedFn', 'self', 'self'] }],
      {
        prefab: 'fissure_grottowar',
        worldComponents: manager,
        queries: { knownlocations: { GetLocation: 'war_home location' } },
      },
    ),
  ].map(scenario => ({
    worldComponents: {},
    engineObjects: { AnimState: ['ShowSymbol'] },
    ...scenario,
  })),
  typeImports: [
    [instance, '../nightmarefissure'],
    ['FissurePhase', '../nightmarefissure'],
    ['EntityPersistData', '../saveRecord'],
    ['PrefabInstance', '../prefabInstance'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
  ],
};

const named = (snapshot, name) => snapshot.recordings.find(recording => recording.scenario.name === name);

/** One Make(name, build, lightcolour, fxname) row, from its client and master constructors. */
function fissure(snapshot, prefab) {
  const client = named(snapshot, prefab === 'fissure' ? 'client' : `${prefab}-client`);
  const main = named(snapshot, prefab === 'fissure' ? 'master' : `${prefab}-master`);
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const spawn = main.operations.find(op => op.target === 'global' && op.name === 'SpawnPrefab');
  const [fxPrefab, { entity }] = spawn.args;
  const [fxBank] = args(main, 'AnimState', 'SetBank', { entity });
  if (
    bank !== build ||
    archives[0] !== `anim/${build}.zip` ||
    loop !== undefined ||
    args(main, 'AnimState', 'SetBuild', { entity })[0] !== fxBank
  ) {
    throw new Error(`Unsupported ${prefab} art layout`);
  }
  return {
    prefab,
    bank,
    archive: archiveName(archives[0]),
    archives: archives.map(archiveName),
    initialClip,
    light: { colour: args(client, 'Light', 'SetColour') },
    components: firstArgs(ops(main, 'inst', 'AddComponent')),
    dreadstone: ops(main, 'components.workable', 'SetRequiresToughWork').length === 1,
    fx: {
      prefab: fxPrefab,
      bank: fxBank,
      archive: `${fxBank}.zip`,
      tags: firstArgs(ops(main, 'inst', 'AddTag', { entity })),
      persists: written(main, 'inst', 'persists', { entity }),
    },
  };
}

/** The clips each art draws: what inst plays, and what inst.fx plays, checked against their own banks. */
function clipTables(snapshot, prefabs) {
  // The controlled state plays on nightmare_crack_upper whatever the prefab's own bank is.
  const rift = play => ['idle_open_rift'].includes(play.clip);
  const table = (archive, bank, plays) => {
    const catalog = snapshotClips({ clipPlays: plays }, `anim/${archive}`, bank, 1);
    if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
      throw new Error(`Expected every fissure clip in ${bank}: ${JSON.stringify(catalog.clipsNotInBank)}`);
    }
    return { ...catalog, clipSeconds: clipSeconds(bankClips(`anim/${archive}`, bank), bank) };
  };
  const own = snapshot.clipPlays.filter(play => play.target !== 'inst.fx' && play.file !== FX_FILE);
  const fx = snapshot.clipPlays.filter(play => play.target === 'inst.fx' || play.file === FX_FILE);
  if (!own.some(rift) || fx.some(rift) || !fx.length) {
    throw new Error('Unexpected fissure clip targets');
  }
  return Object.fromEntries(
    Object.values(prefabs).flatMap(({ archive, bank, fx: child }) => [
      [bank, table(archive, bank, bank === 'nightmare_crack_upper' ? own : own.filter(play => !rift(play)))],
      [child.bank, table(child.archive, child.bank, fx)],
    ]),
  );
}

function config(snapshot) {
  if (snapshot.recordings.some(r => ops(r, 'inst', 'SetStateGraph').length || ops(r, 'inst', 'SetBrain').length)) {
    throw new Error('nightmarefissure.lua now sets a stategraph or brain: record it');
  }
  const client = named(snapshot, 'client');
  const main = named(snapshot, 'master');
  const controlled = named(snapshot, 'master-controlled');
  const spawner = 'components.childspawner';
  const workable = (name, recording = main) => args(recording, 'components.workable', name)[0];
  const prefabs = Object.fromEntries(FISSURES.map(prefab => [prefab, fissure(snapshot, prefab)]));
  const [rare, rareAgain] = [main, named(snapshot, 'master-rift')].map(recording =>
    firstArgs(ops(recording, spawner, 'SetRareChild', { kind: 'return' })),
  );
  if (
    JSON.stringify([rare, rareAgain]) !==
    JSON.stringify([
      ['ruinsnightmare', 'nightmarebeak'],
      ['ruinsnightmare', 'nightmarebeak'],
    ])
  ) {
    throw new Error(`Unexpected rare children ${JSON.stringify([rare, rareAgain])}`);
  }
  // Every phase delay is math.random() * 2; the dreadstone tasks are 7 frames.
  const delays = snapshot.recordings.flatMap(recording => ops(recording, 'inst', 'DoTaskInTime'));
  const phaseDelays = delays.filter(op => op.args[1].name !== 'ShowStack' && op.source.line === 295);
  if (!phaseDelays.length || phaseDelays.some(({ args: [seconds] }) => !(seconds >= 0 && seconds < 2))) {
    throw new Error('Unexpected fissure phase delays');
  }
  const [dreadstoneDelay] = ops(controlled, 'inst', 'DoTaskInTime', { line: 382 })[0].args;
  const loot = ops(controlled, 'components.lootdropper', 'SpawnLootPrefab');
  const timers = Object.fromEntries(
    ops(main, 'components.worldsettingstimer', 'AddTimer').map(({ args: [name, duration, enabled] }) => [
      name,
      { duration, enabled },
    ]),
  );
  const overrides = line => ops(controlled, 'AnimState', 'SetSymbolLightOverride', { line })[0].args;
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  const hidden = ops(controlled, 'AnimState', 'HideSymbol')
    .filter(op => op.source.line >= 228 && op.source.line <= 230)
    .map(op => op.args[0]);
  return {
    facings: facings(client),
    prefabs,
    banks: clipTables(snapshot, prefabs),
    physics: { radius, height },
    tags: tags(client),
    finalOffset: args(client, 'AnimState', 'SetFinalOffset')[0],
    light: {
      intensity: args(client, 'Light', 'SetIntensity')[0],
      falloff: args(client, 'Light', 'SetFalloff')[0],
      onFrames: snapshot.prefabConstants.MAX_LIGHT_ON_FRAME,
      offFrames: snapshot.prefabConstants.MAX_LIGHT_OFF_FRAME,
    },
    childSpawner: {
      child: written(main, spawner, 'childname'),
      rareChance: args(main, spawner, 'SetRareChild')[1],
      rareChildren: { lucky: rare[0], otherwise: rare[1] },
      regenPeriod: args(main, spawner, 'SetRegenPeriod')[0],
      spawnPeriod: args(main, spawner, 'SetSpawnPeriod')[0],
      maxChildren: args(main, spawner, 'SetMaxChildren')[0],
    },
    timers,
    workable: {
      action: workable('SetWorkAction').name.slice('ACTIONS.'.length),
      maxWork: workable('SetMaxWork'),
      savestate: written(main, 'components.workable', 'savestate'),
    },
    phaseDelay: { max: 2 },
    controlled: {
      bank: 'nightmare_crack_upper',
      lightColour: ops(controlled, 'Light', 'SetColour', { line: 222 })[0].args,
      fxColour: controlled.operations.find(op => op.name === 'SetMultColour' && op.source.line === 224).args,
      hiddenSymbols: hidden,
      symbolLight: Object.fromEntries([256, 257, 258, 259].map(overrides)),
    },
    dreadstone: {
      delay: dreadstoneDelay,
      fx: controlled.operations.find(op => op.name === 'SpawnPrefab' && op.source.line === 380).args[0],
      loot: loot[0].args[0],
      lootCount: loot.length,
      nameOverride: ops(controlled, 'inst', 'SetPrefabNameOverride', { line: 364 })[0].args[0],
    },
    tuning: main.tuning,
  };
}

const inst = { parameters: [instance], returnType: 'void' };
const phaseCallback = { parameters: [instance, 'FissurePhase', 'boolean | undefined'], returnType: 'void' };

function signatures(snapshot) {
  const registration = (name, contract = inst) => ({ target: 'inst', name, kind: 'write', ...contract });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance, [
      ['DoTaskInTime', inst],
      ['ListenForEvent', inst],
      ['WatchWorldState', { parameters: [instance, 'FissurePhase'], returnType: 'void' }],
    ]),
    localContracts: {
      OnUpdateLight: { parameters: [instance, 'number'], returnType: 'void' },
      OnLightDirty: inst,
      fade_to: { parameters: [instance, 'number', 'boolean | undefined'], returnType: 'void' },
      returnchildren: inst,
      spawnchildren: inst,
      killchildren: inst,
      OnAnimOverControlled: inst,
      DisableTempFissure: inst,
      ShowPhaseState: phaseCallback,
      ShowStack: inst,
      OnReleasedFromControl_Animation: inst,
      GetRareChildFn: {
        parameters: [instance, 'boolean', 'unknown'],
        returnType: '"ruinsnightmare" | "nightmarebeak"',
      },
      grottowar_masterinit: inst,
      fn: { parameters: [], returnType: instance },
    },
    registrations: [
      ...persistRegistrations(instance, ['OnPreLoad', 'OnSave']),
      ...workableRegistrations(instance).filter(({ name }) => name === 'SetOnFinishCallback'),
      registration('OnNightmarePhaseChanged', phaseCallback),
      registration('OnDreadstoneMineCooldown', {
        parameters: [instance, 'boolean | undefined'],
        returnType: 'void',
      }),
      registration('OnReleasedFromControl'),
      registration('OnEntityWake'),
      registration('OnEntitySleep'),
      registration('MakeTempFissure'),
      registration('displaynamefn', { parameters: [instance], returnType: 'string | undefined' }),
      {
        target: 'components.childspawner',
        name: 'SetRareChild',
        kind: 'call',
        parameters: [instance, 'boolean', 'unknown'],
        returnType: '"ruinsnightmare" | "nightmarebeak"',
      },
      {
        target: 'components.childspawner',
        name: 'SetSpawnedFn',
        kind: 'call',
        parameters: [instance, 'PrefabInstance'],
        returnType: 'void',
      },
    ],
  });
}

export default { prefab: 'fissure', profile, config, signatures };
