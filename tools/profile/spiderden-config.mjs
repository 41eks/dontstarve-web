import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  ops,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'SpiderdenInstance';
const call = (...values) => ({ call: values });
const run = (component, method, ...values) => ({ run: [component, method, ...values] });
const component = (...values) => ({ component: values });
const event = (name, data) => ({ event: [name, ...(data === undefined ? [] : [data])] });
const attacker = 'item:attacker:';
const webber = 'tagged:spiderwhisperer';
const tuning = [
  'SPIDERDEN_GROW_TIME',
  'SPIDERDEN_GROW_TIME_QUEEN',
  'SPIDERDEN_QUEEN_CAP',
  'SPIDERDEN_QUEEN_RANGE_CHECK',
  'SPIDERDEN_HEALTH',
  'SPIDERDEN_SPIDERS',
  'SPIDERDEN_WARRIORS',
  'SPIDERDEN_EMERGENCY_WARRIORS',
  'SPIDERDEN_EMERGENCY_RADIUS',
  'SPIDERDEN_REGEN_TIME',
  'SPIDERDEN_RELEASE_TIME',
  'SPIDERDEN_CREEP_RADIUS',
  'SPIDERDEN_CREEP_RADIUS_BEDAZZLED',
  'SPRING_COMBAT_MOD',
  'SLEEP_TARGET_TEMP_TENT',
  'SLEEP_TEMP_PER_TICK',
  'SLEEP_HEALTH_PER_TICK',
  'SLEEP_HUNGER_PER_TICK',
  'SLEEP_WETNESS_PER_TICK',
  'SLEEP_TICK_PERIOD',
  'BEDAZZLEMENT_RATE',
  'BEDAZZLEMENT_RADIUS',
  'HAUNT_CHANCE_HALF',
  'HAUNT_CHANCE_RARE',
  'HAUNT_COOLDOWN_MEDIUM',
  'HAUNT_MEDIUM',
  'HAUNT_LARGE',
];

/** A MasterSim den: growable, upgradeable, shaveable and bedazzlement run their own Lua, so a stage change is the source's. */
const master = (name, seed, { state = {}, queries = {}, ...options } = {}) => ({
  name,
  prefab: 'spiderden',
  master: true,
  seed,
  tuning,
  uiStrings: true,
  taskHandles: true,
  ground: 'above',
  doer: { hat: 'spider_hat', position: [6, 0, 0] },
  sourceComponents: ['growable', 'upgradeable', 'shaveable', 'bedazzlement', 'childspawner'],
  engineObjects: { GroundCreepEntity: ['SetRadius'], AnimState: ['ShowSymbol'] },
  instanceMethods: ['AddOrRemoveTag', 'AddDebuff'],
  componentMethods: {
    worldsettingstimer: ['PauseTimer', 'ResumeTimer', 'SetTimeLeft'],
    combat: ['BlankOutAttacks'],
    homeseeker: ['SetHome'],
    health: ['DoDelta'],
    sleepingbag: ['SetTemperatureTickFn', 'DoWakeUp'],
  },
  state: { isspring: false, iscaveday: false, ...state },
  queries: {
    health: { IsDead: false },
    freezable: { IsFrozen: false },
    burnable: { IsBurning: false },
    sleepingbag: { InUse: false },
    knownlocations: { GetLocation: 'nil' },
    ...queries,
  },
  // A spider that leaves the den has the components the den's callbacks touch and a stategraph with a taunt.
  spawnStubs: ['spider'],
  creatureStubs: ['spiderqueen', 'spider', 'spider_warrior'],
  spawnComponents: Object.fromEntries(
    ['spider', 'spider_warrior'].map(name => [name, ['combat', 'knownlocations', 'health']]),
  ),
  ...options,
});

/**
 * prefabs/spiderden.lua MakeSpiderDenFn. The den has no stategraph or brain: its behaviour is the callbacks of its
 * components, events and tasks, so the steps of the MasterSim scenarios are its replays.
 */
