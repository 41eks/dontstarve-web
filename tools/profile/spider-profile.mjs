import { bankClips, ops } from './config-helpers.mjs';

/** The component methods spider.lua's create_common and its callbacks call, for every prefab of the file. */
export const componentMethods = {
  acidinfusible: ['SetFXLevel', 'SetMultipliers'],
  eater: ['SetCanEatHorrible', 'SetCanEatRawMeat', 'SetStrongStomach', 'Eat'],
  follower: ['GetLeader'],
  inventory: ['IsInsulated'],
  trader: ['IsTryingToTradeWithMe'],
  halloweenmoonmutable: ['SetPrefabMutated', 'SetOnMutateFn'],
  locomotor: ['SetSlowMultiplier'],
  lootdropper: ['AddRandomHauntedLoot'],
  spawnfader: [],
};

/** create_common's TUNING, shared by the file's prefabs. */
export const commonTuning = [
  'SPIDER_HEALTH',
  'SPIDER_DAMAGE',
  'SPIDER_ATTACK_PERIOD',
  'SPIDER_TARGET_DIST',
  'SPIDER_INVESTIGATETARGET_DIST',
  'SPIDER_WALK_SPEED',
  'SPIDER_RUN_SPEED',
  'SPIDER_FLAMMABILITY',
  'SPIDER_PERISH_TIME',
  'SPIDER_FOLLOWER_COUNT',
  'SPIDER_SUMMON_WARRIORS_RADIUS',
  'SPIDER_PRERIFT_MUTATION_SPAWN_CHANCE',
  'SANITYAURA_SMALL',
  'HAUNT_PANIC_TIME_SMALL',
  'HAUNT_COOLDOWN_MEDIUM',
  'HAUNT_SMALL',
  'HAUNT_CHANCE_ALWAYS',
];

/** A character the retarget functions can target: _combat, _health and character. */
export const player = {
  id: 'player',
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
  inventory: true,
};

/** The clips of `bank` (the spider bank unless given) in `archives` (spider.lua's assets of one prefab). */
export const spiderClips = (archives, bank = 'spider') =>
  new Map(archives.flatMap(archive => [...bankClips(`anim/${archive}.zip`, bank)]));

/**
 * The MasterSim construction scenario of `prefab` with SGspider, and a MasterSim replay of SGspider and spiderbrain at
 * tick 90 on open ground at cave night, math.random() fixed at .5 unless given, with no other entities unless given.
 */
export function spiderScenarios(prefab, archives, bank = 'spider', methods = componentMethods) {
  const master = (name, seed, options = {}) => ({
    name,
    prefab,
    master: true,
    seed,
    stategraph: true,
    componentMethods: methods,
    state: { iscaveday: false, isspring: false },
    ...options,
  });
  const replay = (
    name,
    seed,
    {
      random = 0.5,
      declarations,
      state,
      setup,
      spawn = [],
      spawnMethods,
      spawnAnimState,
      freezable,
      players = [],
      trader = false,
      queries,
      sourceComponents,
      uiStrings,
      hasOcean,
      ...options
    },
  ) =>
    master(name, seed, {
      // Components the replay runs from source (spider_water's amphibiouscreature and embarker), and the UI strings
      // componentutil.lua reads.
      ...(sourceComponents ? { sourceComponents } : {}),
      ...(uiStrings ? { uiStrings } : {}),
      ...(hasOcean ? { hasOcean } : {}),
      // simutil.lua FindPlayersInRangeSq walks AllPlayers (spiderbrain GetTraderFn).
      players,
      ...(declarations ? { declarations } : {}),
      ...(setup ? { steps: setup } : {}),
      state: { iscaveday: false, isspring: false, ...state },
      queries: {
        freezable: freezable ?? { IsFrozen: false, IsThawing: false },
        sleeper: { IsAsleep: false, IsInDeepSleep: false },
        // On open ground: commonstates.lua onsleep finds no falling reason.
        drownable: { GetFallingReason: 'nil' },
        // commonstates.lua TryElectrocuteOnAttacked: an empty inventory insulates nothing.
        inventory: { IsInsulated: false },
        trader: { IsTryingToTradeWithMe: trader },
        // Further component queries a scenario answers, such as acidinfusible:IsInfused.
        ...queries,
      },
      spawnStubs: ['electrocute_fx', ...spawn],
      // A stub's recorded instance methods and AnimState (DoSpikeAttack's spike:SetOwner and OverrideSymbol).
      ...(spawnMethods ? { spawnStubMethods: spawnMethods } : {}),
      ...(spawnAnimState ? { spawnStubAnimState: true } : {}),
      // AnimState:GetCurrentAnimationNumFrames (commonstates.lua's corpse states), from the mirrored bank.
      animationFrames: Object.fromEntries(
        [...spiderClips(archives, bank)].map(([clip, { entries }]) => [clip, entries[0].frames]),
      ),
      replay: {
        world: true,
        scheduler: true,
        combat: true,
        random,
        startTick: 90,
        // combat_replica.lua: the combat stand-in's IsAlly (spider.lua IsSpiderAlly) runs its CanBeAlly and IsAlly.
        requires: ['componentutil', 'physics', 'components/combat_replica'],
        sources: ['ocean_util.lua'],
        entities: [],
        ...options,
      },
    });
  return { master, replay };
}

/** spider.lua's profile requires and brain constants. */
export const spiderRequires = [
  'class',
  'brain',
  'behaviourtree',
  'util',
  'simutil',
  'ocean_util',
  'behaviours/follow',
  'behaviours/faceentity',
];
export const spiderBrainConstants = {
  'brains/spiderbrain.lua': ['SEE_FOOD_DIST', 'TRADE_DIST', 'MAX_WANDER_DIST', 'DAMAGE_UNTIL_SHIELD', 'SHIELD_TIME'],
};

