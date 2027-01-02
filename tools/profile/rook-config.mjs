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
import { byName, entered, plays, replayOps, returned, sounds } from './spider-profile.mjs';
import { clockworkScenes } from './nightmare-clockwork-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'RookInstance';
/** Any other entity: what the rook charges into, its ground fx, the ruins respawner. */
const entity = 'PrefabInstance';
/** rook.lua assets: the rook bank in rook.zip and, for the stun states, rook_attacks.zip. */
const archives = ['rook', 'rook_attacks'];
const clips = () => new Map(archives.flatMap(archive => [...bankClips(`anim/${archive}.zip`, 'rook')]));

const tuning = [
  'ROOK_WALK_SPEED',
  'ROOK_RUN_SPEED',
  'ROOK_HEALTH',
  'ROOK_DAMAGE',
  'ROOK_DAMAGE_PLAYER_PERCENT',
  'ROOK_ATTACK_PERIOD',
  'ROOK_TARGET_DIST',
  'CLOCKWORK_HEALTH_REGEN',
  'CLOCKWORK_HEALTH_REGEN_PERIOD',
  'CLOCKWORK_HEALTH_REGEN_DELAY',
];
const componentMethods = {
  health: ['AddRegenSource', 'RemoveRegenSource', 'IsHurt'],
  locomotor: ['GetRunSpeed'],
  sleeper: ['GoToSleep'],
};
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'rook',
  master: true,
  seed,
  tuning,
  componentMethods,
  stategraph: true,
  sourceComponents: ['followermemory'],
  ...options,
});
const player = { id: 'player', tags: ['_combat', '_health', 'character', 'player'], health: { dead: false } };
const replay = (name, seed, { declarations, freezable, players = [], hurt = false, setup, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    players,
    ...(setup ? { steps: setup } : {}),
    queries: {
      freezable: freezable ?? { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      drownable: { GetFallingReason: 'nil' },
      locomotor: { GetRunSpeed: 16 },
      health: { IsHurt: hurt },
    },
    spawnStubs: ['electrocute_fx', 'collapse_small'],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      hitRange: 2,
      random: 0.5,
      startTick: 90,
      requires: [
        'componentutil',
        'physics',
        'mathutil',
        'components/combat_replica',
        'util/sourcemodifierlist',
        'components/clockworktracker',
      ],
      sources: ['prefabs/clockwork_common.lua'],
      entities: [],
      ...options,
    },
  });