const profile = {
  file: 'prefabs/spiderden.lua',
  scenes: standardScenes('spiderden', {
    chains: ['combat', 'freeze', 'ignite', 'sinking'],
    // MakeMediumBurnable burns for 20 s.
    burnFor: 720,
    prefabFiles: [
      'prefabs/spiderden.lua',
      'prefabs/spider.lua',
      'prefabs/silk.lua',
      'prefabs/spidereggsack.lua',
      'prefabs/meats.lua',
      'prefabs/spidergland.lua',
    ],
    animations: {
      spider_cocoon: ['spider_cocoon.zip'],
      spider: ['ds_spider_basic.zip'],
      silk: ['silk.zip'],
      spider_gland: ['spider_gland.zip'],
    },
    extraModules: ['components/lootdropper', 'behaviours/faceentity', 'behaviours/follow'],
  }),
  requires: ['class', 'util', 'mathutil', 'simutil', 'componentutil'],
  scenarios: [
    {
      name: 'client',
      prefab: 'spiderden',
      master: false,
      seed: 42,
      uiStrings: true,
      engineObjects: { GroundCreepEntity: ['SetRadius'] },
    },
    // The tasks of the first frame, wake and sleep, the cave day, and what a stage 1 den does with each callback.
    master('master', 42, {
      steps: [
        { taskAt: [0, 1] },
        { taskAt: [0, 2] },
        { taskAt: [0, 3] },
        call('OnEntityWake'),
        call('OnEntitySleep'),
        { watch: ['iscaveday', true] },
        { watch: ['iscaveday', false] },
        run('combat', 'SetOnHit', 'self', attacker),
        event('creepactivate', { target: 'doer' }),
        call('SummonChildren'),
        event('freeze'),
        event('onthaw'),
        event('unfreeze'),
        run('burnable', 'SetOnIgniteFn', 'self'),
        run('burnable', 'SetOnExtinguishFn', 'self'),
        { work: ['SetOnWorkCallback', 5, 1] },
        { work: ['SetOnWorkCallback', 0, 0] },
        { field: ['childspawner', 'ongohome', 'self', 'doer'] },
        run('hauntable', 'SetOnHauntFn', 'self'),
        { ...component('upgradeable', 'CanUpgrade'), capture: true },
        { field: ['upgradeable', 'onupgradefn', 'self'] },
        { field: ['shaveable', 'on_shaved', 'self', webber] },
        { field: ['upgradeable', 'onstageadvancefn', 'self'] },
      ],
      componentFields: { health: { currenthealth: 250 } },
    }),
    // Growth to stage 3 and the sleeping bag; a hit at each stage releases more spiders and warriors.
    master('master-grow', 43, {
      steps: [
        component('growable', 'DoGrowth'),
        run('combat', 'SetOnHit', 'self', attacker),
        event('creepactivate', { target: 'doer' }),
        component('growable', 'DoGrowth'),
        { taskAt: [0, 2] },
        run('combat', 'SetOnHit', 'self', attacker),
        event('creepactivate', { target: 'doer' }),
        { field: ['sleepingbag', 'onsleep', 'self', 'sleeper'] },
        { periodic: true },
        run('sleepingbag', 'SetTemperatureTickFn', 'self', 'sleeper'),
        { field: ['sleepingbag', 'onwake', 'self', 'sleeper'] },
        event('freeze'),
        run('burnable', 'SetOnIgniteFn', 'self'),
        { field: ['shaveable', 'on_shaved', 'self', webber] },
        { field: ['shaveable', 'on_shaved', 'self', webber] },
      ],
      animationLength: 1,
      sleeperTemperature: 20,
      // One player in the emergency radius.
      findEntities: [{}],
    }),
    // Four stages on: a queen bursts out near a player, the den shrinks to stage 1 and stays below the cap.
    master('master-queen', 44, {
      instanceQueries: { IsNearPlayer: true },
      findEntities: [{}],
      steps: [
        component('growable', 'SetStage', 3),
        component('growable', 'DoGrowth'),
        { taskAt: 5 / 30 },
        { taskAt: 15 / 30 },
        { taskAt: 35 / 30 },
      ],
    }),
    // The cap reached: the queen replaces the den.
    master('master-queen-cap', 45, {
      instanceQueries: { IsNearPlayer: true },
      findEntities: [{}, {}, {}, {}],
      steps: [component('growable', 'SetStage', 4), { taskAt: 5 / 30 }, { taskAt: 15 / 30 }, { taskAt: 35 / 30 }],
    }),
    // Nobody near: the growth is rescheduled at stage 3.
    master('master-queen-alone', 46, {
      instanceQueries: { IsNearPlayer: false },
      steps: [component('growable', 'SetStage', 4), { task: true }],
    }),
    // A bedazzled den: the flare, the pacified spiders, no warriors, no upgrade, and a hit or a shave that ends it.
    master('master-bedazzled', 47, {
      findEntities: [],
      steps: [
        component('growable', 'SetStage', 2),
        component('bedazzlement', 'Start'),
        { periodic: true },
        component('childspawner', 'SpawnChild'),
        event('creepactivate', { target: 'doer' }),
        call('SummonChildren'),
        { ...component('upgradeable', 'CanUpgrade'), capture: true },
        component('growable', 'SetStage', 4),
        run('combat', 'SetOnHit', 'self', attacker),
        { task: true },
        component('bedazzlement', 'Start'),
        { field: ['shaveable', 'on_shaved', 'self', webber] },
        { task: true },
      ],
    }),
    master('master-death', 48, {
      queries: { health: { IsDead: true } },
      steps: [
        event('death'),
        run('combat', 'SetOnHit', 'self', attacker),
        event('creepactivate', { target: 'doer' }),
        call('SummonChildren'),
        { work: ['SetOnWorkCallback', 0, 1] },
        { field: ['shaveable', 'can_shave_test', 'self', webber] },
      ],
    }),
    // Spring counts and growth times, while the world populates: the creep radius waits a frame.
    master('master-spring-load', 49, {
      state: { isspring: true, iscaveday: true },
      populating: true,
      steps: [
        call('OnPreLoad', {
          childspawner: { timetonextspawn: 9, timetonextregen: 30, spawning: true, regening: false },
        }),
        component('growable', 'OnLoad', { stage: 2, time: 100 }),
        { taskAt: [0, 1] },
        { populating: false },
        call('OnLoadPostPass'),
        { taskAt: [0, 2] },
      ],
    }),
    master('master-platform', 50, { platform: true, steps: [call('OnLoadPostPass')] }),
    // Haunted: spiders after a character nearby, else a queen from stage 3.
    master('master-haunt', 51, {
      findEntities: [{ dead: true }, { dead: false }],
      steps: [{ ...run('hauntable', 'SetOnHauntFn', 'self'), random: 0.05 }],
    }),
    master('master-haunt-queen', 53, {
      steps: [
        component('growable', 'SetStage', 3),
        { ...run('hauntable', 'SetOnHauntFn', 'self'), random: 0.05 },
        { ...run('hauntable', 'SetOnHauntFn', 'self'), random: 0.9 },
      ],
      instanceQueries: { IsNearPlayer: true },
    }),
    // Spiders already investigating count against the ones a step on the creep releases.
    master('master-investigators', 54, {
      queries: { knownlocations: { GetLocation: 'elsewhere' } },
      steps: [
        component('growable', 'SetStage', 3),
        event('creepactivate', { target: 'doer' }),
        event('creepactivate', { target: 'doer' }),
      ],
    }),
    // Someone sleeps in the stage 3 den: no queen, and its sleeper is not warmed past the tent's temperature.
    master('master-sleeper', 55, {
      queries: { sleepingbag: { InUse: true } },
      sleeperTemperature: 40,
      steps: [component('growable', 'SetStage', 4), run('sleepingbag', 'SetTemperatureTickFn', 'self', 'sleeper')],
    }),
    master('master-no-queen', 56, {
      tuning: undefined,
      tuningOverrides: { SPAWN_SPIDERQUEEN: false },
      steps: [component('growable', 'SetStage', 4)],
    }),
    master('master-disabled', 57, { tuning: undefined, tuningOverrides: { SPIDERDEN_ENABLED: false } }),
    master('master-frozen', 52, {
      queries: { freezable: { IsFrozen: true } },
      steps: [
        event('creepactivate', { target: 'doer' }),
        call('SummonChildren'),
        { taskAt: [0, 1] },
        { field: ['shaveable', 'can_shave_test', 'self', webber] },
      ],
    }),
  ],
  typeImports: [
    [instance, '../spiderden'],
    ['EntityPersistData', '../saveRecord'],
    ['PrefabInstance', '../prefabInstance'],
    ['SpiderInstance', '../spider'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['SleepingBagSleeper', '../../../componets/src/sleepingbag'],
    ['CanUpgradeResult', '../../../componets/src/upgradeable'],
    ['ShaveResult', '../../../componets/src/shaveable'],
    ['ShaverInst', '../../../componets/src/shaveable'],
  ],
};

/** The three growth stages' values, from the recorded SetSmall, SetMedium and SetLarge. */
function growthStages(recording) {
  const operations = recording.operations.filter(op => op.entity === recording.entity);
  return [1, 2, 3].map(stage => {
    const start = operations.findIndex(
      op => op.kind === 'write' && op.name === 'anims' && op.source.line === [179, 195, 211][stage - 1],
    );
    const read = (target, name) => {
      const op = operations.slice(start).find(entry => entry.target === target && entry.name === name);
      if (start < 0 || !op) {
        throw new Error(`No ${target}.${name} for stage ${stage} in ${recording.scenario.name}`);
      }
      return op.args[0];
    };
    return {
      anims: operations[start].args[0],
      minimapIcon: read('MiniMapEntity', 'SetIcon'),
      loot: read('components.lootdropper', 'SetLoot'),
      burnable: {
        level: read('components.burnable', 'SetFXLevel'),
        time: read('components.burnable', 'SetBurnTime'),
      },
      freezable: {
        level: read('components.freezable', 'SetShatterFXLevel'),
        resistance: read('components.freezable', 'SetResistance'),
      },
    };
  });
}

const query = (recording, line) => {
  const [, , , radius, must, cant, oneOf] = recording.operations.find(
    op => op.name === 'FindEntities' && op.source.line === line,
  ).args;
  const list = value => (Array.isArray(value) ? { value } : {});
  return {
    radius,
    ...Object.fromEntries(
      Object.entries({ must, cant, oneOf })
        .map(([name, value]) => [name, list(value).value])
        .filter(([, value]) => value !== undefined),
    ),
  };
};

const config = snapshot => {
  const recording = name => snapshot.recordings.find(entry => entry.scenario.name === name);
  const client = recording('client');
  const main = recording('master');
  const grow = recording('master-grow');
  const [animation] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idleAnimation, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  const clipFacings = facings(client);
  const stages = growthStages(grow);
  // inst.anims' clips are the stages' tables, so every computed play resolves to one of them.
  const computed = snapshot.clipPlays.filter(play => play.dynamic?.startsWith('inst.anims.'));
  const resolved = computed.flatMap(({ dynamic, ...play }) =>
    stages.map(({ anims }) => ({ ...play, clip: anims[dynamic.slice('inst.anims.'.length)] })),
  );
  const catalog = snapshotClips(
    { ...snapshot, clipPlays: [...snapshot.clipPlays, ...resolved] },
    animation,
    bank,
    clipFacings,
  );
  if (loop !== true || build !== bank || Object.keys(catalog.clipsNotInBank).length) {
    throw new Error(`Expected a looping idle and all Lua clips in ${bank}`);
  }
  const timers = Object.fromEntries(
    ops(main, 'components.worldsettingstimer', 'AddTimer').map(({ args: [name, duration, enabled] }) => [
      name,
      { duration, enabled },
    ]),
  );
  const sounds = Object.fromEntries(
    snapshot.recordings
      .flatMap(entry => ops(entry, 'SoundEmitter', 'PlaySound'))
      .map(({ args: [event, handle] }) => [event.split('/').at(-1), { event, ...(handle ? { handle } : {}) }])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  const [fxPrefab, fxOffset] = args(main, 'components.burnable', 'AddBurnFX');
  const [symbol, frozenBuild, source] = ops(main, 'AnimState', 'OverrideSymbol')[0].args;
  const bag = name => ops(grow, 'components.sleepingbag', name, { kind: 'write' })[0].args[0];
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    idleAnimation,
    facings: clipFacings,
    ...catalog,
    physics: { radius, height },
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    bedazzledIcon: ops(recording('master-bedazzled'), 'MiniMapEntity', 'SetIcon')
      .map(op => op.args[0])
      .find(icon => icon.includes('bedazzled')),
    hiddenSymbol: args(client, 'AnimState', 'HideSymbol')[0],
    scrapbookAnim: written(client, 'inst', 'scrapbook_anim'),
    tags: tags(client),
    health: ops(main, 'components.health', 'SetMaxHealth')[0].args[0],
    timers,
    stages,
    burnable: { fxPrefab, fxOffset: [fxOffset.x, fxOffset.y, fxOffset.z] },
    frozen: { symbol, build: frozenBuild, source },
    propagator: propagator([main, grow], 'medium'),
    // onsleep's GetCurrentAnimationLength()
    cocoonEnterSeconds: clipSeconds(
      [...bankClips(animation, bank)].filter(([name]) => name === 'cocoon_enter'),
      snapshot.prefab,
    ).cocoon_enter,
    sleepingbag: {
      health_tick: bag('health_tick'),
      hunger_tick: bag('hunger_tick'),
      dryingrate: bag('dryingrate'),
    },
    hauntCooldown: written(main, 'components.hauntable', 'cooldown'),
    hauntTarget: query(recording('master-haunt'), 35),
    denCheck: query(recording('master-queen'), 296),
    pacify: {
      must: query(recording('master-bedazzled'), 75).must,
      cant: query(recording('master-bedazzled'), 75).cant,
    },
    tuning: main.tuning,
    sounds,
  };
};

const attackerType = 'PrefabInstance | undefined';
const voidFn = (...rest) => ({ parameters: [instance, ...rest], returnType: 'void' });
const returns = (returnType, ...rest) => ({ parameters: [instance, ...rest], returnType });
const child = returnType => ({ parameters: ['SpiderInstance'], returnType });
const signatures = snapshot =>
  emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance, [['DoTaskInTime', voidFn()]]),
    localContracts: {
      ...Object.fromEntries(
        [
          'stopsleepsound',
          'AddSleepingBag',
          'RemoveSleepingBag',
          'SetSmall',
          'SetMedium',
          'SetLarge',
          'PlayLegBurstSound',
          'OnKilled',
          'StartSpawning',
          'StopSpawning',
          'OnExtinguish',
          'OnIgnite',
          'OnFreeze',
          'OnThaw',
          'OnUnFreeze',
          'OnEntityWake',
          'OnEntitySleep',
          'OnInit',
          'OnLoadPostPass',
        ].map(name => [name, voidFn()]),
      ),
      PlaySleepLoopSoundTask: voidFn('unknown'),
      startsleepsound: voidFn('number'),
      temperaturetick: voidFn('SleepingBagSleeper'),
      onwake: voidFn('SleepingBagSleeper', 'boolean'),
      onsleep: voidFn('SleepingBagSleeper'),
      SetStage: voidFn('number', 'boolean | undefined'),
      SpawnQueen: voidFn('boolean'),
      RescheduleGrowth: voidFn('number', 'number'),
      AttemptMakeQueen: returns('boolean | undefined'),
      onspawnspider: voidFn('SpiderInstance'),
      IsDefender: child('boolean'),
      IsInvestigator: child('boolean'),
      SpawnDefenders: voidFn(attackerType),
      OnHit: voidFn(attackerType),
      SpawnInvestigators: voidFn('{ readonly target?: PrefabInstance } | undefined'),
      SummonChildren: voidFn('unknown'),
      GetSmallGrowTime: returns('number'),
      GetMedGrowTime: returns('number'),
      GetLargeGrowTime: returns('number'),
      OnIsCaveDay: voidFn('boolean'),
      OnStageAdvance: returns('boolean'),
      OnUpgrade: voidFn('unknown'),
      CanUpgrade: returns('CanUpgradeResult'),
      CanTarget: { parameters: ['PrefabInstance'], returnType: 'boolean' },
      OnHaunt: returns('boolean'),
      OnPreLoad: voidFn('EntityPersistData'),
      CanShave: returns('ShaveResult', 'ShaverInst', 'ItemEntity'),
      OnShaved: voidFn('ShaverInst', 'ItemEntity'),
      OnGoHome: { parameters: [instance, 'SpiderInstance'], returnType: 'void' },
      OnWork: voidFn(attackerType, 'number', 'number'),
      MakeSpiderDenFn: { parameters: ['number'], returnType: `() => ${instance}` },
    },
    registrations: [],
  });

export default { prefab: 'spiderden', profile, config, signatures };