/** The recordings by scenario name. */
export const byName = snapshot =>
  Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));

/** A replay's operations of `kind` on `target` (the graph's transitions, timeouts and timelines; actions). */
export const replayOps = (recording, target, kind, name) =>
  recording.replay.operations.filter(
    op => op.entity === 1 && op.target === target && op.kind === kind && (name === undefined || op.name === name),
  );

/** The states a replay entered after init, in order. */
export const entered = recording =>
  replayOps(recording, 'sg', 'transition')
    .map(op => op.name)
    .filter(name => name !== 'init');

/** A replay's clip plays in order, as `Play clip` / `Push clip loop`. */
export const plays = recording =>
  recording.replay.operations
    .filter(op => op.entity === 1 && op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name))
    .map(op => `${op.name.slice(0, 4)} ${op.args[0]}${op.args[1] === true ? ' loop' : ''}`);

/** A replay's sounds in order. */
export const sounds = recording =>
  recording.replay.operations
    .filter(op => op.target === 'SoundEmitter' && op.name === 'PlaySound')
    .map(op => op.args[0]);

/** A construction step's recorded return (`run`, `field`). */
export const returned = (recording, target, name) =>
  ops(recording, target, name, { kind: 'return' }).map(op => op.args[0]);

/**
 * The signatures of spider.lua's shared local functions, typed for `instance`; other entities are `PrefabInstance`
 * and items `ItemEntity`, which a profile imports with `spiderTypeImports`.
 */
export const spiderTypeImports = [
  ['ItemEntity', '@dontstarve-web/inventory'],
  ['PrefabInstance', '../prefabInstance'],
  ['TradeAcceptance', '../../../componets/src/trader'],
  ['CombatInst', '../../../componets/src/combat'],
  ['CombatActor', '../../../componets/src/combat'],
  // create_common's extra_data: SPIDER_WATER_EXTRADATA's sg, brain, pathcaps and SetHappyFaceFn.
  ['SpiderExtraData', '../spider'],
];
export function spiderContracts(instance) {
  const inst = instance;
  const target = `${instance} | undefined`;
  return {
    // trader.lua: the accept test and the able-to-accept test of an item from a giver; Lua's `false, reason` is
    // the project's TradeAcceptance, which the accept test reads as `ok`.
    ShouldAcceptItem: { parameters: [inst, 'ItemEntity', 'PrefabInstance'], returnType: 'TradeAcceptance' },
    // TheSim:FindEntities with the tags given: DoHeal's include spiderwhisperer, a player.
    GetOtherSpiders: { parameters: [inst, 'number', 'readonly string[] | undefined'], returnType: 'PrefabInstance[]' },
    // trader.lua: onaccept(inst, giver, item) and onrefuse(inst, giver, item); spider.lua names its second parameter item.
    OnGetItemFromPlayer: { parameters: [inst, 'PrefabInstance', 'ItemEntity'], returnType: 'void' },
    // trader.lua Lua 160 calls onrefuse(inst, giver, item): the parameter spider.lua names `item` is the giver.
    OnRefuseItem: { parameters: [inst, 'PrefabInstance'], returnType: 'void' },
    IsSpiderAlly: { parameters: [inst, 'PrefabInstance'], returnType: 'boolean' },
    FindTarget: { parameters: [inst, 'number'], returnType: 'PrefabInstance | undefined' },
    // combat.lua TryRetarget: targetfn(inst) returns the new target or nil.
    NormalRetarget: { parameters: [inst], returnType: 'PrefabInstance | undefined' },
    WarriorRetarget: { parameters: [inst], returnType: 'PrefabInstance | undefined' },
    // combat.lua keeptargetfn(inst, target): the combat target.
    keeptargetfn: { parameters: [inst, 'CombatInst | undefined'], returnType: 'boolean' },
    BasicWakeCheck: { parameters: [inst], returnType: 'boolean' },
    ShouldSleep: { parameters: [inst], returnType: 'boolean' },
    ShouldWake: { parameters: [inst], returnType: 'boolean' },
    DoReturn: { parameters: [inst], returnType: 'void' },
    OnEntitySleep: { parameters: [inst], returnType: 'void' },
    // combat.lua: onhitfn(inst, attacker, damage).
    SummonFriends: { parameters: [inst, 'CombatActor'], returnType: 'void' },
    IsHost: { parameters: ['PrefabInstance'], returnType: 'boolean' },
    SetHappyFace: { parameters: [inst, 'boolean'], returnType: 'void' },
    CalcSanityAura: { parameters: [inst, 'PrefabInstance'], returnType: 'number' },
    HalloweenMoonMutate: { parameters: [target, target], returnType: 'void' },
    SoundPath: { parameters: [inst, 'string'], returnType: 'string' },
    // follower.lua SetLeader: OnChangedLeader(inst, new_leader, prev_leader).
    OnChangedLeader: {
      parameters: [inst, 'PrefabInstance | undefined', 'PrefabInstance | undefined'],
      returnType: 'void',
    },
    SaveCorpseData: { parameters: [inst, 'PrefabInstance'], returnType: '{ isemergencychild: boolean } | undefined' },
    create_common: {
      parameters: [
        'string',
        'string',
        'string | undefined',
        `((inst: ${instance}) => void) | undefined`,
        'SpiderExtraData | undefined',
      ],
      returnType: instance,
    },
  };
}
