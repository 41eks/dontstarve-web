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
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'PrefabInstance';
const tuning = [
  'FROG_HEALTH',
  'FROG_DAMAGE',
  'FROG_ATTACK_PERIOD',
  'FROG_TARGET_DIST',
  'HAUNT_PANIC_TIME_SMALL',
  'HAUNT_COOLDOWN_MEDIUM',
  'HAUNT_SMALL',
  'HAUNT_CHANCE_ALWAYS',
];

/** Components the recorder table lacks: the thief's StealItem (OnHitOther); embarker and drownable are only added. */
const componentMethods = { thief: ['StealItem'], embarker: [], drownable: [] };
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'frog',
  master: true,
  seed,
  tuning,
  componentMethods,
  stategraph: true,
  ...options,
});

/** knownlocations:GetLocation("home") is nil: a frog not spawned by a pond. */
const homeless = { knownlocations: { GetLocation: 'nil' } };

/** A character retargetfn can target: _combat, _health and an inventory. */
const player = { id: 'player', tags: ['_combat', '_health', 'character'], health: { dead: false }, inventory: true };

/**
 * A MasterSim replay of SGfrog and frogbrain at tick 90 on open ground by day, math.random() fixed at .5 unless given,
 * with no other entities unless given.
 */
const replay = (name, seed, { random = 0.5, declarations, state, setup, spawn = [], freezable, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    ...(setup ? { steps: setup } : {}),
    state: { isday: true, isnight: false, iswinter: false, ...state },
    queries: {
      freezable: freezable ?? { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      // On open ground: commonstates.lua onsleep finds no falling reason.
      drownable: { GetFallingReason: 'nil' },
    },
    spawnStubs: ['electrocute_fx', 'frogsplash', ...spawn],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      random,
      startTick: 90,
      requires: ['componentutil', 'physics'],
      sources: ['ocean_util.lua'],
      entities: [],
      ...options,
    },
  });

/**
 * prefabs/frog.lua: normalfn → commonfn("frog"). lunarfrog (lunarfn, lunar_common_postinit) is another prefab.
 */
