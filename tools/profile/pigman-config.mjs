const componentMethods = {
  bloomer: [],
  combat: [
    'CanTarget',
    'SetAttackPeriod',
    'SetDefaultDamage',
    'SetKeepTargetFunction',
    'SetNoAggroTags',
    'SetRetargetFunction',
    'SetTarget',
    'ShareTarget',
    'TargetIs',
  ],
  drownable: [],
  eater: [
    'CanEat',
    'SetCanEatHorrible',
    'SetCanEatRaw',
    'SetDiet',
    'SetOnEatFn',
    'SetStrongStomach',
    'TimeSinceLastEating',
  ],
  embarker: [],
  entitytracker: ['GetEntity'],
  follower: ['AddLoyaltyTime', 'GetLeader', 'GetLoyaltyPercent', 'SetLeader'],
  health: ['IsDead', 'SetMaxHealth'],
  inspectable: [],
  inventory: [
    'DropEverything',
    'DropItem',
    'Equip',
    'FindItem',
    'GetEquippedItem',
    'GetItemByName',
    'GiveItem',
    'Has',
    'RemoveItem',
  ],
  knownlocations: [],
  locomotor: ['SetAllowPlatformHopping'],
  lootdropper: ['AddRandomLoot', 'SetLoot'],
  named: ['PickNewName', 'SetName'],
  sanityaura: [],
  sleeper: ['IsAsleep', 'SetResistance', 'SetSleepTest', 'SetWakeTest', 'WakeUp'],
  spawnfader: [],
  talker: ['IgnoreAll', 'MakeChatter', 'StopIgnoringAll'],
  trader: ['Disable', 'Enable', 'IsTryingToTradeWithMe', 'SetAcceptTest'],
  werebeast: ['IsInWereState', 'SetOnNormalFn', 'SetOnWereFn', 'SetTriggerLimit', 'SetWere', 'TriggerDelta'],
};
import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  propagator,
  ops,
  persistRegistrations,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'PrefabInstance';
