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
  drownable: ['CheckDrownable'],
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
  sleeper: ['GoToSleep', 'IsAsleep', 'SetResistance', 'SetSleepTest', 'SetWakeTest', 'WakeUp'],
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
  clipSeconds,
  facings,
  propagator,
  ops,
  persistRegistrations,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { archives, attacked, over, pigClips, player, sharedStates, werepigReplay } from './werepig-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'PrefabInstance';
const clips = pigClips;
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
/** A replay of the were form: SetWerePig runs first, as werebeast:SetWere calls it, so its graph and brain are recorded. */
const were = (name, seed, { sourceComponents, queries, ...options }) =>
  master(name, seed, {
    ...(sourceComponents ? { sourceComponents } : { steps: [{ registeredCallback: 'SetOnWereFn' }] }),
    ...werepigReplay({
      queries: {
        follower: { GetLeader: 'nil' },
        trader: { IsTryingToTradeWithMe: false },
        entitytracker: { GetEntity: 'nil' },
        ...queries,
      },
      ...options,
    }),
  });
const meat = { id: 'meat', prefab: 'meat', position: [3, 0, 0], tags: ['edible_MEAT'], food: true, noncombat: true };
/** init enters idle at once. */
const settle = [{ advance: 1 }];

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
      'SEE_TREE_DIST',
      'KEEP_CHOPPING_DIST',
    ],
    'brains/werepigbrain.lua': ['MAX_WANDER_DIST', 'MAX_CHASE_TIME', 'MAX_CHASE_DIST', 'SEE_FOOD_DIST'],
  },
  file: 'prefabs/pigman.lua',
  scenes: standardScenes('pigman', {
    chains: ['combat', 'freeze', 'hiredCombat', 'hiredWork', 'ignite'],
    gift: 'meat',
    prefabFiles: ['prefabs/pigman.lua', 'prefabs/meats.lua', 'prefabs/pigskin.lua'],
    animations: { ...pigmanAnimations, meat: ['meat.zip'], pigskin: ['pigskin.zip'] },
  }),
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
        'PIG_LOYALTY_POLITENESS_MAXTIME_BONUS',
        'HAUNT_CHANCE_OCCASIONAL',
        'TOTAL_DAY_TIME',
        'PIG_MAX_STUN_LOCKS',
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
    were('replay-transform', 60, {
      declarations: true,
      stategraphOnly: true,
      steps: [...settle, { event: 'transformwere' }, { advance: 60 }, over(), { advance: 28 }, over(), { advance: 2 }],
    }),
    were('replay-transform-attacked', 61, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [
        ...settle,
        { event: 'transformwere' },
        { advance: 5 },
        attacked(),
        { advance: 13 },
        over(),
        { advance: 2 },
      ],
    }),
    were('replay-transform-electrocuted', 69, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0], electricattacks: true }],
      steps: [
        ...settle,
        { event: 'transformwere' },
        { advance: 5 },
        { event: 'attacked', data: { attacker: 'player', damage: 10, stimuli: 'electric' }, dataTargets: ['attacker'] },
        { advance: 30 },
      ],
    }),
    // werebeast.lua itself, from the normal form: four triggers, the were time, and the reversion.
    were('replay-cycle', 62, {
      sourceComponents: ['werebeast'],
      switchGraph: true,
      stategraphOnly: true,
      steps: [
        ...settle,
        { componentCall: ['werebeast', 'TriggerDelta', 3] },
        { advance: 2 },
        { componentCall: ['werebeast', 'TriggerDelta', 1] },
        { advance: 60 },
        over(),
        { advance: 28 },
        over(),
        { advance: 2 },
        { componentCall: ['werebeast', 'SetNormal'] },
        { advance: 40 },
        over(),
        { advance: 2 },
      ],
    }),
    were('replay-wander', 63, { locations: { home: [30, 0, 0] }, steps: [{ advance: 60 }] }),
    were('replay-eat', 64, {
      actions: ['EAT'],
      actionResults: true,
      entities: [meat],
      steps: [{ advance: 24 }, over(), { advance: 30 }, over(), { advance: 2 }],
    }),
    were('replay-eat-gone', 65, {
      actions: ['EAT'],
      actionResults: true,
      entities: [meat],
      steps: [{ advance: 10 }, { removeTarget: 'meat' }, { advance: 20 }, over(), { advance: 2 }],
    }),
    were('replay-chase', 66, {
      entities: [{ ...player, position: [8, 0, 0] }],
      steps: [
        { advance: 60 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 40 },
        over('animqueueover'),
        { advance: 10 },
      ],
    }),
    were('replay-aggressive', 67, {
      actions: ['EAT'],
      entities: [{ ...player, position: [2, 0, 0], combat: { target: 'self', defaultdamage: 10 } }, meat],
      steps: [attacked(), { advance: 13 }, over(), { advance: 30 }],
    }),
    were('replay-walk', 68, {
      stategraphOnly: true,
      steps: [
        ...settle,
        { locomotor: ['WalkInDirection', 0] },
        { advance: 4 },
        over(),
        { advance: 20 },
        over(),
        { advance: 2 },
        { locomotor: ['Stop'] },
        { advance: 4 },
        over(),
        { advance: 2 },
      ],
    }),
    ...sharedStates(were, 80, settle),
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