const profile = {
  file: 'prefabs/frog.lua',
  scenes: standardScenes('frog', {
    chains: ['combat', 'freeze'],
    prefabFiles: ['prefabs/frog.lua', 'prefabs/froglegs.lua', 'prefabs/fx.lua'],
    animations: { frog: ['frog.zip'], frog_legs: ['frog_legs.zip'] },
    extraModules: [
      'components/lootdropper',
      'behaviours/wander',
      'behaviours/doaction',
      'behaviours/chaseandattack',
      'behaviours/standstill',
      'behaviours/panic',
      'behaviours/avoidelectricfence',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'ocean_util'],
  brainConstants: {
    'brains/frogbrain.lua': [
      'STOP_RUN_DIST',
      'SEE_PLAYER_DIST',
      'MAX_WANDER_DIST',
      'SEE_TARGET_DIST',
      'MAX_CHASE_DIST',
      'MAX_CHASE_TIME',
    ],
  },
  scenarios: [
    { name: 'client', prefab: 'frog', master: false, seed: 42 },
    master('master', 42, {
      state: { isnight: false },
      spawnStubs: ['frogsplash'],
      queries: homeless,
      steps: [
        // OnAttacked: SetTarget and ShareTarget(attacker, 30, frog test, 5).
        { event: ['attacked', { attacker: 'tagged:player' }] },
        // OnGoingHome: a frogsplash at the frog.
        { event: ['goinghome', {}] },
        // OnHitOther of the normal frog (not islunar, no redirect): thief:StealItem(other).
        { field: ['combat', 'onhitotherfn', 'self', 'tagged:player', 10] },
        // ShouldSleep homeless by day: TheWorld.state.isnight is false.
        { run: ['sleeper', 'SetSleepTest', 'self'] },
        // MakeHauntablePanic: the haunt wakes the sleeper and panics for HAUNT_PANIC_TIME_SMALL.
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] },
      ],
    }),
    master('master-night', 43, {
      state: { isnight: true },
      queries: homeless,
      steps: [{ run: ['sleeper', 'SetSleepTest', 'self'] }],
    }),
    // A frog that remembers a home (a pond) never sleeps, by night either.
    master('master-night-home', 44, {
      state: { isnight: true },
      queries: { knownlocations: { GetLocation: { x: 2, y: 0, z: 0 } } },
      steps: [{ run: ['sleeper', 'SetSleepTest', 'self'] }],
    }),
    // Animation completion follows the frog bank's frame counts (jump_pre 4, jump 17, jump_pst 6, atk_pre 17, atk 28,
    // hit 11, death 27, sleep_pre 16, sleep_loop 30, sleep_pst 15, shock_pst 9). An animover pushed at tick T reaches
    // the graph at T + 1, as SGManager queues events.
    //
    // No target and no home: idle's 1 * math.random() + .5 timeout grunts (volume 1.1: no other frog within 10) and
    // idles again; Wander walks (GoToPoint), locomote hops (jump_pre, jump, jump_pst) with WalkForward at frame 5 and
    // the walk sound and Physics:Stop at frame 20, and the animqueueover idles.
    replay('replay-wander', 60, {
      declarations: true,
      steps: [{ advance: 105 }, { animationDone: 'animqueueover' }, { advance: 3 }],
    }),
    // A character half a unit away: the retarget task (3 * math.random() = 1.5 s) finds it with retargetfn inside
    // FROG_TARGET_DIST; ChaseAndAttack's TryAttack (combat.lua's default attack range 3) pushes doattack; attack plays
    // atk_pre then atk, spits and croaks at frame 20, DoAttack at 25, and the animqueueover idles.
    replay('replay-attack', 61, {
      entities: [{ ...player, position: [0.5, 0, 0] }],
      steps: [{ advance: 95 }, { animationDone: 'animqueueover' }, { advance: 3 }],
    }),
    // A character 3.5 units away, inside FROG_TARGET_DIST but outside the attack range: ChaseAndAttack runs to it
    // (GoToPoint with run), and locomote enters aggressivehop, whose frame 5 runs forward.
    replay('replay-chase', 62, {
      entities: [{ ...player, position: [3.5, 0, 0] }],
      steps: [{ advance: 77 }, { animationDone: 'animqueueover' }, { advance: 3 }],
    }),
    // In winter (ShouldGoHome) with a pond home: DoAction pushes GOHOME, the action handler enters action (idle
    // looping), which performs it, and the pond's childspawner takes the frog in; the animover idles.
    replay('replay-gohome', 63, {
      state: { iswinter: true },
      actions: ['GOHOME'],
      home: 'pond',
      entities: [{ id: 'pond', position: [2, 0, 0], tags: ['pond'], childspawner: { inside: 3 } }],
      steps: [{ advance: 2 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // attacked: OnAttacked targets the attacker and shares the target with frogs within 30; the graph enters hit
    // (grunt), whose animover idles.
    replay('replay-attacked', 64, {
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 11 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // death: the die sound and clip, the colliders go and the loot drops; with is_corpsing nil the animover keeps
    // death.
    replay('replay-death', 65, {
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 27 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // gotosleep: sleep_pre, whose animover enters sleeping (sleep_loop); onwakeup wakes (sleep_pst, the wake sound at
    // frame 0), and its animover idles.
    replay('replay-sleep', 66, {
      steps: [
        { event: 'gotosleep' },
        { advance: 16 },
        { animationDone: 'animover' },
        { advance: 30 },
        { animationDone: 'animover' },
        { advance: 5 },
        { event: 'onwakeup' },
        { advance: 15 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // freezable: freeze (frozen looping), onthaw (frozen_loop_pst), unfreeze into hit, whose animover idles.
    replay('replay-freeze', 67, {
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 11 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // electrocute: shock_loop; the timeout plays shock_pst, whose animover idles.
    replay('replay-electrocute', 68, {
      steps: [{ event: 'electrocute', data: {} }, { advance: 34 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // trapped (a trap's catch): atk_pre and a one second timeout back to idle.
    replay('replay-trapped', 69, {
      steps: [{ advance: 1 }, { event: 'trapped' }, { advance: 31 }],
    }),
    // fall (frog rain enters it): fall_idle loops; actor positions stay on the ground, so onupdate lands at once with
    // the splat and idles from jump_pst.
    replay('replay-fall', 70, {
      steps: [{ goToState: 'fall' }, { advance: 2 }],
    }),
    // Night without a home: ShouldGoHome holds but GoHomeAction has no home, ShouldWanderSleepTest fails, and
    // StandStill holds the idle frog (the sleeper's own test is the component's and does not run here).
    replay('replay-night', 73, {
      state: { isday: false, isnight: true },
      steps: [{ advance: 40 }],
    }),
    // The chase of replay-chase, held: actor positions stay fixed, so ChaseAndAttack gives up MAX_CHASE_TIME (8)
    // seconds after it started running and drops the target; the retarget task then finds it again.
    replay('replay-giveup', 74, {
      entities: [{ ...player, position: [3.5, 0, 0] }],
      steps: [{ advance: 77 }, { animationDone: 'animqueueover' }, { advance: 300 }],
    }),
    // An electric attack: attacked goes to electrocute (TryElectrocuteOnAttacked) instead of hit.
    replay('replay-electric-attack', 72, {
      entities: [{ ...player, position: [3, 0, 0], electricattacks: true }],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 1, stimuli: 'electric' }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
    // A ghost haunt sets hauntable.panic: PanicTrigger runs Panic, which hops in a random direction.
    replay('replay-haunt-panic', 71, {
      setup: [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }],
      steps: [{ advance: 30 }],
    }),
  ],
  typeImports: [[instance, '../prefabInstance']],
};

/** The recordings by scenario name. */
const byName = snapshot =>
  Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));

/** A replay's operations of `kind` on `target` (the graph's transitions, timeouts and timelines; actions). */
const replayOps = (recording, target, kind, name) =>
  recording.replay.operations.filter(
    op => op.entity === 1 && op.target === target && op.kind === kind && (name === undefined || op.name === name),
  );

/** The states a replay entered after init, in order. */
const entered = recording =>
  replayOps(recording, 'sg', 'transition')
    .map(op => op.name)
    .filter(name => name !== 'init');

/** A replay's clip plays in order, as `Play clip` / `Push clip loop`. */
const plays = recording =>
  recording.replay.operations
    .filter(op => op.entity === 1 && op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name))
    .map(op => `${op.name.slice(0, 4)} ${op.args[0]}${op.args[1] === true ? ' loop' : ''}`);

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning: values } = master;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const initialPlay = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const state = name => graph.states.find(candidate => candidate.name === name);
  const frames = name => state(name).timeline.map(event => event.frame);
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const sleepTest = name => ops(recordings[name], 'components.sleeper', 'SetSleepTest', { kind: 'return' })[0]?.args[0];
  const replay = name => recordings[`replay-${name}`];
  const timeout = (name, stateName) => replayOps(replay(name), 'sg', 'setTimeout', stateName)[0]?.args[0];
  const commits = name => replayOps(replay(name), 'inst', 'actionCommit').map(op => `${op.name} ${op.args[0]}`);
  const combatCalls = (name, method) => replayOps(replay(name), 'components.combat', 'call', method);
  const shared = ops(master, 'components.combat', 'ShareTarget')[0]?.args;
  const sounds = written(master, 'inst', 'sounds');
  const clips = bankClips(animation, bank);
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) });
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'frog bank and build in frog.zip, idle once, four-faced': [
      archiveName(animation) === 'frog.zip',
      animAssets(client).length === 1,
      bank === 'frog' && build === 'frog',
      JSON.stringify(initialPlay) === '["idle"]',
      facings(client) === 4,
    ],
    'SGfrog from init and frogbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGfrog',
      graph.initialState === 'init',
      args(master, 'inst', 'SetBrain')[0] === 'brains/frogbrain.lua',
    ],
    // idle2 is lunarfrog's (inst.islunar); the dynamic clips are fall's jump_pst, the sink / void-fall tables and the
    // corpse start clip.
    'only idle2 is missing from the bank': [JSON.stringify(Object.keys(catalog.clipsNotInBank)) === '["idle2"]'],
    'FROG_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.FROG_HEALTH,
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.FROG_DAMAGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.FROG_ATTACK_PERIOD,
      retargetPeriod === 3 && retarget.name === 'retargetfn',
    ],
    'ShouldSleep: homeless frogs sleep at night only': [
      sleepTest('master') === false,
      sleepTest('master-night') === true,
      sleepTest('master-night-home') === false,
    ],
    'OnAttacked shares with frogs within 30, at most 5': [shared?.[1] === 30 && shared?.[3] === 5],
    'OnGoingHome splashes': [firstArgs(ops(master, 'global', 'SpawnPrefab', { entity: 0 })).join() === 'frogsplash'],
    'OnHitOther steals one item': [ops(master, 'components.thief', 'StealItem').length === 1],
    'haunt panics': [
      written(master, 'components.hauntable', 'panic') === true,
      written(master, 'components.hauntable', 'cooldown') === values.HAUNT_COOLDOWN_MEDIUM,
      ops(master, 'components.sleeper', 'WakeUp').length === 1,
    ],
    // At math.random() .5: idle 1 * random + .5; trapped 1; electrocute's own .8.
    'SG timeouts': [timeout('wander', 'idle') === 1, timeout('trapped', 'trapped') === 1],
    'wander hops': [
      entered(replay('wander')).join() === 'idle,idle,idle,hop,idle,hop',
      plays(replay('wander')).slice(0, 6).join() ===
        'Push idle loop,Push idle loop,Push idle loop,Play jump_pre,Push jump,Push jump_pst',
    ],
    'attack at frame 25': [
      entered(replay('attack')).join() === 'idle,idle,attack,idle,attack',
      combatCalls('attack', 'DoAttack').length === 1,
    ],
    'chase runs': [entered(replay('chase')).join() === 'idle,idle,aggressivehop,idle,aggressivehop'],
    'go home into the pond': [
      commits('gohome').join() === 'ACTIONS.GOHOME pond',
      entered(replay('gohome')).slice(0, 3).join() === 'idle,action,idle',
    ],
    'electric attack electrocutes': [
      entered(replay('electric-attack')).includes('electrocute'),
      !entered(replay('electric-attack')).includes('hit'),
    ],
    'attacked hits': [entered(replay('attacked')).join() === 'idle,hit,idle'],
    'death keeps death': [entered(replay('death')).join() === 'idle,death'],
    'sleep and wake': [entered(replay('sleep')).join() === 'idle,sleep,sleeping,sleeping,wake,idle'],
    'freeze, thaw, hit': [entered(replay('freeze')).join() === 'idle,frozen,thaw,hit,idle'],
    electrocute: [entered(replay('electrocute')).join() === 'idle,electrocute,electrocute_pst,idle'],
    trapped: [entered(replay('trapped')).join() === 'idle,trapped,idle'],
    'fall lands from jump_pst': [
      entered(replay('fall')).join() === 'idle,fall,idle',
      plays(replay('fall')).includes('Play jump_pst'),
    ],
    'give up after MAX_CHASE_TIME and retarget': [
      combatCalls('giveup', 'DropTarget').length === 1,
      combatCalls('giveup', 'SetTarget').length === 2,
    ],
    'night without a home stands still': [
      replay('night').replay.operations.some(
        op => op.kind === 'visit' && op.name === 'StandStill' && op.args[0].after === 'RUNNING',
      ),
      entered(replay('night')).every(name => name === 'idle'),
    ],
    'haunt panic runs': [entered(replay('haunt-panic')).includes('aggressivehop')],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported frog configuration: ${failed.join('; ')}`);
  }
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  const [, shatterOffset, shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip: initialPlay[0],
    facings: facings(client),
    ...catalog,
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: { width: shadowWidth, height: shadowHeight },
    locomotor: {
      walkspeed: written(master, 'components.locomotor', 'walkspeed'),
      runspeed: written(master, 'components.locomotor', 'runspeed'),
      allowPlatformHopping: args(master, 'components.locomotor', 'SetAllowPlatformHopping')[0],
    },
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.FROG_HEALTH,
    combat: {
      damage: values.FROG_DAMAGE,
      attackPeriod: values.FROG_ATTACK_PERIOD,
      // combat.lua:29's default; frog.lua never calls SetRange.
      attackRange: 3,
      retarget: {
        period: retargetPeriod,
        dist: values.FROG_TARGET_DIST,
        mustTags: ['_combat', '_health'],
        cantTags: ['merm'],
      },
      shareTarget: { range: shared[1], max: shared[3], tag: 'frog' },
    },
    loot: args(master, 'components.lootdropper', 'SetLoot')[0],
    sounds,
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      shatterSymbol,
      shatterOffset,
    },
    hauntable: {
      cooldown: written(master, 'components.hauntable', 'cooldown'),
      panicTime: values.HAUNT_PANIC_TIME_SMALL,
      hauntValue: values.HAUNT_SMALL,
      chance: values.HAUNT_CHANCE_ALWAYS,
    },
    goingHomeFx: 'frogsplash',
    brainConstants: snapshot.declarations.brainConstants['brains/frogbrain.lua'],
    // SGfrog timeouts: idle 1 * math.random() + .5; trapped 1.
    timeouts: { idle: { base: 0.5, random: 1 }, trapped: 1 },
    // idle's grunt volume: max(0.5, 1 - (frogs within 10 - 1) * 0.1).
    grunt: { radius: 10, minVolume: 0.5, step: 0.1 },
    timelineFrames: {
      hop: frames('hop'),
      aggressivehop: frames('aggressivehop'),
      attack: frames('attack'),
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      // combat.lua DoAttack: onhitotherfn(attacker, target, damage, stimuli, weapon, damageresolved, spdamage, redirect).
      {
        target: 'components.combat',
        name: 'onhitotherfn',
        kind: 'write',
        parameters: [
          instance,
          instance,
          'number',
          'string | undefined',
          `${instance} | undefined`,
          'number',
          'unknown',
          `${instance} | undefined`,
        ],
        returnType: 'void',
      },
      {
        target: 'components.sleeper',
        name: 'SetSleepTest',
        kind: 'call',
        parameters: [instance],
        returnType: 'boolean',
      },
    ],
    localContracts: {
      // combat.lua TryRetarget: targetfn(inst) returns the new target or nil.
      retargetfn: { parameters: [instance], returnType: `${instance} | undefined` },
      // inst:ListenForEvent("attacked"): combat.lua GetAttacked's data.
      OnAttacked: { parameters: [instance, `{ attacker: ${instance} }`], returnType: 'void' },
      OnGoingHome: { parameters: [instance], returnType: 'void' },
      commonfn: {
        parameters: ['string', `((inst: ${instance}) => void) | undefined`],
        returnType: instance,
      },
      normalfn: { parameters: [], returnType: instance },
      lunar_common_postinit: { parameters: [instance], returnType: 'void' },
      lunarfn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'frog', profile, config, signatures };
