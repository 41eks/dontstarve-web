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

const instance = 'BeeGuardInstance';

const clips = () => bankClips('anim/bee_guard.zip', 'bee_guard');
const tuning = [
  'BEEGUARD_HEALTH',
  'BEEGUARD_DAMAGE',
  'BEEGUARD_ATTACK_PERIOD',
  'BEEGUARD_ATTACK_RANGE',
  'BEEGUARD_PUFFY_DAMAGE',
  'BEEGUARD_PUFFY_ATTACK_PERIOD',
  'BEEGUARD_SPEED',
  'BEEGUARD_DASH_SPEED',
  'BEEGUARD_GUARD_RANGE',
  'BEEGUARD_AGGRO_DIST',
  'BEE_ALLERGY_EXTRADAMAGE',
];
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'beeguard',
  master: true,
  seed,
  stategraph: true,
  instanceMethods: ['PrereplicateComponent'],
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
const queen = position => ({
  id: 'queen',
  position,
  physicsRadius: 1.4,
  tags: ['_combat', '_health', 'bee', 'beequeen', 'epic'],
  health: { dead: false },
  queen: {},
});
const replay = (name, seed, { declarations, steps = [], queries = {}, ...options } = {}) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    sourceComponents: ['entitytracker', 'knownlocations', 'stuckdetection'],
    queries: {
      freezable: { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      inventory: { IsInsulated: false },
      ...queries,
    },
    spawnStubs: ['bee_poof', 'ocean_splash_med', 'electrocute_fx'],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      oldTarget: true,
      encounter: true,
      army: true,
      hitRange: 1.5,
      random: 0.5,
      traceRandom: true,
      locations: 'source',
      locomotorUpdates: true,
      startTick: 150,
      requires: ['componentutil', 'physics', 'mathutil', 'ocean_util', 'components/combat_replica'],
      sources: ['ocean_util.lua'],
      entities: [],
      ...options,
      steps,
    },
  });
const done = (event = 'animover') => ({ animationDone: event });
const command = () => ({ event: 'gotcommander', data: { commander: 'queen' }, dataTargets: ['commander'] });
const dismiss = () => ({ event: 'lostcommander', data: { commander: 'queen' }, dataTargets: ['commander'] });
const doattack = () => ({ event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] });
const attacked = () => ({ event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] });

