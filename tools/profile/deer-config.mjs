import { clipCatalog } from './clip-scan.mjs';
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
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { deerScenes } from './deer-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const prefab = 'deer';
const instance = 'DeerInstance';
/** Any other entity: an attacker, the tree it runs into. */
const entity = 'PrefabInstance';
/** deer.lua assets: the deer bank in deer_basic.zip and deer_action.zip; deer_build.zip holds the build only. */
const archives = ['deer_basic', 'deer_action'];
const clips = () => new Map(archives.flatMap(archive => [...bankClips(`anim/${archive}.zip`, 'deer')]));

const tuning = [
  'DEER_DAMAGE',
  'DEER_HEALTH',
  'DEER_ATTACK_RANGE',
  'DEER_ATTACK_PERIOD',
  'DEER_ATTACKER_REMEMBER_DIST',
  'DEER_WALK_SPEED',
  'DEER_RUN_SPEED',
  'DEER_HIT_RECOVERY',
  'DEER_MAX_STUN_LOCKS',
  'DEER_HERD_MOVE_DIST',
  'DEER_ICE_BURN_PANIC_TIME',
  'DEER_FIRE_FREEZE_WEAR_OFF_TIME',
  'SALTLICK_DEER_USES',
  'TOTAL_DAY_TIME',
  'SEG_TIME',
];
const master = (name, seed, options = {}) => ({
  name,
  prefab,
  master: true,
  seed,
  tuning,
  stategraph: true,
  taskHandles: true,
  worldComponents: {},
  componentMethods: { freezable: ['SetDefaultWearOffTime'] },
  ...options,
});
const player = { id: 'player', tags: ['_combat', '_health', 'character', 'player'], health: { dead: false } };

/**
 * components/deerherding.lua's own class as TheWorld.components.deerherding, with the recorded deer in the herd. The
 * component does not update during a replay: the herd stays at `location`, grazing or not.
 */
const herd = ({ location = [0, 0, 0], grazing = false, offset = [1, 0, 0] } = {}) => ({
  fixture:
    "local inst = ... local herding = require('components/deerherding')({ StartUpdatingComponent = function() end }) " +
    `local deer = { [inst] = true } herding:Init(Vector3(${location.join(', ')}), { GetDeer = function() return deer end }) ` +
    `herding.isgrazing = ${grazing} TheWorld.components.deerherding = herding ` +
    `inst.components.knownlocations:RememberLocation("herdoffset", Vector3(${offset.join(', ')}))`,
});

const replay = (name, seed, { declarations, freezable, players = [], setup = [], ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    players,
    steps: setup,
    sourceComponents: ['knownlocations', 'timer'],
    queries: {
      freezable: freezable ?? { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      drownable: { GetFallingReason: 'nil' },
    },
    spawnStubs: ['electrocute_fx', 'collapse_small', 'deer_growantler_fx'],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      locomotorUpdates: true,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil'],
      locations: 'source',
      entities: [],
      ...options,
    },
  });