const archives = [
  'ds_pig_basic',
  'ds_pig_actions',
  'ds_pig_attacks',
  'ds_pig_boat_jump',
  'werepig_basic',
  'werepig_actions',
  'ds_pig_parasite_death',
  'merm_actions',
  'pigman_yotb',
];
const clips = () => new Map(archives.flatMap(a => [...bankClips('anim/' + a + '.zip', 'pigman')]));
const replay = (steps, stategraphOnly = true) => ({
  world: true,
  stategraphOnly,
  actionResults: true,
  actions: ['PICKUP'],
  scheduler: true,
  random: 0.5,
  startTick: 90,
  entities: [{ id: 'fruit', pickableItem: true, prefab: 'carrot', position: [1, 0, 0] }],
  steps: [{ advance: 2 }, ...steps],
});
const done = [{ animationDone: 'animover' }, { advance: 2 }];
// idle listens for animqueueover.
const idleDone = [{ animationDone: 'animqueueover' }, { advance: 2 }];
const master = (name, seed, options = {}) => ({
  name,
  seed,
  instanceMethods: ['GetCurrentTileType'],
  players: [],
  instanceQueries: { HasDebuff: false },
  stringTable: 'PIGNAMES',
  master: true,
  traceVoidReturns: true,
  stategraph: true,
  state: { isday: true },
  queries: {
    locomotor: { TempGroundTile: 'nil' },
    werebeast: { IsInWereState: false },
    health: { IsDead: false },
    follower: { GetLeader: 'nil' },
    combat: { ValidateTarget: false, HasTarget: false, InCooldown: false },
    eater: { TimeSinceLastEating: 'nil' },
    trader: { IsTryingToTradeWithMe: false },
    entitytracker: { GetEntity: 'nil' },
    inventory: { FindItem: 'nil', GetItemByName: 'nil', GetEquippedItem: 'nil' },
    sleeper: { IsAsleep: false },
    knownlocations: { GetLocation: 'nil' },
  },
  componentMethods,
  ...options,
});
const profile = {
  brainConstants: {
    'brains/pigbrain.lua': [
      'MAX_WANDER_DIST',
      'MAX_CHASE_TIME',
      'MAX_CHASE_DIST',
      'MIN_FOLLOW_DIST',
      'TARGET_FOLLOW_DIST',
      'MAX_FOLLOW_DIST',
      'TRADE_DIST',
      'LEASH_MAX_DIST',
      'LEASH_RETURN_DIST',
      'START_RUN_DIST',
      'STOP_RUN_DIST',
      'SEE_LIGHT_DIST',
      'COMFORT_LIGHT_LEVEL',
      'SEE_FOOD_DIST',
    ],
    'brains/werepigbrain.lua': ['MAX_WANDER_DIST', 'MAX_CHASE_TIME', 'MAX_CHASE_DIST', 'SEE_FOOD_DIST'],
  },
  file: 'prefabs/pigman.lua',
  requires: ['class', 'brain', 'behaviourtree', 'util', 'worldtiledefs', 'behaviours/follow', 'behaviours/faceentity'],
  typeImports: [
    [instance, '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
  ],
  replayAnimationSeconds: () => clipSeconds(clips(), 'pigman'),
  scenarios: [
    { name: 'client', componentMethods, master: false, seed: 42 },
    master('master', 25, {
      tuning: [
        'STACK_SIZE_SMALLITEM',
        'PIG_MIN_POOP_PERIOD',
        'PIG_TARGET_DIST',
        'HAUNT_LARGE',
        'SANITYAURA_LARGE',
        'SANITYAURA_SMALL',
        'PIG_FULL_LOYALTY_PERCENT',
        'PIG_LOYALTY_PER_HUNGER',
        'PIG_TOKEN_CHANCE',
        'PIG_TOKEN_CHANCE_YOTP',
        'SEG_TIME',
        'PIG_LOYALTY_MAXTIME',
        'HAUNT_CHANCE_OCCASIONAL',
        'TOTAL_DAY_TIME',
      ],
      declarations: true,
      replay: replay(idleDone),
    }),
    master('brain', 48, { replay: replay([{ advance: 6 }], false) }),
    master('were', 49, { declarations: true, steps: [{ registeredCallback: 'SetOnWereFn' }], replay: replay(done) }),
    master('walk', 1, {
      replay: replay([{ locomotor: ['WalkInDirection', 0] }, { advance: 2 }, ...done, { advance: 18 }]),
    }),
    master('action', 2, {
      replay: replay([{ bufferedAction: { name: 'PICKUP', target: 'fruit' } }, { advance: 12 }, ...done]),
    }),
    master('cancel', 3, {
      replay: replay([
        { bufferedAction: { name: 'PICKUP', target: 'fruit' } },
        { advance: 3 },
        { removeTarget: 'fruit' },
        { advance: 10 },
        ...done,
      ]),
    }),
    master('cheer', 4, {
      specialEvent: 'year_of_the_beefalo',
      replay: replay([{ event: 'cheer' }, { advance: 2 }, ...done, { goToState: 'funnyidle' }, ...done]),
    }),
    master('timeout', 11, { replay: replay([{ advance: 60 }]) }),
    master('were-action', 12, {
      steps: [{ registeredCallback: 'SetOnWereFn' }],
      replay: replay([
        { goToState: 'eat' },
        { advance: 22 },
        ...done,
        { goToState: 'attack' },
        { advance: 18 },
        { animationDone: 'animqueueover' },
        { advance: 2 },
      ]),
    }),
    master('jobs', 13, {
      replay: replay([
        { goToState: 'chop' },
        { advance: 15 },
        ...done,
        { goToState: 'dropitem' },
        { advance: 12 },
        ...done,
        { event: 'win_yotb' },
        { advance: 2 },
        ...done,
      ]),
    }),
    master('seed', 259, {
      steps: [{ call: ['OnLoad', { build: 'pig_build', _pigtokeninitialized: true }] }, { save: true }],
    }),
  ],
};
function config(snapshot) {
  const [c, m, , were] = snapshot.recordings;
  const [bank] = args(c, 'AnimState', 'SetBank');
  const [initialClip, initialLoop] = args(c, 'AnimState', 'PlayAnimation');
  const builds = ['pig_build', 'pigspotted_build'];
  const draws = snapshot.recordings.slice(1).map(r => args(r, 'AnimState', 'SetBuild', { line: 343 })[0]);
  if (draws.some(b => !builds.includes(b)) || new Set(draws).size !== builds.length) {
    throw Error('Expected both pigman builds');
  }
  const stats = r => {
    const last = (target, method, kind = 'call') => ops(r, 'components.' + target, method, { kind }).at(-1).args[0];
    return {
      health: last('health', 'SetMaxHealth'),
      damage: last('combat', 'SetDefaultDamage'),
      period: last('combat', 'SetAttackPeriod'),
      run: last('locomotor', 'runspeed', 'write'),
      walk: last('locomotor', 'walkspeed', 'write'),
      resistance: last('sleeper', 'SetResistance'),
    };
  };
  const files = animAssets(c).map(archiveName);
  const animations = archives.map(a => files.find(path => path === a + '.zip'));
  if (animations.includes(undefined)) {
    throw Error('Missing pigman animation archive');
  }
  return {
    mass: args(c, 'Physics', 'SetMass')[0],
    capsule: args(c, 'Physics', 'SetCapsule'),
    diet: args(m, 'components.eater', 'SetDiet'),
    token: written(m, 'inst', '_pig_token_prefab'),
    override: args(snapshot.recordings[7], 'AnimState', 'AddOverrideBuild')[0],
    brain: snapshot.declarations.brainConstants,
    buildArchives: builds.map(b => files.find(file => file === b + '.zip')),
    wereArchive: files.find(file => file === args(were, 'AnimState', 'SetBuild', { line: 562 })[0] + '.zip'),
    prefab: snapshot.prefab,
    tuning: m.tuning,
    builds,
    noAggro: ops(were, 'components.combat', 'SetNoAggroTags').at(-1).args[0],
    retarget: args(m, 'components.combat', 'SetRetargetFunction')[0],
    wereBuild: args(were, 'AnimState', 'SetBuild', { line: 562 })[0],
    normal: stats(m),
    were: stats(were),
    names: written(m, 'components.named', 'possiblenames'),
    hidden: ops(c, 'AnimState', 'Hide').map(o => o.args[0]),
    shadow: args(c, 'DynamicShadow', 'SetSize'),
    trigger: args(m, 'components.werebeast', 'SetTriggerLimit')[0],
    loot: ops(m, 'components.lootdropper', 'AddRandomLoot').map(o => o.args),
    wereLoot: ops(were, 'components.lootdropper', 'SetLoot').at(-1).args[0],
    propagator: propagator(snapshot.recordings.slice(1), 'small'),
    tags: tags(m),
    bank,
    animations,
    initialClip,
    initialLoop,
    facings: facings(c),
    clipSeconds: clipSeconds(clips(), bank),
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips(), facings: facings(c) }),
  };
}
function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance, ['OnSave', 'OnLoad']),
    localContracts: { normal: { parameters: [], returnType: instance } },
  });
}

export default { prefab: 'pigman', profile, config, signatures };