const profile = {
  file: 'prefabs/beeguard.lua',
  scenes: standardScenes('beeguard', {
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: ['prefabs/beeguard.lua', 'prefabs/stinger.lua', 'prefabs/fx.lua'],
    animations: { bee_guard: ['bee_guard.zip'], stinger: ['stinger.zip'] },
    extraModules: [
      'components/lootdropper',
      'behaviours/chaseandattack',
      'behaviours/runaway',
      'behaviours/wander',
      'behaviours/doaction',
      'behaviours/findflower',
      'behaviours/panic',
      'behaviours/leash',
      'behaviours/avoidelectricfence',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'ocean_util'],
  replayAnimationSeconds: () => clipSeconds(clips(), 'beeguard'),
  scenarios: [
    { name: 'client', prefab: 'beeguard', master: false, seed: 42 },
    master('master', 42),
    // Spawned beside its queen, it drifts out until BEEGUARD_GUARD_RANGE, then keeps its place.
    replay('replay-spawnin', 80, {
      declarations: true,
      entities: [queen([-1, 0, 0])],
      steps: [
        { instanceCall: 'OnSpawnedGuard', args: ['queen'] },
        command(),
        { advance: 10 },
        { moveTarget: ['queen', -6, 0, 0] },
        { advance: 11 },
        done(),
        { advance: 40 },
      ],
    }),
    // On its own it goes for the nearest player, stings, and backs off while its attack cools down.
    replay('replay-attack', 81, {
      entities: [player('player', [1, 0, 0])],
      steps: [{ advance: 97 }, done(), { advance: 60 }, done(), { advance: 60 }],
    }),
    // focustarget: puffy and dashing, then calm again.
    replay('replay-focus', 82, {
      entities: [queen([4, 0, 0]), player('player', [10, 0, 0])],
      steps: [
        command(),
        { advance: 1 },
        { instanceCall: 'FocusTarget', args: ['player'] },
        { advance: 40 },
        { instanceCall: 'FocusTarget', args: [] },
        { advance: 40 },
      ],
    }),
    // Past BEEGUARD_AGGRO_DIST of the queen its target is let go.
    replay('replay-formation', 83, {
      entities: [queen([4, 0, 0]), player('player', [30, 0, 0])],
      steps: [command(), { advance: 1 }, { target: 'player' }, { advance: 40 }, dismiss(), { advance: 40 }],
    }),
    replay('replay-hit', 84, {
      stategraphOnly: true,
      entities: [player('player', [1, 0, 0])],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 4 },
        doattack(),
        { advance: 40 },
        done(),
        { advance: 2 },
        attacked(),
        { advance: 21 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-walk', 85, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 8 },
        done(),
        { advance: 29 },
        done(),
        { advance: 3 },
        { locomotor: ['Stop'] },
        { advance: 8 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-flee', 86, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'flee' }, { advance: 110 }],
    }),
    // Told to flee while busy, it goes once idle.
    replay('replay-flee-busy', 87, {
      stategraphOnly: true,
      entities: [player('player', [1, 0, 0])],
      steps: [
        { advance: 1 },
        { target: 'player' },
        doattack(),
        { advance: 5 },
        { event: 'flee' },
        { advance: 22 },
        done(),
        { advance: 5 },
      ],
    }),
    replay('replay-death', 88, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'death', data: { cause: 'unknown' } }, { advance: 24 }, done(), { advance: 70 }],
    }),
    replay('replay-sleep', 89, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'gotosleep' },
        { advance: 36 },
        done(),
        { advance: 10 },
        { event: 'onwakeup' },
        { advance: 37 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-freeze', 90, {
      stategraphOnly: true,
      queries: { freezable: { IsFrozen: true, IsThawing: false } },
      steps: [
        { advance: 1 },
        { event: 'freeze' },
        { advance: 10 },
        { event: 'onthaw' },
        { advance: 10 },
        { event: 'unfreeze' },
        { advance: 20 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-electrocute', 91, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'electrocute', data: {} }, { advance: 40 }, done(), { advance: 3 }],
    }),
    replay('replay-offscreen', 92, {
      stategraphOnly: true,
      steps: [
        { asleep: true },
        { instanceCall: 'OnEntitySleep' },
        { advance: 100 },
        { asleep: false },
        { instanceCall: 'OnEntityWake' },
        { advance: 10 },
        { asleep: true },
        { instanceCall: 'OnEntitySleep' },
        { advance: 302 },
      ],
    }),
  ],
  typeImports: [
    [instance, '../beeguard'],
    ['BeeQueenInstance', '../beequeen'],
    ['CombatInst', '../../../componets/src/combat'],
  ],
};

function config(snapshot) {
  const { client, master, replay, calls } = reader(snapshot);
  const { tuning: values } = master;
  const table = clips();
  const bank = args(client, 'AnimState', 'SetBank')[0];
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: table, facings: facings(client) });
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const states = name => entered(replay(name)).join();
  const [puffyBuild, calmBuild] = calls('focus', 'AnimState', 'SetBuild').map(([build]) => build);
  assertChecks('beeguard', {
    'bee_guard bank, six-faced': [
      bank === 'bee_guard',
      facings(client) === 6,
      Object.keys(catalog.clipsNotInBank).length === 0,
    ],
    'SGbeeguard from init and beeguardbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGbeeguard',
      snapshot.declarations.stategraphs[0].graphs[0].initialState === 'init',
      args(master, 'inst', 'SetBrain')[0] === 'brains/beeguardbrain.lua',
    ],
    'BEEGUARD_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.BEEGUARD_HEALTH,
      args(master, 'components.combat', 'SetRange')[0] === values.BEEGUARD_ATTACK_RANGE,
      retargetPeriod === 2 && retarget.name === 'RetargetFn',
    ],
    'spawned in, then on its way': [states('spawnin').startsWith('idle,spawnin,idle')],
    'puffy for a target, calm without': [
      puffyBuild === 'bee_guard_puffy_build',
      calmBuild === args(client, 'AnimState', 'SetBuild')[0],
    ],
    'flies off': [calls('flee', 'inst', 'Remove').length === 1, states('flee-busy').endsWith('attack,idle,flyaway')],
  });
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  return {
    prefab: snapshot.prefab,
    archives: ['bee_guard.zip', 'bee_guard_build.zip', 'bee_guard_puffy_build.zip'],
    bank,
    build: calmBuild,
    puffyBuild,
    facings: facings(client),
    scale: args(client, 'Transform', 'SetScale')[0],
    ...catalog,
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    clipSeconds: Object.fromEntries(
      Object.entries(clipSeconds(table, 'beeguard')).sort(([a], [b]) => a.localeCompare(b)),
    ),
    tags: tags(client).filter(tag => tag !== '__follower'),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: { width: shadowWidth, height: shadowHeight },
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    tuning: Object.fromEntries(tuning.map(name => [name, values[name]])),
    chanceLoot: args(master, 'components.lootdropper', 'AddChanceLoot'),
    playerdamagepercent: written(master, 'components.combat', 'playerdamagepercent'),
    hiteffectsymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    retargetPeriod,
    sleeperResistance: args(master, 'components.sleeper', 'SetResistance')[0],
    freezableResistance: args(master, 'components.freezable', 'SetResistance').at(-1),
    timeToStuck: args(master, 'components.stuckdetection', 'SetTimeToStuck')[0],
    hitRecovery: written(master, 'inst', 'hit_recovery'),
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  const data = type => ({ parameters: [instance, type], returnType: 'void' });
  const bool = { parameters: [instance], returnType: 'boolean' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      EnableBuzz: data('boolean'),
      OnEntityWake: inst,
      OnEntitySleep: inst,
      OnLoadPostPass: inst,
      ShouldSleep: bool,
      ShouldWake: bool,
      CheckFocusTarget: { parameters: [instance], returnType: 'CombatInst | undefined' },
      RetargetFn: { parameters: [instance], returnType: 'CombatInst | undefined | [CombatInst, boolean]' },
      KeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      bonus_damage_via_allergy: { parameters: [instance, 'CombatInst'], returnType: 'number' },
      CanShareTarget: { parameters: ['CombatInst'], returnType: 'boolean' },
      GetQueen: { parameters: [instance], returnType: 'BeeQueenInstance | undefined' },
      OnAttacked: data('{ readonly attacker?: CombatInst }'),
      OnAttackOther: data('{ readonly target?: CombatInst }'),
      AddToArmy: data('BeeQueenInstance'),
      OnSpawnedGuard: data('BeeQueenInstance'),
      FocusTarget: data('CombatInst | undefined'),
      OnGotCommander: data('{ readonly commander: BeeQueenInstance }'),
      OnLostCommander: data('{ readonly commander: BeeQueenInstance }'),
    },
  });
}

export default { prefab: 'beeguard', profile, config, signatures };