const profile = {
  file: 'prefabs/deer.lua',
  scenes: deerScenes,
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil'],
  brainConstants: {
    'brains/deerbrain.lua': ['SOLO_START_FACE_DIST', 'SOLO_KEEP_FACE_DIST', 'HERD_KEEPUP_DIST', 'START_ALERT_DIST'],
  },
  replayAnimationSeconds: () => clipSeconds(clips(), prefab),
  scenarios: [
    { name: 'client', prefab, master: false, seed: 42 },
    master('master', 42, { steps: [{ save: true }, { call: ['OnLoad', {}] }] }),
    // An antler saved and loaded, then shed.
    master('master-antler', 43, {
      steps: [{ call: ['OnLoad', { hasantler: 2 }] }, { save: true }, { call: ['SetAntlered'] }, { save: true }],
    }),
    // queuegrowantler starts the timer once; timerdone of another timer does nothing, growantler draws an antler.
    master('master-grow', 44, {
      sourceComponents: ['timer'],
      steps: [
        { event: ['queuegrowantler', {}] },
        { event: ['queuegrowantler', {}] },
        { event: ['timerdone', { name: 'other' }] },
        { event: ['timerdone', { name: 'growantler' }] },
        { event: ['queuegrowantler', {}] },
      ],
    }),
    // A herd that migrates: awake it waits for the deer to sleep, asleep it starts at once; loading ends it.
    master('master-migrate', 45, {
      steps: [
        { event: ['deerherdmigration', {}] },
        { event: ['deerherdmigration', {}] },
        { save: true },
        { call: ['OnEntitySleep'] },
        { call: ['OnEntityWake'] },
        { call: ['OnEntitySleep'] },
        { task: true },
        { call: ['OnLoad', {}] },
      ],
    }),
    master('master-migrate-asleep', 46, { asleep: true, steps: [{ call: ['OnLoad', { migrating: true }] }] }),
    // KeepTargetFn, OnAttacked, ShareTargetFn, getstatus.
    master('master-combat', 47, {
      steps: [
        { event: ['attacked', { attacker: 'entity:attacker' }] },
        { field: ['inspectable', 'getstatus', 'self'], capture: true },
        { call: ['SetAntlered', 1, false] },
        { field: ['inspectable', 'getstatus', 'self'], capture: true },
      ],
    }),
    // deer_growantler_fx, which SGdeer's growantler leaves behind: the original constructor and its ErodeAway task.
    { name: 'growantler-fx-client', prefab: 'deer_growantler_fx', master: false, seed: 42 },
    { name: 'growantler-fx', prefab: 'deer_growantler_fx', master: true, seed: 42, taskHandles: true },
    // Animation completion follows the bank frame counts (idle_loop 32, eat 59, walk_pre 8, walk_loop 20, walk_pst 8,
    // run_pre 10, run_loop 16, run_pst 10, hit 18, hit_2 29, atk 35, death 34, unshackle 14, unshackle_pst 34,
    // sleep_pre 22, sleep_loop 46, sleep_pst 36, shock_pst 11). An animover pushed at tick T reaches the graph at T + 1.
    // No player, no herd: idle, then graze (math.random() < .25).
    replay('replay-idle', 60, {
      declarations: true,
      stategraphOnly: true,
      steps: [
        { advance: 32 },
        { animationDone: 'animover' },
        { advance: 2 },
        { random: 0.1 },
        { animationDone: 'animover' },
        { advance: 60 },
        { random: 0.5 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // solomentality with nobody near: Wander waits, walks from the entity's own position and holds.
    replay('replay-wander', 61, {
      steps: [
        { advance: 60 },
        { animationDone: 'animover' },
        { advance: 21 },
        { animationDone: 'animover' },
        { advance: 21 },
        { animationDone: 'animover' },
        { advance: 60 },
        { animationDone: 'animover' },
        { advance: 12 },
      ],
    }),
    // A player within SOLO_START_FACE_DIST: FaceEntity turns to it until it is SOLO_KEEP_FACE_DIST away.
    replay('replay-face', 62, {
      players: [{ position: [1.5, 0, 0] }],
      steps: [{ advance: 12 }],
    }),
    // A player hits it: OnAttacked targets and shares, hit plays, and Flee runs away once hit is no longer busy.
    replay('replay-attacked-flee', 63, {
      entities: [{ ...player, userid: 'KU_player', prefab: 'wilson', position: [3, 0, 0] }],
      steps: [
        { advance: 2 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 17 },
        { moveTarget: ['player', 25, 0, 0] },
        { advance: 10 },
        { animationDone: 'animover' },
        { advance: 4 },
      ],
    }),
    // A target that is no player leaves Flee without a runner; the wall ahead makes AttackWall attack it.
    replay('replay-attackwall', 64, {
      entities: [
        { id: 'hound', position: [6, 0, 0], tags: ['_combat', '_health', 'monster'], health: { dead: false } },
        { id: 'wall', position: [1.5, 0, 0], tags: ['wall', '_combat', '_health'], health: { dead: false } },
      ],
      steps: [{ target: 'hound' }, { advance: 45 }],
    }),
    // doattack: attack hits at frame 12 and leaves busy at frame 28; a second one while busy is ignored.
    replay('replay-attack', 65, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 3 },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 32 },
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
        { moveTarget: ['player', 25, 0, 0] },
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // The growantler timer: unshackle, the fx and unshackle_pst, whose onexit shows the antler.
    replay('replay-growantler', 66, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'timerdone', data: { name: 'growantler' } },
        { advance: 15 },
        { animationDone: 'animover' },
        { advance: 35 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // growantler while busy waits in sg.mem for the next idle.
    replay('replay-growantler-busy', 67, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { damage: 10 } },
        { advance: 3 },
        { event: 'growantler' },
        { advance: 15 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // OnCollide: slow, a stump and a rock are ignored; a tree at speed 8 sheds the antler two frames later
    // (deer_antler2, knockoffantler, collapse_small, WorkedBy). Without an antler nothing is left to shed.
    replay('replay-shed', 68, {
      stategraphOnly: true,
      setup: [{ call: ['SetAntlered', 2, false] }],
      entities: [
        { id: 'tree', position: [1, 0, 0], tags: ['tree'], workable: 'CHOP', worked: true },
        { id: 'stump', position: [1, 0, 0], tags: ['tree', 'stump'], workable: 'DIG', worked: true },
        { id: 'rock', position: [1, 0, 0], tags: [], workable: 'MINE', worked: true },
      ],
      steps: [
        { advance: 1 },
        { collide: 'tree', velocity: [2.5, 0, 0] },
        { collide: 'stump', velocity: [8, 0, 0] },
        { collide: 'rock', velocity: [8, 0, 0] },
        { collide: 'tree', velocity: [8, 0, 0] },
        { collide: 'tree', velocity: [8, 0, 0] },
        { advance: 4 },
        { advance: 28 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // death: with an antler frame 23 takes it off and drops math.random(2) boneshards at height 1.
    replay('replay-death', 69, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 34 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-death-antler', 70, {
      stategraphOnly: true,
      setup: [{ call: ['SetAntlered', 1, false] }],
      steps: [{ advance: 1 }, { event: 'death', data: { cause: 'unknown' } }, { advance: 26 }],
    }),
    replay('replay-sleep', 71, {
      stategraphOnly: true,
      steps: [
        { event: 'gotosleep' },
        { advance: 22 },
        { animationDone: 'animover' },
        { advance: 47 },
        { event: 'onwakeup' },
        { advance: 37 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-freeze', 72, {
      stategraphOnly: true,
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-electrocute', 73, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'electrocute', data: {} },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // hauntable.panic comes before Flee.
    replay('replay-haunt-panic', 74, {
      setup: [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }],
      steps: [{ advance: 10 }],
    }),
    // In the herd, beyond HERD_KEEPUP_DIST of its place: Leash runs back.
    replay('replay-herd-leash', 75, {
      setup: [herd({ location: [24, 0, 0] })],
      steps: [{ advance: 12 }, { animationDone: 'animover' }, { advance: 4 }],
    }),
    // 4 units off its place in a roaming herd: the last Leash walks.
    replay('replay-herd-roam', 76, {
      setup: [herd({ location: [4, 0, 0] })],
      steps: [{ advance: 12 }, { animationDone: 'animover' }, { advance: 4 }],
    }),
    // A player within START_ALERT_DIST alerts the herd: FaceEntity while anyone is an alert target.
    replay('replay-herd-alert', 77, {
      setup: [herd()],
      players: [{ position: [5, 0, 0] }],
      steps: [{ advance: 20 }],
    }),
    // Grazing: WaitNode(2), then Wander around the herd's place plus twice the offset, in GetGrazingAngle's direction.
    replay('replay-herd-graze', 78, {
      setup: [herd({ grazing: true, offset: [3, 0, 1] })],
      steps: [{ advance: 130 }, { animationDone: 'animover' }, { advance: 40 }],
    }),
    // At its grazing place Wander asks GetGrazingAngle, away from the herd's middle.
    replay('replay-herd-graze-angle', 79, {
      setup: [herd({ grazing: true, offset: [0.5, 0, 0] })],
      steps: [{ advance: 260 }],
    }),
  ],
  typeImports: [
    [entity, '../prefabInstance'],
    [instance, '../deer'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

function config(snapshot) {
  const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const [client, first, second] = ['client', 'master', 'master-antler'].map(recording);
  const { tuning: values } = first;
  const distances = snapshot.declarations.brainConstants['brains/deerbrain.lua'];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const fx = recording('growantler-fx-client');
  const [fxBank] = args(fx, 'AnimState', 'SetBank');
  const [fxBuild] = args(fx, 'AnimState', 'SetBuild');
  const [fxClip] = args(fx, 'AnimState', 'PlayAnimation');
  const [lootTable, loot] = args(first, 'global', 'SetSharedLootTable', { entity: null });
  const [, shareRange, , shareMax] = args(recording('master-combat'), 'components.combat', 'ShareTarget');
  const [fxLevel, burnTimes] = [
    args(first, 'components.burnable', 'SetFXLevel')[0],
    firstArgs(ops(first, 'components.burnable', 'SetBurnTime')),
  ];
  const [, , burnSymbol] = args(first, 'components.burnable', 'AddBurnFX');
  const antlers = ops(recording('master-grow'), 'inst', 'hasantler', { kind: 'write' }).map(op => op.args[0]);
  if (
    facings(client) !== 6 ||
    facings(fx) !== 6 ||
    initialLoop !== true ||
    lootTable !== prefab ||
    args(first, 'inst', 'SetStateGraph')[0] !== 'SGdeer' ||
    // MakeMediumBurnableCharacter's burn time, then the deer's own.
    burnTimes.length !== 2 ||
    antlers.some(antler => ![1, 2, 3].includes(antler))
  ) {
    throw new Error('Unsupported deer configuration');
  }
  return {
    prefab,
    archives: animAssets(client).map(archiveName),
    bank,
    build: `${build}.zip`,
    initialClip,
    facings: 6,
    ...clipCatalog({
      plays: snapshot.clipPlays.filter(({ within }) => !['unshackle_fn', 'growantler_fn'].includes(within)),
      bankClips: clips(),
      facings: 6,
    }),
    clipSeconds: clipSeconds(clips(), prefab),
    tags: tags(client, profile.file),
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetCapsule')[0] },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    hiddenSymbols: firstArgs(ops(client, 'AnimState', 'Hide')),
    collar: args(client, 'AnimState', 'OverrideSymbol'),
    combatFxHeight: written(first, 'inst', 'override_combat_fx_height'),
    stategraph: args(first, 'inst', 'SetStateGraph')[0],
    components: firstArgs(ops(first, 'inst', 'AddComponent')),
    health: args(first, 'components.health', 'SetMaxHealth')[0],
    combat: {
      damage: args(first, 'components.combat', 'SetDefaultDamage')[0],
      range: args(first, 'components.combat', 'SetRange')[0],
      attackPeriod: args(first, 'components.combat', 'SetAttackPeriod')[0],
      hitEffectSymbol: written(first, 'components.combat', 'hiteffectsymbol'),
      hurtSound: args(first, 'components.combat', 'SetHurtSound')[0],
      keepTargetDistance: values.DEER_ATTACKER_REMEMBER_DIST,
      shareTarget: { range: shareRange, max: shareMax, tag: 'deer' },
      hitRecovery: values.DEER_HIT_RECOVERY,
      maxStunLocks: values.DEER_MAX_STUN_LOCKS,
    },
    sleepResistance: args(first, 'components.sleeper', 'SetResistance')[0],
    walkspeed: written(first, 'components.locomotor', 'walkspeed'),
    runspeed: written(first, 'components.locomotor', 'runspeed'),
    loot: loot.map(([item, chance]) => ({ prefab: item, chance })),
    burnable: { fxLevel, burnTime: burnTimes[1], symbol: burnSymbol },
    propagator: propagator([first, second], 'small'),
    freezable: {
      shatterFxLevel: args(first, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: ops(first, 'components.freezable', 'SetResistance').at(-1).args[0],
      wearOffTime: args(first, 'components.freezable', 'SetDefaultWearOffTime')[0],
      symbol: args(first, 'components.freezable', 'AddShatterFX')[2],
    },
    hauntCooldown: written(first, 'components.hauntable', 'cooldown'),
    saltlickUses: args(first, 'components.saltlicker', 'SetUp')[0],
    /** math.random(3), the antler's build symbol and deer_antler<n> drop. */
    antlerTypes: 3,
    dayTime: values.TOTAL_DAY_TIME,
    segTime: values.SEG_TIME,
    brain: {
      period: 0.25,
      attackerRememberDistance: values.DEER_ATTACKER_REMEMBER_DIST,
      soloFace: { start: distances.SOLO_START_FACE_DIST, keep: distances.SOLO_KEEP_FACE_DIST },
      herdKeepup: distances.HERD_KEEPUP_DIST,
      startAlert: distances.START_ALERT_DIST,
    },
    growantlerFx: {
      prefab: 'deer_growantler_fx',
      archive: 'deer_unshackle.zip',
      bank: fxBank,
      build: `${fxBuild}.zip`,
      ...snapshotClips(
        { clipPlays: snapshot.clipPlays.filter(({ within }) => within === 'growantler_fn') },
        'anim/deer_unshackle.zip',
        fxBank,
        6,
      ),
      initialClip: fxClip,
      facings: 6,
      tags: tags(fx, profile.file),
      finalOffset: args(fx, 'AnimState', 'SetFinalOffset')[0],
      erodeDelay: args(recording('growantler-fx'), 'inst', 'DoTaskInTime')[0],
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance, ['OnLoad']),
    localContracts: { fn: { parameters: [], returnType: instance } },
  });
}

export default { prefab, profile, config, signatures };
