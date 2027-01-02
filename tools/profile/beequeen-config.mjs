import { clipCatalog } from './clip-scan.mjs';
import {
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks, reader } from './hound-profile.mjs';
import { entered } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'BeeQueenInstance';

/** The bank's clips are in bee_queen_basic.zip and bee_queen_actions.zip. */
const clips = () =>
  new Map([
    ...bankClips('anim/bee_queen_basic.zip', 'bee_queen'),
    ...bankClips('anim/bee_queen_actions.zip', 'bee_queen'),
  ]);
const tuning = [
  'BEEQUEEN_HEALTH',
  'BEEQUEEN_DAMAGE',
  'BEEQUEEN_ATTACK_PERIOD',
  'BEEQUEEN_ATTACK_RANGE',
  'BEEQUEEN_HIT_RANGE',
  'BEEQUEEN_SPEED',
  'BEEQUEEN_HIT_RECOVERY',
  'BEEQUEEN_MIN_GUARDS_PER_SPAWN',
  'BEEQUEEN_MAX_GUARDS_PER_SPAWN',
  'BEEQUEEN_TOTAL_GUARDS',
  'BEEQUEEN_CHASE_TO_RANGE',
  'BEEQUEEN_MAX_STUN_LOCKS',
  'BEEQUEEN_DODGE_SPEED',
  'BEEQUEEN_DODGE_HIT_RECOVERY',
  'BEEQUEEN_AGGRO_DIST',
  'BEEQUEEN_DEAGGRO_DIST',
  'BEEQUEEN_EPICSCARE_RANGE',
  'BEEQUEEN_SPAWNGUARDS_CD',
  'BEEQUEEN_SPAWNGUARDS_CHAIN',
  'BEEQUEEN_FOCUSTARGET_CD',
  'BEEQUEEN_FOCUSTARGET_RANGE',
  'BEEGUARD_GUARD_RANGE',
  'BEEGUARD_SQUAD_SIZE',
  'BEE_ALLERGY_EXTRADAMAGE',
  'SANITYAURA_HUGE',
];
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'beequeen',
  master: true,
  seed,
  stategraph: true,
  componentMethods: { floater: ['Erode'] },
  tuning,
  ...options,
});
const player = (id, position) => ({
  id,
  position,
  physicsRadius: 0.5,
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
});
/** What the next SpawnPrefab("beeguard") returns. */
const spawned = id => ({
  id,
  spawn: 'beeguard',
  position: [0, 0, 0],
  physicsRadius: 0.75,
  health: { dead: false },
  guard: {},
});
/** A guard already with her, `angle` degrees round her at BEEGUARD_GUARD_RANGE. */
const guard = (id, angle, state = {}) => {
  const [x, z] = [Math.cos, Math.sin].map(fn => 4 * fn((angle * Math.PI) / 180));
  return {
    id,
    position: [x, 0, z],
    physicsRadius: 0.75,
    health: { dead: false },
    guard: { offset: [x, 0, z], ...state },
  };
};
const enlist = id => ({ componentCall: ['commander', 'AddSoldier', id] });
const replay = (name, seed, { declarations, steps = [], queries = {}, ...options } = {}) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    sourceComponents: [
      'commander',
      'epicscare',
      'grouptargeter',
      'healthtrigger',
      'knownlocations',
      'stuckdetection',
      'timer',
    ],
    queries: {
      freezable: { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      inventory: { IsInsulated: false },
      ...queries,
    },
    spawnStubs: ['honey_trail', 'ocean_splash_ripple', 'electrocute_fx'],
    spawnStubMethods: ['SetVariation'],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      oldTarget: true,
      encounter: true,
      army: true,
      hitRange: 6,
      random: 0.5,
      traceRandom: true,
      locations: 'source',
      locomotorUpdates: true,
      startTick: 150,
      requires: ['componentutil', 'physics', 'mathutil', 'ocean_util', 'components/combat_replica'],
      sources: ['components/commander.lua', 'components/epicscare.lua', 'ocean_util.lua'],
      entities: [],
      ...options,
      steps: [{ componentCall: ['knownlocations', 'RememberLocation', 'spawnpoint', { vector: [0, 0, 0] }] }, ...steps],
    },
  });
