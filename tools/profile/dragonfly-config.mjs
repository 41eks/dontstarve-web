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

const instance = 'DragonflyInstance';

/** The bank's clips are in dragonfly_basic.zip and dragonfly_actions.zip. */
const clips = () =>
  new Map([
    ...bankClips('anim/dragonfly_basic.zip', 'dragonfly'),
    ...bankClips('anim/dragonfly_actions.zip', 'dragonfly'),
  ]);
/**
 * atk is 31 frames from the side, 29 from behind and 40 from the front. The Lua's animover follows the facing the engine
 * draws, which the source does not say for a server; the clocks here use the side's.
 */
const seconds = () => {
  const table = clips();
  const atk = table.get('atk');
  return clipSeconds(
    new Map([...table, ['atk', { ...atk, entries: atk.entries.filter(entry => entry.facing === 5) }]]),
    'dragonfly',
  );
};
const tuning = [
  'DRAGONFLY_HEALTH',
  'DRAGONFLY_DAMAGE',
  'DRAGONFLY_ATTACK_PERIOD',
  'DRAGONFLY_ATTACK_RANGE',
  'DRAGONFLY_HIT_RANGE',
  'DRAGONFLY_SPEED',
  'DRAGONFLY_FIRE_ATTACK_PERIOD',
  'DRAGONFLY_FIRE_DAMAGE',
  'DRAGONFLY_FIRE_HIT_RANGE',
  'DRAGONFLY_FIRE_SPEED',
  'DRAGONFLY_RESET_DIST',
  'DRAGONFLY_AGGRO_DIST',
  'DRAGONFLY_STUN',
  'DRAGONFLY_STUN_PERIOD',
  'DRAGONFLY_STUN_DURATION',
  'DRAGONFLY_STUN_COOLDOWN',
  'DRAGONFLY_STUN_RESIST',
  'DRAGONFLY_ENRAGE_DURATION',
  'DRAGONFLY_BREAKOFF_DAMAGE',
  'DRAGONFLY_FREEZE_RESIST',
  'DRAGONFLY_POUND_CD',
  'DRAGONFLY_HIT_RECOVERY',
  'DRAGONFLY_FLYING_HIT_RECOVERY',
  'DRAGONFLY_FREEZE_THRESHOLD',
  'DRAGONFLY_ENRAGED_FREEZE_THRESHOLD',
];
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'dragonfly',
  master: true,
  seed,
  stategraph: true,
  componentMethods: {
    locomotor: ['SetExternalSpeedMultiplier', 'RemoveExternalSpeedMultiplier'],
    freezable: ['SetExtraResist'],
    sleeper: ['SetExtraResist'],
    propagator: ['StartSpreading', 'StopSpreading'],
  },
  tuning,
  ...options,
});
const player = (id, position) => ({
  id,
  position,
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
});
const lavae = id => ({ id, spawn: 'lavae', position: [2, 0, 0], health: { dead: false } });
/** RampingSpawner's first wave: floor(Lerp(4, 10, 1 / 6)). */
const swarm = ['lavae1', 'lavae2', 'lavae3', 'lavae4', 'lavae5'];
const spawner = { id: 'spawner', position: [0, 0, 0], childspawner: {} };
const pond = position => ({ id: 'pond', position, tags: ['lava'] });
const replay = (
  name,
  seed,
  { declarations, players = [], spawnpoint = [0, 0, 0], queries = {}, steps = [], ...options },
) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    players,
    sourceComponents: [
      'damagetracker',
      'grouptargeter',
      'healthtrigger',
      'rampingspawner',
      'stuckdetection',
      'stunnable',
      'groundpounder',
      'knownlocations',
    ],
    queries: {
      freezable: { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      moisture: { GetMoisture: 0 },
      inventory: { IsInsulated: false },
      ...queries,
    },
    spawnStubs: [
      'firesplash_fx',
      'tauntfire_fx',
      'attackfire_fx',
      'vomitfire_fx',
      'firering_fx',
      'electrocute_fx',
      'dragon_scales',
    ],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      oldTarget: true,
      encounter: true,
      hitRange: 5,
      random: 0.5,
      traceRandom: true,
      locations: 'source',
      startTick: 150,
      requires: ['componentutil', 'physics', 'mathutil', 'components/combat_replica'],
      sources: ['components/groundpounder.lua', 'components/rampingspawner.lua'],
      entities: [],
      ...options,
      steps: [
        { componentCall: ['knownlocations', 'RememberLocation', 'spawnpoint', { vector: spawnpoint }] },
        ...steps,
      ],
    },
  });
