import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  ops,
  persistRegistrations,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const componentMethods = {
  acidinfusible: ['SetFXLevel', 'SetMultipliers'],
  bloomer: [],
  combat: [
    'CanTarget',
    'SetAttackPeriod',
    'SetDefaultDamage',
    'SetKeepTargetFunction',
    'SetRetargetFunction',
    'SetShouldAggroFn',
    'ShareTarget',
  ],
  drownable: ['GetFallingReason'],
  eater: ['CanEat', 'SetCanEatRaw', 'SetDiet', 'TimeSinceLastEating'],
  embarker: [],
  follower: ['AddLoyaltyTime', 'GetLeader', 'GetLoyaltyPercent', 'SetLeader'],
  health: ['IsDead', 'SetMaxHealth', 'StartRegen'],
  inspectable: [],
  inventory: ['DropItem', 'Equip', 'FindItem', 'GetEquippedItem', 'GetItemByName'],
  knownlocations: [],
  locomotor: ['SetAllowPlatformHopping'],
  lootdropper: ['AddRandomLoot', 'SetLoot', 'SetLootSetupFn'],
  named: ['PickNewName'],
  sanityaura: [],
  sleeper: ['IsAsleep', 'SetResistance', 'WakeUp'],
  spawnfader: [],
  talker: ['MakeChatter'],
  timer: ['TimerExists', 'GetTimeLeft', 'StartTimer', 'SetTimeLeft', 'StopTimer'],
  trader: ['IsTryingToTradeWithMe', 'SetAcceptTest'],
};
const archives = [
  'manrabbit_basic',
  'manrabbit_actions',
  'manrabbit_attacks',
  'manrabbit_boat_jump',
  'manrabbit_parasite_death',
  'manrabbit_beard_basic',
  'manrabbit_beard_actions',
];
const clips = () => new Map(archives.flatMap(a => [...bankClips(`anim/${a}.zip`, 'manrabbit')]));
const replay = (steps, stategraphOnly = true) => ({
  world: true,
  stategraphOnly,
  scheduler: true,
  actionResults: true,
  actions: ['PICKUP', 'EAT'],
  random: 0.5,
  startTick: 90,
  entities: [{ id: 'carrot', pickableItem: true, prefab: 'carrot', position: [1, 0, 0] }],
  steps: [{ advance: 2 }, ...steps],
});
const done = [{ animationDone: 'animover' }, { advance: 2 }];
// idle listens for animqueueover.
const idleDone = [{ animationDone: 'animqueueover' }, { advance: 2 }];
const master = (name, seed, options = {}) => ({
  name,
  seed,
  master: true,
  componentMethods,
  stringTable: 'BUNNYMANNAMES',
  traceVoidReturns: true,
  players: [],
  stategraph: true,
  state: { iscaveday: false, isday: false, isacidraining: false },
  queries: {
    drownable: { GetFallingReason: 'nil' },
    health: { IsDead: false, GetPercent: 1 },
    follower: { GetLeader: 'nil', GetLoyaltyPercent: 0 },
    combat: { ValidateTarget: false, HasTarget: false, InCooldown: false },
    eater: { TimeSinceLastEating: 'nil' },
    inventory: { FindItem: 'nil', GetItemByName: 'nil', GetEquippedItem: 'nil' },
    sleeper: { IsAsleep: false, IsInDeepSleep: false },
    knownlocations: { GetLocation: 'nil' },
    trader: { IsTryingToTradeWithMe: false },
    timer: { TimerExists: false },
  },
  ...options,
});
const profile = {
  file: 'prefabs/bunnyman.lua',
  scenes: standardScenes('bunnyman', {
    chains: ['combat', 'freeze', 'hiredCombat', 'ignite'],
    // `near`, not hired, joins from the start: a bunnyman shares its target.
    gift: 'carrot',
    prefabFiles: ['prefabs/bunnyman.lua', 'prefabs/meats.lua', 'prefabs/veggies.lua', 'prefabs/manrabbit_tail.lua'],
    animations: {
      manrabbit: ['manrabbit_basic.zip', 'manrabbit_actions.zip', 'manrabbit_attacks.zip'],
      meat: ['meat.zip'],
      carrot: ['carrot.zip'],
      manrabbit_tail: ['manrabbit_tail.zip'],
    },
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'worldtiledefs', 'behaviours/follow', 'behaviours/faceentity'],
  brainConstants: {
    'brains/bunnymanbrain.lua': [
      'MIN_FOLLOW_DIST',
      'TARGET_FOLLOW_DIST',
      'MAX_FOLLOW_DIST',
      'MAX_WANDER_DIST',
      'LEASH_RETURN_DIST',
      'LEASH_MAX_DIST',
      'STOP_RUN_DIST',
      'MAX_CHASE_TIME',
      'MAX_CHASE_DIST',
      'TRADE_DIST',
      'SEE_FOOD_DIST',
      'SEE_PLAYER_DIST',
    ],
  },
  typeImports: [
    ['PrefabInstance', '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
  ],
  replayAnimationSeconds: () => clipSeconds(clips(), 'manrabbit'),
  scenarios: [
    { name: 'client', master: false, seed: 42, componentMethods },
    master('master', 25, {
      declarations: true,
      steps: [{ run: ['lootdropper', 'SetLootSetupFn', 'lootdropper'] }, { call: ['OnLoad'] }],
      tuning: [
        'BUNNYMAN_PANIC_THRESH',
        'RABBIT_CARROT_LOYALTY',
        'RABBIT_POLITENESS_LOYALTY_BONUS',
        'RABBITKING_STOLEN_MANRABBIT_LOYALTY_TIME',
        'BUNNYMAN_MAX_STUN_LOCKS',
        'BUNNYMAN_SEE_MEAT_DIST',
        'PIG_RUN_SPEED',
        'PIG_WALK_SPEED',
        'BEARDLING_SANITY',
        'DAPPER_BEARDLING_SANITY',
        'PIG_MIN_POOP_PERIOD',
        'PIG_TARGET_DIST',
        'PIG_FULL_LOYALTY_PERCENT',
        'PIG_LOYALTY_PER_HUNGER',
        'PIG_LOYALTY_MAXTIME',
        'SANITYAURA_MED',
        'SANITYAURA_SMALL',
        'RABBITKINGSPEAR_SCARE_RADIUS',
      ],
      replay: replay(idleDone),
    }),
    master('brain', 48, { replay: replay([{ advance: 35 }], false) }),
    master('run', 22, {
      replay: replay([
        { locomotor: ['RunInDirection', 0] },
        { advance: 2 },
        ...done,
        { advance: 20 },
        { locomotor: ['Stop'] },
        { advance: 2 },
      ]),
    }),
    master('sleep', 23, {
      replay: replay([
        { event: 'gotosleep' },
        { advance: 2 },
        ...done,
        { advance: 40 },
        { event: 'onwakeup' },
        { advance: 2 },
        ...done,
      ]),
    }),
    master('walk', 1, {
      replay: replay([
        { locomotor: ['WalkInDirection', 0] },
        { advance: 2 },
        ...done,
        { advance: 18 },
        { locomotor: ['Stop'] },
        { advance: 2 },
      ]),
    }),
    master('pickup', 2, {
      replay: replay([{ bufferedAction: { name: 'PICKUP', target: 'carrot' } }, { advance: 12 }, ...done]),
    }),
    master('cancel', 3, {
      replay: replay([
        { bufferedAction: { name: 'PICKUP', target: 'carrot' } },
        { advance: 3 },
        { removeTarget: 'carrot' },
        { advance: 10 },
        ...done,
      ]),
    }),
    master('cheer', 4, { replay: replay([{ event: 'cheer' }, { advance: 2 }, ...done]) }),
    master('observed-beardlord', 24, {
      sanityObserver: { insanity: true, percent: 0.2 },
      steps: [
        { field: ['sanityaura', 'aurafn', 'self', 'sanity-observer'] },
        { taskAt: 5 },
        { set: ['inst', 'causeofdeath', 'sanity-observer'] },
        { run: ['lootdropper', 'SetLootSetupFn', 'lootdropper'] },
      ],
    }),
    master('nightmare-load', 17, {
      queries: { timer: { TimerExists: true } },
      steps: [{ call: ['OnLoad'] }, { run: ['lootdropper', 'SetLootSetupFn', 'lootdropper'] }],
    }),
    master('nightmare-event', 18, {
      spawnStubs: ['statue_transition_2'],
      steps: [{ event: ['ms_forcenightmarestate', { duration: 30 }] }],
    }),
    master('idle-variants', 19, {
      replay: replay([
        { goToState: 'funnyidle' },
        ...done,
        { goToState: 'refuse' },
        ...done,
        { goToState: 'abandon' },
        ...done,
      ]),
    }),
    master('eat', 20, {
      replay: {
        ...replay([{ bufferedAction: { name: 'EAT', target: 'carrot' } }, { advance: 24 }, ...done]),
        entities: [
          { id: 'carrot', prefab: 'carrot', food: true, timeAlive: 10, position: [1, 0, 0], tags: ['edible_VEGGIE'] },
        ],
      },
    }),
    master('attack', 21, {
      replay: {
        ...replay([{ target: 'carrot' }, { goToState: 'attack' }, { advance: 16 }, ...done]),
        combat: true,
        requires: ['physics', 'components/combat_replica'],
        entities: [{ id: 'carrot', tags: ['_combat', '_health'], health: { dead: false }, position: [1, 0, 0] }],
      },
    }),
    master('timeout', 11, { replay: replay([{ advance: 90 }]) }),
  ],
};
function config(snapshot) {
  const [c, m] = snapshot.recordings;
  const [bank] = args(c, 'AnimState', 'SetBank');
  const [initialClip, initialLoop] = args(c, 'AnimState', 'PlayAnimation');
  const last = (target, method, kind = 'call') => ops(m, 'components.' + target, method, { kind }).at(-1).args[0];
  return {
    prefab: snapshot.prefab,
    bank,
    build: args(c, 'AnimState', 'SetBuild')[0],
    animations: animAssets(c).map(archiveName),
    animationArchives: archives.map(archive => `${archive}.zip`),
    override: args(c, 'AnimState', 'SetClientsideBuildOverride'),
    initialClip,
    initialLoop,
    tags: tags(m),
    facings: facings(c),
    mass: args(c, 'Physics', 'SetMass')[0],
    capsule: args(c, 'Physics', 'SetCapsule'),
    scale: args(c, 'Transform', 'SetScale'),
    shadow: args(c, 'DynamicShadow', 'SetSize'),
    hidden: ops(c, 'AnimState', 'Hide').map(o => o.args[0]),
    startingRun: ops(m, 'components.locomotor', 'runspeed', { kind: 'write' })[0].args[0],
    startingWalk: ops(m, 'components.locomotor', 'walkspeed', { kind: 'write' })[0].args[0],
    hitEffectSymbol: written(m, 'components.combat', 'hiteffectsymbol'),
    maxfollowtime: written(m, 'components.follower', 'maxfollowtime'),
    talkerFontsize: written(c, 'components.talker', 'fontsize'),
    talkerOffset: written(c, 'components.talker', 'offset'),
    acidLevel: args(m, 'components.acidinfusible', 'SetFXLevel')[0],
    acidMultipliers: args(m, 'components.acidinfusible', 'SetMultipliers')[0],
    health: last('health', 'SetMaxHealth'),
    regen: args(m, 'components.health', 'StartRegen'),
    damage: last('combat', 'SetDefaultDamage'),
    period: last('combat', 'SetAttackPeriod'),
    run: last('locomotor', 'runspeed', 'write'),
    walk: last('locomotor', 'walkspeed', 'write'),
    resistance: last('sleeper', 'SetResistance'),
    retarget: last('combat', 'SetRetargetFunction'),
    loot: ops(m, 'components.lootdropper', 'AddRandomLoot').map(op => op.args),
    randomLootCount: written(m, 'components.lootdropper', 'numrandomloot'),
    beardlordLoot: args(
      snapshot.recordings.find(r => r.scenario.name === 'observed-beardlord'),
      'components.lootdropper',
      'SetLoot',
    )[0],
    forcedLoot: args(
      snapshot.recordings.find(r => r.scenario.name === 'nightmare-load'),
      'components.lootdropper',
      'SetLoot',
    )[0],
    diet: args(m, 'components.eater', 'SetDiet'),
    names: written(m, 'components.named', 'possiblenames'),
    tuning: m.tuning,
    brain: snapshot.declarations.brainConstants,
    clipSeconds: clipSeconds(clips(), bank),
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips(), facings: facings(c) }),
  };
}
function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract('PrefabInstance'),
    registrations: persistRegistrations('PrefabInstance', ['OnLoad']),
  });
}
export default { prefab: 'bunnyman', profile, config, signatures };