const done = (event = 'animover') => ({ animationDone: event });
const doattack = () => ({ event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] });
const attacked = (attacker = 'player') => ({
  event: 'attacked',
  data: { attacker, damage: 10 },
  dataTargets: ['attacker'],
});
/** Past one health trigger. */
const phase = (from, to) => ({ event: 'healthdelta', data: { amount: -100, oldpercent: from, newpercent: to } });
const screech = [{ advance: 63 }, done(), { advance: 2 }];
const phase3 = [phase(1, 0.7), ...screech, phase(0.6, 0.45), ...screech];
const swarm = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7'];
const ring = swarm.map((id, i) => guard(id, i * 50));

const profile = {
  file: 'prefabs/beequeen.lua',
  scenes: standardScenes('beequeen', {
    // Without one it is not in AllPlayers, where she looks for her targets.
    attackerUserid: 'KU_attacker',
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: [
      'prefabs/beequeen.lua',
      'prefabs/beeguard.lua',
      'prefabs/honey_trail.lua',
      'prefabs/royal_jelly.lua',
      'prefabs/honeycomb.lua',
      'prefabs/honey.lua',
      'prefabs/stinger.lua',
      'prefabs/hats.lua',
      'prefabs/blueprint.lua',
      'prefabs/sketch.lua',
    ],
    animations: {
      blueprint_rare: ['blueprint_rare.zip'],
      blueprint: ['blueprint.zip'],
      blueprint_sketch: ['blueprint_sketch.zip'],
      hivehat: ['hat_hive.zip'],
      honey_trail: ['honey_trail.zip'],
      bee_queen: ['bee_queen_basic.zip', 'bee_queen_actions.zip'],
      bee_guard: ['bee_guard.zip'],
      honey: ['honey.zip'],
      honeycomb: ['honeycomb.zip'],
      stinger: ['stinger.zip'],
      royal_jelly: ['royal_jelly.zip'],
    },
    extraModules: [
      'components/lootdropper',
      'behaviours/chaseandattack',
      'behaviours/faceentity',
      'behaviours/wander',
      'behaviours/leash',
      'behaviours/panic',
      'behaviours/runaway',
      'behaviours/avoidelectricfence',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil'],
  replayAnimationSeconds: () => clipSeconds(clips(), 'beequeen'),
  scenarios: [
    { name: 'client', prefab: 'beequeen', master: false, seed: 42 },
    master('master', 42),
    // Alone: she calls her guards, wanders, and after 15 seconds without a target flies off.
    replay('replay-flee', 60, {
      declarations: true,
      entities: swarm.slice(0, 5).map(spawned),
      steps: [
        { advance: 41 },
        done(),
        { advance: 20 },
        done(),
        { advance: 450 },
        done(),
        { advance: 2 },
        { advance: 110 },
      ],
    }),
    // A player in range: she screeches, calls guards, comes after them and stings.
    replay('replay-engage', 61, {
      entities: [player('player', [12, 0, 0]), player('player2', [70, 0, 0]), ...swarm.slice(0, 5).map(spawned)],
      steps: [
        { advance: 42 },
        done(),
        { advance: 26 },
        ...screech,
        { advance: 14 },
        done(),
        { advance: 10 },
        { moveTarget: ['player', 3, 0, 0] },
        { advance: 70 },
        done(),
        { advance: 40 },
        done(),
        { advance: 3 },
      ],
    }),
    // What she drips when a sting lands, and when it misses.
    replay('replay-sting', 62, {
      stategraphOnly: true,
      entities: [player('player', [3, 0, 0])],
      steps: [
        { advance: 60 },
        { target: 'player' },
        doattack(),
        { advance: 14 },
        { event: 'onattackother', data: { target: 'player' }, dataTargets: ['target'] },
        { event: 'onmissother' },
        { advance: 16 },
        done(),
        { advance: 2 },
      ],
    }),
    // Honey while standing, walking and dodging.
    replay('replay-honey', 63, {
      stategraphOnly: true,
      steps: [
        { advance: 60 },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 16 },
        done(),
        { advance: 36 },
        done(),
        { advance: 20 },
        { locomotor: ['Stop'] },
        { advance: 2 },
        done(),
        { advance: 2 },
        { instanceCall: 'StopHoney' },
        { advance: 60 },
        { instanceCall: 'StartHoney' },
        { advance: 7 },
      ],
    }),
    // Each quarter of health lost screeches, and changes what she may do next.
    replay('replay-phases', 64, {
      entities: [player('player', [6, 0, 0]), ...ring, ...['h1', 'h2', 'h3', 'h4', 'h5'].map(spawned)],
      steps: [
        ...swarm.slice(0, 4).map(enlist),
        phase(1, 0.7),
        ...screech,
        { advance: 60 },
        done(),
        { advance: 40 },
        done(),
        { advance: 10 },
        phase(0.6, 0.45),
        ...screech,
        phase(0.4, 0.2),
        ...screech,
      ],
    }),
    // More guards join those she has: the circle is dealt out anew.
    replay('replay-reinforce', 65, {
      stategraphOnly: true,
      entities: [...ring.slice(0, 3), ...['h1', 'h2', 'h3', 'h4', 'h5'].map(spawned)],
      steps: [
        ...swarm.slice(0, 3).map(enlist),
        { advance: 1 },
        { event: 'spawnguards' },
        { advance: 41 },
        done(),
        { advance: 2 },
      ],
    }),
    // Two players share seven guards between them; she urges the guards on three times.
    replay('replay-focus', 66, {
      stategraphOnly: true,
      entities: [player('player', [6, 0, 1]), player('player2', [-7, 0, 2]), ...ring],
      steps: [
        ...swarm.map(enlist),
        { advance: 95 },
        ...phase3,
        { event: 'focustarget' },
        { advance: 36 },
        done(),
        { advance: 46 },
        done(),
        { advance: 37 },
        done(),
        { advance: 46 },
        done(),
        { advance: 37 },
        done(),
        { advance: 200 },
      ],
    }),
    // One target, not a player, who fights her; the guards die and she stops.
    replay('replay-focus-creature', 67, {
      stategraphOnly: true,
      entities: [
        {
          id: 'pig',
          position: [5, 0, 0],
          tags: ['_combat', '_health', 'pig'],
          health: { dead: false },
          combat: { target: 'self' },
        },
        ...ring.slice(0, 4),
      ],
      steps: [
        ...swarm.slice(0, 4).map(enlist),
        { advance: 1 },
        ...phase3,
        { target: 'pig' },
        { event: 'focustarget' },
        { advance: 30 },
        ...swarm.slice(0, 4).map(id => ({ targetEvent: [id, 'death'] })),
        { advance: 6 },
        done(),
        { advance: 3 },
      ],
    }),
    // What she wants while busy waits for idle, in idle's order.
    replay('replay-wants', 68, {
      stategraphOnly: true,
      entities: [player('player', [3, 0, 0]), ...ring.slice(0, 4), ...['h1', 'h2', 'h3', 'h4', 'h5'].map(spawned)],
      steps: [
        ...swarm.slice(0, 4).map(enlist),
        { advance: 1 },
        ...phase3,
        { target: 'player' },
        doattack(),
        { advance: 2 },
        { event: 'focustarget' },
        { event: 'spawnguards' },
        { event: 'screech' },
        { advance: 28 },
        done(),
        { advance: 63 },
        done(),
        { advance: 41 },
        done(),
        { advance: 40 },
        { event: 'flee' },
        { advance: 1 },
        { goToState: 'idle' },
        { advance: 110 },
      ],
    }),
    // hit: doattack during it waits for frame 10, and four hits in a row are the most she takes.
    replay('replay-hit', 69, {
      stategraphOnly: true,
      entities: [
        player('player', [3, 0, 0]),
        { id: 'hound', position: [6, 0, 0], tags: ['_combat'], health: { dead: false } },
        ...ring.slice(0, 2),
      ],
      steps: [
        ...swarm.slice(0, 2).map(enlist),
        { advance: 1 },
        attacked(),
        { advance: 5 },
        doattack(),
        { advance: 36 },
        done(),
        { advance: 2 },
        attacked('hound'),
        { advance: 14 },
        done(),
        { advance: 2 },
        attacked(),
        { advance: 14 },
        done(),
        { advance: 40 },
      ],
    }),
    // beequeenhive.lua's DoSpawnQueen puts her here.
    replay('replay-emerge', 70, {
      stategraphOnly: true,
      entities: [
        player('player', [6, 0, 0]),
        { id: 'rabbit', position: [3, 0, 3], tags: ['locomotor'] },
        { id: 'far', position: [20, 0, 3], tags: ['locomotor'] },
        guard('g1', 0, { frozen: true }),
        guard('g2', 90, { asleep: true }),
      ],
      steps: [
        enlist('g1'),
        enlist('g2'),
        { goToState: 'emerge' },
        { advance: 65 },
        done(),
        { advance: 63 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-sleep', 71, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'gotosleep' },
        { advance: 40 },
        done(),
        { advance: 44 },
        done(),
        { advance: 5 },
        { event: 'onwakeup' },
        { advance: 36 },
        done(),
        { advance: 2 },
      ],
    }),
    // Woken out of sleep early, and out of sleeping.
    replay('replay-sleep-interrupted', 72, {
      stategraphOnly: true,
      steps: ['sleep', 'sleeping', 'wake'].flatMap(state => [
        { goToState: state },
        { advance: 33 },
        { goToState: 'idle' },
        { advance: 2 },
      ]),
    }),
    // Thawed, she dodges and wakes whichever guard is not alert.
    replay('replay-freeze', 73, {
      queries: { freezable: { IsFrozen: true, IsThawing: false } },
      entities: [player('player', [3, 0, 0]), guard('g1', 0, { asleep: true })],
      steps: [
        enlist('g1'),
        { advance: 1 },
        { event: 'freeze' },
        { advance: 10 },
        { event: 'onthaw' },
        { advance: 10 },
        { event: 'unfreeze' },
        { advance: 14 },
        done(),
        { advance: 30 },
        done(),
        { advance: 95 },
      ],
    }),
    replay('replay-electrocute', 74, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'electrocute', data: {} }, { advance: 40 }, done(), { advance: 3 }],
    }),
    replay('replay-death', 75, {
      stategraphOnly: true,
      entities: [player('player', [3, 0, 0]), ...ring.slice(0, 3)],
      steps: [
        ...swarm.slice(0, 3).map(enlist),
        { advance: 95 },
        ...phase3,
        { event: 'focustarget' },
        { advance: 20 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 40 },
        done(),
        { advance: 115 },
      ],
    }),
    // Under attack for five seconds, with two players at her: she makes for the clearest spot, quicker.
    replay('replay-dodge', 78, {
      lastAttacked: 1000,
      entities: [player('player', [2, 0, 0]), player('player2', [-2, 0, 1]), ...swarm.slice(0, 5).map(spawned)],
      steps: [
        { advance: 41 },
        done(),
        { advance: 26 },
        ...screech,
        { advance: 100 },
        done(),
        { advance: 60 },
        done(),
        { advance: 120 },
      ],
    }),
    // Off screen she is gone in ten seconds; back on screen in time she stays.
    replay('replay-offscreen', 76, {
      stategraphOnly: true,
      steps: [
        { instanceCall: 'BoostCommanderRange', args: [true] },
        { instanceCall: 'BoostCommanderRange', args: [false] },
        { asleep: true },
        { instanceCall: 'OnEntitySleep' },
        { advance: 100 },
        { asleep: false },
        { instanceCall: 'OnEntityWake' },
        { advance: 340 },
        { asleep: true },
        { instanceCall: 'OnEntitySleep' },
        { advance: 302 },
      ],
    }),
    // The range she commands over shrinks by 4 a second, and is saved while it does.
    replay('replay-load', 77, {
      stategraphOnly: true,
      steps: [{ instanceCall: 'OnLoad', args: [{ boost: 60 }] }, { advance: 170 }],
    }),
  ].filter(Boolean),
  typeImports: [
    [instance, '../beequeen'],
    ['CombatInst', '../../../componets/src/combat'],
  ],
};