const done = (event = 'animover') => ({ animationDone: event });
const doattack = () => ({ event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] });
const attacked = () => ({ event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] });
const shocked = () => ({
  event: 'attacked',
  data: { attacker: 'player', damage: 10, stimuli: 'electric' },
  dataTargets: ['attacker'],
});
const transform = transformstate => ({ event: 'transform', data: { transformstate } });
const hurt = (amount, oldpercent = 1, newpercent = 0.95) => ({
  event: 'healthdelta',
  data: { amount, oldpercent, newpercent },
});
/** transform_fire: TransformFire at frame 7, 42 frames. */
const enrage = [{ advance: 1 }, transform('fire'), { advance: 43 }, done(), { advance: 2 }];

const profile = {
  file: 'prefabs/dragonfly.lua',
  scenes: standardScenes('dragonfly', {
    // Whose camera it shakes.
    attackerUserid: 'KU_attacker',
    chains: ['combat', 'freeze'],
    prefabFiles: [
      'prefabs/dragonfly.lua',
      'prefabs/dragon_scales.lua',
      'prefabs/blueprint.lua',
      'prefabs/sketch.lua',
      'prefabs/lavae_egg.lua',
      'prefabs/meats.lua',
      'prefabs/goldnugget.lua',
      'prefabs/gem.lua',
    ],
    animations: {
      blueprint_rare: ['blueprint_rare.zip'],
      blueprint: ['blueprint.zip'],
      blueprint_sketch: ['blueprint_sketch.zip'],
      dragon_scales: ['dragon_scales.zip'],
      lavae_egg: ['lavae_egg.zip'],
      meat: ['meat.zip'],
      goldnugget: ['gold_nugget.zip'],
      gems: ['gems.zip'],
      dragonfly: ['dragonfly_basic.zip', 'dragonfly_actions.zip'],
    },
    extraModules: [
      'components/lootdropper',
      'behaviours/chaseandattack',
      'behaviours/leash',
      'behaviours/wander',
      'behaviours/doaction',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil'],
  replayAnimationSeconds: seconds,
  scenarios: [
    { name: 'client', prefab: 'dragonfly', master: false, seed: 42 },
    master('master', 42),
    master('master-winters-feast', 43, { specialEvent: 'winters_feast' }),
    replay('replay-idle', 60, { declarations: true, steps: [{ advance: 40 }] }),
    replay('replay-chase', 61, {
      home: 'spawner',
      entities: [player('player', [12, 0, 0]), player('player2', [40, 0, 0]), spawner],
      steps: [
        { advance: 60 },
        done(),
        { advance: 10 },
        { moveTarget: ['player', 3, 0, 0] },
        { advance: 60 },
        done(),
        { advance: 3 },
      ],
    }),
    replay('replay-enraged', 62, {
      stategraphOnly: true,
      entities: [
        player('player', [3, 0, 0]),
        { id: 'tree', position: [4, 0, 1], burning: false },
        { id: 'far', position: [5, 0, 3], health: { dead: false } },
      ],
      steps: [
        ...enrage,
        { target: 'player' },
        doattack(),
        { advance: 19 },
        done(),
        { advance: 28 },
        done(),
        { advance: 15 },
        done(),
        { advance: 2 },
        doattack(),
        { advance: 32 },
        done(),
        { advance: 2 },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 18 },
        done(),
        { advance: 10 },
        { locomotor: ['Stop'] },
        { advance: 20 },
        done('animqueueover'),
        { advance: 2 },
        transform('normal'),
        { advance: 38 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-revert', 63, {
      stategraphOnly: true,
      steps: [{ instanceCall: 'TransformFire' }, { advance: 1840 }, done(), { advance: 2 }],
    }),
    replay('replay-lavae', 64, {
      entities: [player('player', [18, 0, 0]), pond([2, 0, 0]), ...swarm.map(lavae)],
      steps: [
        { advance: 2 },
        { componentCall: ['rampingspawner', 'Start'] },
        ...Array.from({ length: 5 }, () => [{ advance: 80 }, done(), { advance: 10 }]).flat(),
        ...swarm.map(id => ({ targetEvent: [id, 'death'] })),
        { advance: 50 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-health-triggers', 65, {
      stategraphOnly: true,
      steps: [
        ...enrage,
        hurt(-100, 0.9, 0.7),
        { advance: 38 },
        done(),
        { advance: 2 },
        hurt(-100, 0.6, 0.4),
        { componentCall: ['rampingspawner', 'Stop'] },
        hurt(100, 0.4, 0.6),
        { advance: 2 },
      ],
    }),
    replay('replay-stun', 66, {
      stategraphOnly: true,
      nearestPlayer: 'player',
      entities: [player('player', [3, 0, 0])],
      steps: [
        ...enrage,
        hurt(-700),
        { advance: 2 },
        hurt(-700),
        { advance: 31 },
        done(),
        { advance: 5 },
        hurt(-2600),
        attacked(),
        { advance: 17 },
        done(),
        { advance: 260 },
        done(),
        { advance: 10 },
        { advance: 40 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-sleep', 67, {
      stategraphOnly: true,
      steps: [
        ...enrage,
        { event: 'gotosleep' },
        { advance: 211 },
        done('animqueueover'),
        { advance: 37 },
        done(),
        { advance: 5 },
        { event: 'onwakeup' },
        { advance: 42 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-freeze', 68, {
      stategraphOnly: true,
      queries: { freezable: { IsFrozen: true, IsThawing: false } },
      steps: [
        ...enrage,
        { event: 'freeze' },
        { advance: 10 },
        { event: 'onthaw' },
        { advance: 10 },
        { event: 'unfreeze' },
        { advance: 24 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-electrocute', 69, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'electrocute', data: {} },
        { advance: 40 },
        done(),
        { advance: 3 },
        hurt(-1300),
        { advance: 31 },
        done(),
        { advance: 5 },
        { event: 'electrocute', data: {} },
        { advance: 40 },
        done(),
        { advance: 5 },
        { event: 'electrocute', data: {} },
        { advance: 2 },
        { event: 'stun_finished' },
        { advance: 40 },
        done(),
        { advance: 45 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-death', 70, {
      stategraphOnly: true,
      entities: [lavae('lavae1')],
      steps: [
        ...enrage,
        { componentCall: ['rampingspawner', 'SpawnEntity'] },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 40 },
        done(),
        { advance: 160 },
      ],
    }),
    replay('replay-hit', 71, {
      stategraphOnly: true,
      entities: [
        player('player', [3, 0, 0]),
        { id: 'hound', position: [6, 0, 0], tags: ['_combat'], health: { dead: false } },
      ],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 5 },
        doattack(),
        { advance: 40 },
        done(),
        { advance: 2 },
        { event: 'attacked', data: { attacker: 'hound', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 60 },
        attacked(),
        { advance: 12 },
        doattack(),
        { advance: 12 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-reset', 72, {
      home: 'spawner',
      spawnpoint: [70, 0, 0],
      actions: ['GOHOME'],
      entities: [spawner],
      steps: [{ advance: 200 }],
    }),
    replay('replay-reset-homeless', 73, {
      surroundedByWater: true,
      actions: ['GOHOME'],
      steps: [{ advance: 200 }],
    }),
    replay('replay-target-death', 74, {
      stategraphOnly: true,
      entities: [player('player', [3, 0, 0]), player('player2', [8, 0, 0])],
      steps: [
        { advance: 50 },
        { targetEvent: ['player2', 'death'] },
        { advance: 62 },
        { targetEvent: ['player', 'death'] },
        { removeTarget: 'player' },
        { removeTarget: 'player2' },
        { target: false },
        { advance: 380 },
      ],
    }),
    replay('replay-offscreen', 75, {
      stategraphOnly: true,
      home: 'spawner',
      entities: [spawner],
      steps: [
        { asleep: true },
        { instanceCall: 'OnEntitySleep' },
        { advance: 100 },
        { asleep: false },
        { instanceCall: 'OnEntityWake' },
        { advance: 1 },
        { asleep: true },
        { instanceCall: 'OnEntitySleep' },
        { advance: 302 },
      ],
    }),
    replay('replay-load-combat', 76, {
      home: 'spawner',
      actions: ['GOHOME'],
      entities: [spawner],
      steps: [{ instanceCall: 'OnLoad', args: [{ playercombat: true }] }, { advance: 60 }],
    }),
    replay('replay-extinguish', 77, {
      stategraphOnly: true,
      steps: [
        ...enrage,
        { event: 'moisturedelta', data: { old: 80, new: 95 } },
        { event: 'timerdone', data: { name: 'groundpound_cd' } },
        { advance: 2 },
      ],
    }),
    // The pond is 30 away and the dragonfly does not move: it flies over characters until it is stuck, then attacks.
    replay('replay-flyover', 79, {
      entities: [player('player', [3, 0, 0]), pond([30, 0, 0])],
      steps: [
        { advance: 2 },
        { target: 'player' },
        { componentCall: ['rampingspawner', 'Start'] },
        { advance: 21 },
        done(),
        { advance: 37 },
        done(),
        { advance: 37 },
        done(),
        { advance: 60 },
      ],
    }),
    // Each state left early: what onexit restores.
    replay('replay-interrupted', 80, {
      stategraphOnly: true,
      queries: { freezable: { IsFrozen: true, IsThawing: false }, sleeper: { IsAsleep: true, IsInDeepSleep: true } },
      steps: [
        ...enrage,
        ...[
          'knockdown',
          'knockdown_idle',
          'knockdown_hit',
          'knockdown_pst',
          'sleep',
          'sleeping',
          'wake',
          'lavae',
        ].flatMap(state => [{ goToState: state }, { advance: 25 }, { goToState: 'idle' }, { advance: 1 }]),
        { instanceCall: 'TransformFire' },
        { goToState: 'transform_fire' },
        { advance: 1 },
        { instanceCall: 'TransformFire' },
        { advance: 1 },
      ],
    }),
    replay('replay-shocked', 81, {
      stategraphOnly: true,
      entities: [player('player', [3, 0, 0])],
      steps: [
        { advance: 1 },
        shocked(),
        { advance: 30 },
        done(),
        { advance: 2 },
        { goToState: 'knockdown_idle' },
        { advance: 200 },
        shocked(),
        { advance: 3 },
        { goToState: 'idle' },
        { advance: 2 },
        { goToState: 'knockdown_idle' },
        { advance: 1 },
        { event: 'electrocute', data: {} },
        { advance: 30 },
        { goToState: 'idle' },
        { advance: 1 },
      ],
    }),
    replay('replay-land', 78, { stategraphOnly: true, steps: [{ advance: 1 }, { goToState: 'land' }, { advance: 3 }] }),
  ],
  typeImports: [
    [instance, '../dragonfly'],
    ['LavaeInstance', '../lavae'],
    ['CombatInst', '../../../componets/src/combat'],
    ['PrefabInstance', '../prefabInstance'],
    ['Vector3', 'three'],
  ],
};

function config(snapshot) {
  const { client, master, replay, calls, spawned } = reader(snapshot);
  const winter = snapshot.recordings.find(({ scenario }) => scenario.name === 'master-winters-feast');
  const { tuning: values } = master;
  const bank = args(client, 'AnimState', 'SetBank')[0];
  const build = args(client, 'AnimState', 'SetBuild')[0];
  const table = clips();
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: table, facings: facings(client) });
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const fields = component =>
    Object.fromEntries(
      master.operations
        .filter(op => op.target === component && op.kind === 'write')
        .map(op => [op.name, op.args[0]])
        .filter(([, value]) => ['number', 'string', 'boolean'].includes(typeof value)),
    );
  const builds = name => calls(name, 'AnimState', 'SetBuild').map(([value]) => value);
  const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === 'dragonfly')
    .args[1];
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const triggers = ops(master, 'components.healthtrigger', 'AddTrigger').map(op => op.args[0]);
  const states = name => entered(replay(name)).join();
  assertChecks('dragonfly', {
    'dragonfly bank, two builds, six-faced, idle looping': [
      bank === 'dragonfly' && build === 'dragonfly_build',
      args(winter, 'AnimState', 'SetBuild')[0] === 'dragonfly_yule_build',
      facings(client) === 6,
      args(client, 'AnimState', 'PlayAnimation').join() === 'idle,true',
      Object.keys(catalog.clipsNotInBank).length === 0,
    ],
    'SGdragonfly from init and dragonflybrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGdragonfly',
      graph.initialState === 'init',
      args(master, 'inst', 'SetBrain')[0] === 'brains/dragonflybrain.lua',
    ],
    'DRAGONFLY_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.DRAGONFLY_HEALTH,
      args(master, 'components.combat', 'SetRange').join() ===
        [values.DRAGONFLY_ATTACK_RANGE, values.DRAGONFLY_HIT_RANGE].join(),
      retargetPeriod === 3 && retarget.name === 'RetargetFn',
      triggers.join() === '0.8,0.5,0.2',
    ],
    'enraged and back': [
      builds('enraged').join() === 'dragonfly_fire_build,dragonfly_build',
      states('enraged') ===
        'idle,transform_fire,idle,pound_pre,pound,pound_post,idle,attack,idle,walk_start,walk,walk_stop,idle,transform_normal,idle',
      calls('enraged', 'components.combat', 'DoAttack').length === 4,
      calls('enraged', 'target.player.health', 'DoFireDamage').length === 1,
      states('revert') === 'idle,transform_normal,idle',
    ],
    'five lavae, whose deaths enrage it': [
      spawned('lavae').filter(name => name === 'lavae').length === 5,
      states('lavae') === `idle,${'lavae,idle,'.repeat(5)}transform_fire,idle`,
    ],
    'stun, sleep, thaw, shock and death': [
      states('stun') ===
        'idle,transform_fire,idle,knockdown,knockdown_idle,knockdown_hit,knockdown_idle,knockdown_pst,idle',
      states('sleep') === 'idle,transform_fire,idle,sleep,sleeping,sleeping,wake,idle',
      states('death') === 'idle,transform_fire,idle,death',
      calls('death', 'inst', 'DropDeathLoot').length === 1,
    ],
    'reset flies home, or leaves the world': [
      calls('reset', 'target.spawner.childspawner', 'GoHome').length === 1,
      calls('reset-homeless', 'inst', 'Remove').length === 1,
      calls('offscreen', 'target.spawner.childspawner', 'GoHome').length === 1,
    ],
  });
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  return {
    prefab: snapshot.prefab,
    archives: ['dragonfly_basic.zip', 'dragonfly_actions.zip'],
    bank,
    build,
    builds: {
      normal: build,
      fire: builds('enraged')[0],
      winterNormal: args(winter, 'AnimState', 'SetBuild')[0],
      winterFire: 'dragonfly_fire_yule_build',
    },
    facings: facings(client),
    scale: args(client, 'Transform', 'SetScale')[0],
    ...catalog,
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    clipSeconds: Object.fromEntries(Object.entries(seconds()).sort(([a], [b]) => a.localeCompare(b))),
    tags: tags(client),
    light: {
      radius: args(client, 'Light', 'SetRadius')[0],
      falloff: args(client, 'Light', 'SetFalloff')[0],
      intensity: args(client, 'Light', 'SetIntensity')[0],
      colour: args(client, 'Light', 'SetColour'),
    },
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
    hurtSound: args(master, 'components.combat', 'SetHurtSound')[0],
    retargetPeriod,
    healthTriggers: triggers,
    groundpounder: fields('components.groundpounder'),
    sleeperResistance: args(master, 'components.sleeper', 'SetResistance')[0],
    timeToStuck: args(master, 'components.stuckdetection', 'SetTimeToStuck')[0],
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
    },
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
          'ForceDespawn',
          'ToggleDespawnOffscreen',
          'PushMusic',
          'OnIsEngagedDirty',
          'TransformNormal',
          '_OnRevert',
          'TransformFire',
          'UpdatePlayerTargets',
          'TryGetNewTarget',
          'ResetLavae',
          'OnDeath',
          'SoftReset',
          'Reset',
          'DoDespawn',
          'TrySoftReset',
          'OnTargetDeathTask',
          'DoBreakOff',
          'OnInitEngaged',
          'OnSpawnStart',
          'OnSpawnStop',
          'OnHealthTrigger',
        ].map(name => [name, inst]),
      ),
      SetEngaged: data('boolean'),
      IsFightingPlayers: { parameters: [instance], returnType: 'boolean' },
      OnNewTarget: data('{ readonly target?: CombatInst; readonly oldtarget?: CombatInst }'),
      RetargetFn: { parameters: [instance], returnType: '[CombatInst | undefined, true]' },
      GetLavaePos: { parameters: [instance], returnType: 'Vector3' },
      OnLavaeDeath: data('{ readonly remaining_spawns: number }'),
      OnLavaeSpawn: data('{ readonly newent: LavaeInstance }'),
      // OnMoistureDelta is a global function in the source, which has no generated signature.
      KeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      OnSave: data('{ playercombat?: true }'),
      OnLoad: data('{ readonly playercombat?: true }'),
      OnTimerDone: data('{ readonly name: string }'),
      OnAttacked: data('{ readonly attacker?: CombatInst }'),
      ShouldSleep: { parameters: [instance], returnType: 'boolean' },
      ShouldWake: { parameters: [instance], returnType: 'boolean' },
    },
  });
}

export default { prefab: 'dragonfly', profile, config, signatures };