const profile = {
  file: 'prefabs/rook.lua',
  scenes: clockworkScenes('rook', 'prefabs/rook.lua', {
    chains: ['combat', 'freeze', 'sinking'],
    animations: { rook: ['rook.zip', 'rook_attacks.zip'] },
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'behaviours/follow'],
  brainConstants: {
    'brains/rookbrain.lua': [
      'START_FACE_DIST',
      'KEEP_FACE_DIST',
      'MAX_CHASE_TIME',
      'MAX_CHARGE_DIST',
      'CHASE_GIVEUP_DIST',
      'RUN_AWAY_DIST',
      'STOP_RUN_AWAY_DIST',
    ],
  },
  replayAnimationSeconds: () => clipSeconds(clips(), 'rook'),
  scenarios: [
    // The client half: InitGroundFx_Client registers the net event, which spawns the ground chunks.
    {
      name: 'client',
      prefab: 'rook',
      master: false,
      seed: 42,
      steps: [{ taskAt: 0 }, { event: ['rook.groundfx', {}] }],
    },
    master('master', 42, { steps: [{ call: ['SpawnGroundFx'] }] }),
    // Other seeds: MakeLargePropagator draws its flash point, range and heat.
    master('master-2', 43),
    master('master-3', 44),
    // Animation completion follows the bank frame counts (taunt 40, atk_collide 18, atk_skid 18, hit 11, stun_pre 15,
    // stun_loop 28, stun_hit 11, sleep_pre 16, sleep_pst 21, shock_to_stun 8, walk_pre 4, walk_pst 9). An animover
    // pushed at tick T reaches the graph at T + 1, as SGManager queues events. Entities keep the position the steps give
    // them: the engine does not move the rook, so the steps move the target instead.
    // No target, no home, no player: idle loops, with its sound at frame 21.
    replay('replay-idle', 60, {
      declarations: true,
      steps: [{ advance: 68 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // A character 8 units away: Retarget (period 3, first at 1.5 s) finds it, ChaseAndRam cries (taunt), then
    // RunInDirection paws the ground (run_start, 1 s) and charges (run, 7 frames a loop). At 1.5 units DoRamAOE hits it and
    // the queued doattack enters runningattack, whose animover idles and the charge starts again.
    replay('replay-ram', 61, {
      entities: [{ ...player, position: [8, 0, 0] }],
      steps: [
        { advance: 89 },
        { animationDone: 'animover' },
        { advance: 31 },
        { advance: 10 },
        { moveTarget: ['player', 1.5, 0, 0] },
        { advance: 4 },
        { moveTarget: ['player', -1, 0, 0] },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 20 },
      ],
    }),
    // The target passes behind the charge by more than CHASE_GIVEUP_DIST: ChaseAndRam stops and run_stop skids, halving
    // the motor velocity at frames 2, 4, 6 and 8, and idles from frame 12.
    replay('replay-ram-stop', 62, {
      entities: [{ ...player, position: [8, 0, 0] }],
      steps: [
        { advance: 89 },
        { animationDone: 'animover' },
        { advance: 41 },
        { moveTarget: ['player', -11, 0, 0] },
        { advance: 30 },
        { animationDone: 'animover' },
        { advance: 5 },
      ],
    }),
    // doattack from idle with the target in front: a one-loop charge, then runningattack hits at entry.
    replay('replay-doattack', 63, {
      stategraphOnly: true,
      entities: [{ ...player, position: [1.5, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: {} },
        { advance: 8 },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // The target leaves the hit range before the charge ends: runningattack hits nothing and skids (run_stop).
    replay('replay-doattack-miss', 64, {
      stategraphOnly: true,
      entities: [{ ...player, position: [1.5, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: {} },
        { moveTarget: ['player', 9, 0, 0] },
        { advance: 8 },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // attacked: OnAttacked targets the attacker and shares the target (40, at most 5); hit, whose animover idles.
    replay('replay-attacked', 65, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 11 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // doattack during hit waits in statemem and charges at frame 7.
    replay('replay-attacked-doattack', 66, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 3 },
        { event: 'doattack', data: {} },
        { advance: 6 },
      ],
    }),
    // electrocute: shock_loop, then shock_to_stun, stun_loop and stun_pst, befriendable while stunned.
    replay('replay-electrocute', 67, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        { event: 'electrocute', data: {} },
        { advance: 34 },
        { advance: 8 },
        { animationDone: 'animover' },
        { advance: 28 },
        { animationDone: 'animover' },
        { advance: 38 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // attacked while stunned: stun_hit goes back to stun_loop until the stun time runs out, then stun_pst from frame 35.
    replay('replay-stun-hits', 68, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0], electricattacks: true }],
      steps: [
        { goToState: 'stun_pre' },
        { advance: 15 },
        { animationDone: 'animover' },
        { advance: 2 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 11 },
        { animationDone: 'animover' },
        { advance: 26 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 10 },
      ],
    }),
    // electrocute while stunned: the stun shock clips, then stun_loop again.
    replay('replay-stun-electrocute', 69, {
      stategraphOnly: true,
      steps: [
        { goToState: 'stun_pre' },
        { advance: 15 },
        { animationDone: 'animover' },
        { advance: 2 },
        { event: 'electrocute', data: {} },
        { advance: 34 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // death: the clip, the colliders go and the loot drops.
    replay('replay-death', 70, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // gotosleep, sleeping and onwakeup.
    replay('replay-sleep', 71, {
      stategraphOnly: true,
      steps: [
        { event: 'gotosleep' },
        { advance: 16 },
        { animationDone: 'animover' },
        { advance: 20 },
        { event: 'onwakeup' },
        { advance: 21 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // freeze, onthaw, unfreeze into hit.
    replay('replay-freeze', 72, {
      stategraphOnly: true,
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
    // Home 5 units away: ShouldGoHome walks there with the WALKTO buffered action (no fn).
    replay('replay-gohome', 73, {
      locations: { home: [5, 0, 0] },
      walkTo: true,
      steps: [{ advance: 3 }],
    }),
    // A leader 15 units away: Follow walks; at 6 units it stops and FaceEntity faces the leader.
    replay('replay-follow', 74, {
      leader: 'leader',
      entities: [{ id: 'leader', position: [15, 0, 0], tags: ['player'] }],
      steps: [
        { advance: 5 },
        { animationDone: 'animover' },
        { advance: 21 },
        { moveTarget: ['leader', 6, 0, 0] },
        { advance: 10 },
        { animationDone: 'animqueueover' },
        { advance: 10 },
      ],
    }),
    // A player 10 units away without combat: the brain faces it.
    replay('replay-face', 75, { players: [{ position: [10, 0, 0] }], steps: [{ advance: 10 }] }),
    // A player using an item on the rook (USEITEMON): WaitForTrader faces it.
    replay('replay-trade', 81, { players: [{ position: [5, 0, 0], trading: true }], steps: [{ advance: 10 }] }),
    // The attack goes on cooldown (runningattack StartAttack): the Dodge node runs away from the target.
    replay('replay-dodge', 82, {
      entities: [{ ...player, position: [1.5, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: {} },
        { advance: 27 },
        { animationDone: 'animover' },
        { advance: 12 },
      ],
    }),
    // attacked while charging: hit counts a run cancel (lasttags running).
    replay('replay-run-hit', 83, {
      stategraphOnly: true,
      entities: [{ ...player, position: [8, 0, 0] }],
      steps: [
        { advance: 1 },
        { locomotor: ['RunInDirection', 0] },
        { advance: 42 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 12 },
      ],
    }),
    // A ghost haunt sets hauntable.panic: PanicTrigger runs Panic.
    replay('replay-haunt-panic', 84, {
      setup: [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }],
      steps: [{ advance: 10 }],
    }),
    // oncollide: only running_collides, only non-NET workables, only at speed^2 >= 42, once in 3 s; the shake at once and
    // onothercollide two frames later (collapse_small, Destroy).
    replay('replay-collide', 76, {
      stategraphOnly: true,
      entities: [
        { id: 'wall', position: [2, 0, 0], tags: [], workable: 'HAMMER' },
        { id: 'net', position: [2, 0, 0], tags: [], workable: 'NET' },
      ],
      steps: [
        { advance: 1 },
        // idle: no running_collides tag.
        { collide: 'wall', velocity: [10.6, 0, 0] },
        { locomotor: ['RunInDirection', 0] },
        { advance: 42 },
        { collide: 'net', velocity: [10.6, 0, 0] },
        { collide: 'wall', velocity: [6, 0, 0] },
        { collide: 'wall', velocity: [10.6, 0, 0] },
        { collide: 'wall', velocity: [10.6, 0, 0] },
        { advance: 4 },
      ],
    }),
    // Another wild chess piece hits it: OnAttacked ignores it. A player hits it: target and share.
    replay('replay-attacked-share', 77, {
      stategraphOnly: true,
      entities: [
        { ...player, position: [3, 0, 0] },
        { id: 'knight', position: [4, 0, 0], tags: ['_combat', 'chess', 'monster'] },
      ],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'knight', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 12 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
    // Out of combat and hurt: regen after CLOCKWORK_HEALTH_REGEN_DELAY; a new target stops it.
    replay('replay-regen', 78, {
      stategraphOnly: true,
      hurt: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { target: 'player' },
        { componentCall: ['combat', 'DropTarget'] },
        { advance: 181 },
        { target: 'player' },
        { advance: 1 },
      ],
    }),
    // The first entitysleep remembers home. ShouldSleep: at home, no threat within 20, no target.
    replay('replay-sleeptest', 79, {
      stategraphOnly: true,
      locations: { home: [0, 0, 0] },
      entities: [{ ...player, position: [25, 0, 0] }],
      steps: [
        { event: 'entitysleep' },
        { run: ['sleeper', 'SetSleepTest', 'self'], capture: true },
        { moveTarget: ['player', 15, 0, 0] },
        { run: ['sleeper', 'SetWakeTest', 'self'], capture: true },
        { target: 'player' },
        { run: ['sleeper', 'SetSleepTest', 'self'], capture: true },
      ],
    }),
    // TryBefriendChess while stunned (followermemory reunite): the player leads it and it drops its target.
    replay('replay-befriend', 80, {
      stategraphOnly: true,
      entities: [{ ...player, userid: 'KU_player', prefab: 'wilson', position: [3, 0, 0], leader: { followers: [] } }],
      steps: [
        { goToState: 'stun_loop' },
        { target: 'player' },
        { callback: 'followermemory.onreuniteleaderfn', args: ['player'] },
        { advance: 1 },
      ],
    }),
  ],
  typeImports: [
    [instance, '../rook'],
    [entity, '../prefabInstance'],
    ['CombatInst', '../../../componets/src/combat'],
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning: values } = master;
  const replay = name => recordings[`replay-${name}`];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const bankClipTable = clips();
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: bankClipTable, facings: facings(client) });
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const calls = (name, target, method) => replayOps(replay(name), target, 'call', method).map(op => op.args);
  const visits = (name, node) =>
    replay(name)
      .replay.operations.filter(op => op.kind === 'visit' && op.name === node)
      .map(op => op.args[0]);
  const spawned = name =>
    replay(name)
      .replay.operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab')
      .map(op => op.args[0]);
  const share = calls('attacked', 'components.combat', 'ShareTarget')[0];
  const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === 'rook').args[1];
  const groundFx = recording => {
    const [{ entity }] = recording.operations.filter(
      op => op.target === 'AnimState' && op.args[0] === 'ground_breaking',
    );
    return Object.fromEntries(
      ['SetBank', 'SetBuild', 'PlayAnimation', 'SetFinalOffset'].map(name => [
        name,
        args(recording, 'AnimState', name, { entity })[0],
      ]),
    );
  };
  const fx = groundFx(master);
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'rook bank and rook_build, four-faced, no clip before the stategraph': [
      bank === 'rook' && build === 'rook_build',
      facings(client) === 4,
      ops(client, 'AnimState', 'PlayAnimation').length === 0,
      JSON.stringify(animAssets(client).map(archiveName).slice(0, 2)) ===
        JSON.stringify(['rook.zip', 'rook_build.zip']),
    ],
    'SGrook from idle and rookbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGrook',
      graph.initialState === 'idle',
      args(master, 'inst', 'SetBrain')[0] === 'brains/rookbrain.lua',
    ],
    'ROOK_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.ROOK_HEALTH,
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.ROOK_DAMAGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.ROOK_ATTACK_PERIOD,
      written(master, 'components.combat', 'playerdamagepercent') === values.ROOK_DAMAGE_PLAYER_PERCENT,
      retargetPeriod === 3 && retarget.name === 'Retarget',
      written(master, 'components.locomotor', 'walkspeed') === values.ROOK_WALK_SPEED,
      written(master, 'components.locomotor', 'runspeed') === values.ROOK_RUN_SPEED,
    ],
    'two gears': [
      JSON.stringify(loot) ===
        JSON.stringify([
          ['gears', 1],
          ['gears', 1],
        ]),
    ],
    'ground chunks are the same on both sides': [JSON.stringify(fx) === JSON.stringify(groundFx(client))],
    'idle loops': [plays(replay('idle'))[0] === 'Play idle loop'],
    'ram: taunt, paw, charge, hit, again': [
      entered(replay('ram')).join() === 'idle,taunt,idle,run_start,run,run,runningattack,idle,run_start',
      calls('ram', 'components.combat', 'DoAttack').length === 1,
    ],
    'a passed target skids': [
      entered(replay('ram-stop')).slice(3, 8).join() === 'run_start,run,run,run_stop,run_start',
    ],
    'doattack charges one loop': [
      entered(replay('doattack')).join() === 'idle,run,runningattack,idle',
      entered(replay('doattack-miss')).join() === 'idle,run,runningattack,run_stop,idle',
    ],
    'the skid halves the motor velocity': [
      calls('doattack-miss', 'Physics', 'SetMotorVelOverride')
        .map(([x]) => x)
        .join() === '12.8,6.4,3.2,1.6',
    ],
    'attacked hits, targets and shares': [
      entered(replay('attacked')).join() === 'idle,hit,idle',
      share?.[1] === 40 && share?.[2] === 5,
      entered(replay('attacked-doattack')).join() === 'idle,hit,run',
      calls('attacked-share', 'components.combat', 'ShareTarget').length === 1,
    ],
    'electrocute stuns': [
      entered(replay('electrocute')).slice(0, 5).join() === 'idle,electrocute,electrocute_pst,shock_to_stun,stun_loop',
      entered(replay('stun-electrocute')).join() === 'idle,stun_pre,stun_loop,electrocute,electrocute_pst,stun_loop',
      entered(replay('stun-hits')).at(-1) === 'stun_pst',
    ],
    'death, sleep, freeze': [
      entered(replay('death')).join() === 'idle,death',
      entered(replay('sleep')).join() === 'idle,sleep,sleeping,wake,idle',
      entered(replay('freeze')).join() === 'idle,frozen,thaw,hit,idle',
    ],
    'go home, follow, face, trade': [
      entered(replay('gohome')).join() === 'idle,walk_start',
      entered(replay('follow')).join() === 'idle,walk_start,walk,walk,walk_stop,idle',
      visits('face', 'FaceEntity').some(visit => visit.after === 'RUNNING'),
      visits('trade', 'FaceEntity')[0]?.after === 'RUNNING',
    ],
    'one collision destroys one workable': [
      replay('collide').replay.operations.filter(op => op.name === 'Destroy').length === 1,
      spawned('collide').join() === 'collapse_small',
    ],
    'sleep at home without threats': [
      JSON.stringify(
        replay('sleeptest')
          .replay.operations.filter(op => op.kind === 'return')
          .map(op => op.args[0]),
      ) === JSON.stringify([true, true, false]),
    ],
    'dodge, a run cancel and panic run': [
      entered(replay('dodge')).join() === 'idle,run,runningattack,idle,run_start',
      entered(replay('run-hit')).join() === 'idle,run_start,run,run,hit,run_start',
      entered(replay('haunt-panic')).join() === 'idle,run_start',
    ],
    'befriending sets the leader and drops the target': [
      calls('befriend', 'components.follower', 'SetLeader').length === 1,
      calls('befriend', 'components.combat', 'DropTarget').length === 1,
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported rook configuration: ${failed.join('; ')}`);
  }
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  const [, shatterOffset, shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const [, burnOffset, burnSymbol, , burnScale] = args(master, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    animationArchives: archives.map(archive => `${archive}.zip`),
    buildArchive: `${build}.zip`,
    bank,
    build,
    facings: facings(client),
    scale: args(client, 'Transform', 'SetScale')[0],
    ...catalog,
    clipSeconds: clipSeconds(new Map([...bankClipTable].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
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
      walkspeed: values.ROOK_WALK_SPEED,
      runspeed: values.ROOK_RUN_SPEED,
      allowPlatformHopping: args(master, 'components.locomotor', 'SetAllowPlatformHopping')[0],
    },
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.ROOK_HEALTH,
    combat: {
      damage: values.ROOK_DAMAGE,
      playerDamagePercent: values.ROOK_DAMAGE_PLAYER_PERCENT,
      attackPeriod: values.ROOK_ATTACK_PERIOD,
      hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
      range: args(master, 'components.combat', 'SetRange')[0],
      retarget: { period: retargetPeriod, dist: values.ROOK_TARGET_DIST },
      shareTarget: { range: share[1], max: share[2] },
    },
    regen: {
      amount: values.CLOCKWORK_HEALTH_REGEN,
      period: values.CLOCKWORK_HEALTH_REGEN_PERIOD,
      delay: values.CLOCKWORK_HEALTH_REGEN_DELAY,
    },
    lootTable: loot,
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      canlight: written(master, 'components.burnable', 'canlight'),
      fxSymbol: burnSymbol,
      fxOffset: burnOffset,
      fxScale: burnScale,
      propagatorDamageRange: written(master, 'components.propagator', 'damagerange'),
    },
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: args(master, 'components.freezable', 'SetResistance')[0],
      shatterSymbol,
      shatterOffset,
    },
    sleeper: { resistance: args(master, 'components.sleeper', 'SetResistance')[0] },
    hauntable: { cooldown: written(master, 'components.hauntable', 'cooldown') },
    groundFx: {
      bank: fx.SetBank,
      build: fx.SetBuild,
      archive: `${fx.SetBuild}.zip`,
      clip: fx.PlayAnimation,
      finalOffset: fx.SetFinalOffset,
      sound: 'dontstarve/common/stone_drop',
    },
    combatFxSize: written(master, 'inst', 'override_combat_fx_size'),
    soundPath: written(master, 'inst', 'soundpath'),
    effortSound: written(master, 'inst', 'effortsound'),
    brainConstants: snapshot.declarations.brainConstants['brains/rookbrain.lua'],
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  const other = { parameters: [instance, entity], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      Retarget: { parameters: [instance], returnType: 'CombatInst | undefined' },
      // combat.lua keeptargetfn(inst, target): the combat target.
      KeepTarget: { parameters: [instance, 'CombatInst | undefined'], returnType: 'boolean' },
      onothercollide: other,
      DoCollideShake: inst,
      // Physics:SetCollisionCallback(fn): other is nil for the world.
      oncollide: { parameters: [instance, `${entity} | undefined`], returnType: 'void' },
      CreateGroundFx: { parameters: [], returnType: entity },
      OnGroundFx_Client: inst,
      SpawnGroundFx: inst,
      InitGroundFx_Client: inst,
      normal_common_postinit: inst,
      normal_master_postinit: inst,
      nightmare_common_postinit: inst,
      nightmare_master_postinit: inst,
      onruinsrespawn: other,
    },
  });
}

export default { prefab: 'rook', profile, config, signatures, clips };