function config(snapshot) {
  const { client, master, replay, calls, spawned: made } = reader(snapshot);
  const { tuning: values } = master;
  const bank = args(client, 'AnimState', 'SetBank')[0];
  const table = clips();
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: table, facings: facings(client) });
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === 'beequeen').args[1];
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const states = name => entered(replay(name)).join();
  const triggers = ops(master, 'components.healthtrigger', 'AddTrigger').map(op => op.args[0]);
  assertChecks('beequeen', {
    'bee_queen bank, six-faced, idle_loop looping': [
      bank === 'bee_queen',
      facings(client) === 6,
      args(client, 'AnimState', 'PlayAnimation').join() === 'idle_loop,true',
      Object.keys(catalog.clipsNotInBank).length === 0,
    ],
    'SGbeequeen from init and beequeenbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGbeequeen',
      graph.initialState === 'init',
      args(master, 'inst', 'SetBrain')[0] === 'brains/beequeenbrain.lua',
    ],
    'BEEQUEEN_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.BEEQUEEN_HEALTH,
      args(master, 'components.combat', 'SetRange').join() ===
        [values.BEEQUEEN_ATTACK_RANGE, values.BEEQUEEN_HIT_RANGE].join(),
      retargetPeriod === 3 && retarget.name === 'RetargetFn',
      triggers.join() === '0.75,0.5,0.25',
    ],
    'she calls guards, and flies off alone': [
      made('flee').filter(name => name === 'beeguard').length >= 4,
      states('flee').startsWith('idle,spawnguards,idle') && states('flee').endsWith('flyaway'),
      calls('flee', 'inst', 'Remove').length === 1,
    ],
    'focus: three loops, then the end': [
      states('focus').endsWith(
        'focustarget,focustarget_loop,focustarget_loop,focustarget_loop2,focustarget_loop,focustarget_loop,focustarget_pst,idle',
      ),
    ],
    'emerge screeches; death drops her loot once': [
      states('emerge') === 'idle,emerge,screech,idle',
      calls('death', 'inst', 'DropDeathLoot').length === 1,
    ],
  });
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  return {
    prefab: snapshot.prefab,
    archives: ['bee_queen_basic.zip', 'bee_queen_actions.zip'],
    bank,
    build: args(client, 'AnimState', 'SetBuild')[0],
    facings: facings(client),
    scale: args(client, 'Transform', 'SetScale')[0],
    ...catalog,
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    clipSeconds: Object.fromEntries(
      Object.entries(clipSeconds(table, 'beequeen')).sort(([a], [b]) => a.localeCompare(b)),
    ),
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: { width: shadowWidth, height: shadowHeight },
    flyingSound: args(client, 'SoundEmitter', 'PlaySound'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    tuning: Object.fromEntries(tuning.map(name => [name, values[name]])),
    playerdamagepercent: written(master, 'components.combat', 'playerdamagepercent'),
    hiteffectsymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    retargetPeriod,
    healthTriggers: triggers,
    sleeperResistance: args(master, 'components.sleeper', 'SetResistance')[0],
    timeToStuck: args(master, 'components.stuckdetection', 'SetTimeToStuck')[0],
    commanderRange: args(master, 'components.commander', 'SetTrackingDistance')[0],
    lootTable: loot,
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  const data = type => ({ parameters: [instance, type], returnType: 'void' });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      ...Object.fromEntries(
        [
          'DoHoneyTrail',
          'StartHoney',
          'StopHoney',
          'UpdatePlayerTargets',
          'OnMissOther',
          'UpdateCommanderRange',
          'EnterPhase2Trigger',
          'EnterPhase3Trigger',
          'EnterPhase4Trigger',
          'OnEntitySleep',
          'OnEntityWake',
          'PushMusic',
        ].map(name => [name, inst]),
      ),
      PickHoney: { parameters: [instance], returnType: 'number' },
      TrySpawnHoney: {
        parameters: [instance, 'number', 'number', 'number', 'number', 'number'],
        returnType: 'void',
      },
      RetargetFn: { parameters: [instance], returnType: '[CombatInst | undefined, boolean]' },
      KeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      bonus_damage_via_allergy: { parameters: [instance, 'CombatInst'], returnType: 'number' },
      OnAttacked: data('{ readonly attacker?: CombatInst }'),
      OnAttackOther: data('{ readonly target?: CombatInst }'),
      BoostCommanderRange: data('boolean'),
      SetPhaseLevel: data('number'),
      OnSave: data('{ boost?: number }'),
      OnLoad: data('{ readonly boost?: number } | undefined'),
      ShouldSleep: { parameters: [instance], returnType: 'boolean' },
      ShouldWake: { parameters: [instance], returnType: 'boolean' },
    },
  });
}

export default { prefab: 'beequeen', profile, config, signatures };
