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
import { byName, entered, plays, replayOps } from './spider-profile.mjs';
import { clockworkScenes } from './nightmare-clockwork-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'KnightInstance';
/** Any other entity: the ruins respawner. */
const entity = 'PrefabInstance';
const clips = () => bankClips('anim/knight.zip', 'knight');

const tuning = [
  'KNIGHT_WALK_SPEED',
  'KNIGHT_HEALTH',
  'KNIGHT_DAMAGE',
  'KNIGHT_ATTACK_PERIOD',
  'KNIGHT_ATTACK_RANGE',
  'KNIGHT_HIT_RANGE',
  'KNIGHT_TARGET_DIST',
  'KNIGHT_DODGE_HIT_RECOVERY',
  'DEFAULT_HIT_RECOVERY',
  'CLOCKWORK_HEALTH_REGEN',
  'CLOCKWORK_HEALTH_REGEN_PERIOD',
  'CLOCKWORK_HEALTH_REGEN_DELAY',
];
const componentMethods = {
  health: ['AddRegenSource', 'RemoveRegenSource', 'IsHurt'],
  sleeper: ['GoToSleep'],
};
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'knight',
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
      health: { IsHurt: hurt },
    },
    spawnStubs: ['electrocute_fx'],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      hitRange: 2.75,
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
const attacked = () => ({ event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] });

const profile = {
  file: 'prefabs/knight.lua',
  scenes: clockworkScenes('knight', 'prefabs/knight.lua', {
    chains: ['combat', 'freeze', 'sinking'],
    animations: { knight: ['knight.zip'] },
  }),
  // knight.lua 210-231: knight_yoth's HORSEMEN table reads STRINGS.NAMES when the file loads.
  stubs: {
    strings:
      'STRINGS = { NAMES = setmetatable({}, { __index = function(_, key) return key end }), UI = { OPTIONS = {} } }',
  },
  requires: [
    'class',
    'brain',
    'behaviourtree',
    'util',
    'simutil',
    'behaviours/follow',
    // knightbrain.lua uses Leash and FaceEntity without requiring them.
    'behaviours/leash',
    'behaviours/faceentity',
  ],
  brainConstants: {
    'brains/knightbrain.lua': [
      'START_FACE_DIST',
      'KEEP_FACE_DIST',
      'GO_HOME_DIST_SQ',
      'MAX_CHASE_TIME',
      'MAX_CHASE_DIST',
      'RUN_AWAY_DIST',
      'STOP_RUN_AWAY_DIST',
      'FOLLOW_MIN_DIST',
      'FOLLOW_TARGET_DIST',
      'FOLLOW_MAX_DIST',
    ],
  },
  replayAnimationSeconds: () => clipSeconds(clips(), 'knight'),
  scenarios: [
    { name: 'client', prefab: 'knight', master: false, seed: 42 },
    master('master', 42),
    // Other seeds: MakeMediumPropagator draws its flash point, range and heat.
    master('master-2', 43),
    master('master-3', 44),
    // Animation completion follows the bank frame counts (idle_loop 34, taunt 54, atk 30, hit 17, stun_pre 14,
    // stun_loop 28, stun_hit 11, stun_pst 38, shock_to_stun 15, sleep_pre 21, sleep_pst 25, death 27, walk_pre 4,
    // walk_loop 20, walk_pst 9). An animover pushed at tick T reaches the graph at T + 1, as SGManager queues events.
    // Entities keep the position the steps give them: the engine does not move the knight, so the steps move the target.
    // No target, no home, no player: idle loops, with its sound at frame 21.
    replay('replay-idle', 60, {
      declarations: true,
      steps: [{ advance: 34 }, { animationDone: 'animover' }, { advance: 3 }],
    }),
    // A character 9 units away: Retarget (10) finds it and ChaseAndAttack starts with a taunt (six-faced, not busy from
    // frame 48), then walks (the bounce at frame 7, the landing at 19); within 2.5 it attacks: atk hits at frame 14. Then
    // the cooldown: Dodge runs away from it.
    replay('replay-chase', 61, {
      entities: [{ ...player, position: [9, 0, 0] }],
      steps: [
        { advance: 103 },
        { animationDone: 'animover' },
        { advance: 5 },
        { animationDone: 'animover' },
        { advance: 21 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 31 },
        { animationDone: 'animover' },
        { advance: 15 },
      ],
    }),
    // doattack from idle: atk, StartAttack, DoAttack at frame 14, not busy from 28, idle after animover.
    replay('replay-doattack', 62, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack' },
        { advance: 30 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // attacked: OnAttacked targets the attacker and shares the target (40, at most 5); hit, whose animover idles.
    replay('replay-attacked', 64, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [{ advance: 1 }, attacked(), { advance: 17 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // doattack during hit waits in statemem and attacks at frame 11; once not busy it attacks at once.
    replay('replay-attacked-doattack', 65, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 3 },
        { event: 'doattack' },
        { advance: 10 },
        { goToState: 'hit' },
        { advance: 13 },
        { event: 'doattack' },
        { advance: 2 },
      ],
    }),
    // Hit recovery (DEFAULT_HIT_RECOVERY .75 s): a second hit 5 ticks after the first does not react, the attack being
    // ready. After an attack (cooldown 2 s) a hit 19 ticks after the last hit reaction reacts, as the knight idles with
    // the attack on cooldown (hit_recovery_skip_cooldown_fn).
    replay('replay-hit-recovery', 66, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 5 },
        attacked(),
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 1 },
        { event: 'doattack' },
        { advance: 30 },
        { animationDone: 'animover' },
        { advance: 1 },
        attacked(),
        { advance: 17 },
        { animationDone: 'animover' },
        { advance: 1 },
        attacked(),
        { advance: 2 },
      ],
    }),
    // electrocute: shock_loop, then shock_to_stun, stun_loop and stun_pst, befriendable while stunned.
    replay('replay-electrocute', 67, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        { event: 'electrocute', data: {} },
        { advance: 26 },
        { advance: 14 },
        { animationDone: 'animover' },
        { advance: 28 },
        { animationDone: 'animover' },
        { advance: 38 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // attacked while stunned: stun_hit goes back to stun_loop until the fourth hit count, then stun_pst from frame 6.
    replay('replay-stun-hits', 68, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0], electricattacks: true }],
      steps: [
        { goToState: 'stun_pre' },
        { advance: 14 },
        { animationDone: 'animover' },
        { advance: 2 },
        attacked(),
        { advance: 11 },
        { animationDone: 'animover' },
        { advance: 26 },
        attacked(),
        { advance: 45 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // electrocute while stunned: the stun shock clips, then stun_loop again.
    replay('replay-stun-electrocute', 69, {
      stategraphOnly: true,
      steps: [
        { goToState: 'stun_pre' },
        { advance: 14 },
        { animationDone: 'animover' },
        { advance: 2 },
        { event: 'electrocute', data: {} },
        { advance: 38 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // taunt faces the target six-faced, can be interrupted from frame 30 and is not busy from 48; its exit is four-faced.
    replay('replay-taunt', 70, {
      stategraphOnly: true,
      entities: [{ ...player, position: [0, 0, 3] }],
      steps: [
        { target: 'player' },
        { goToState: 'taunt' },
        { advance: 54 },
        { animationDone: 'animover' },
        { advance: 2 },
        { goToState: 'taunt' },
        { advance: 2 },
        attacked(),
        { advance: 2 },
      ],
    }),
    // death: the clip, the colliders go and the loot drops.
    replay('replay-death', 71, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 27 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // gotosleep, sleeping and onwakeup.
    replay('replay-sleep', 72, {
      stategraphOnly: true,
      steps: [
        { event: 'gotosleep' },
        { advance: 21 },
        { animationDone: 'animover' },
        { advance: 33 },
        { event: 'onwakeup' },
        { advance: 25 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // freeze, onthaw, unfreeze into hit.
    replay('replay-freeze', 73, {
      stategraphOnly: true,
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 17 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // Home 5 units away: ShouldGoHome walks there with the WALKTO buffered action (no fn).
    replay('replay-gohome', 74, {
      locations: { home: [5, 0, 0] },
      walkTo: true,
      steps: [{ advance: 3 }],
    }),
    // A leader 15 units away: Follow walks; at 6 units it stops and FaceEntity faces the leader.
    replay('replay-follow', 75, {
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
    replay('replay-face', 76, { players: [{ position: [10, 0, 0] }], steps: [{ advance: 10 }] }),
    // A player using an item on the knight (USEITEMON): WaitForTrader faces it.
    replay('replay-trade', 77, { players: [{ position: [5, 0, 0], trading: true }], steps: [{ advance: 10 }] }),
    // A ghost haunt sets hauntable.panic: PanicTrigger runs Panic.
    replay('replay-haunt-panic', 78, {
      setup: [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }],
      steps: [{ advance: 10 }],
    }),
    // Another wild chess piece hits it: OnAttacked ignores it. A player hits it: target and share.
    replay('replay-attacked-share', 79, {
      stategraphOnly: true,
      entities: [
        { ...player, position: [3, 0, 0] },
        { id: 'rook', position: [4, 0, 0], tags: ['_combat', 'chess', 'monster'] },
      ],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'rook', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 18 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
    // Out of combat and hurt: regen after CLOCKWORK_HEALTH_REGEN_DELAY; a new target stops it. The player stands beyond
    // KNIGHT_TARGET_DIST, so Retarget does not end the regen first.
    replay('replay-regen', 80, {
      stategraphOnly: true,
      hurt: true,
      entities: [{ ...player, position: [12, 0, 0] }],
      steps: [
        { target: 'player' },
        { componentCall: ['combat', 'DropTarget'] },
        { advance: 181 },
        { target: 'player' },
        { advance: 1 },
      ],
    }),
    // The first entitysleep remembers home. ShouldSleep: at home, no threat within 20, no target.
    replay('replay-sleeptest', 81, {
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
    replay('replay-befriend', 82, {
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
    [instance, '../knight'],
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
  const share = calls('attacked', 'components.combat', 'ShareTarget')[0];
  const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === 'knight').args[1];
  const faced = name =>
    replay(name)
      .replay.operations.filter(op => op.entity === 1 && op.target === 'Transform' && /Faced$/.test(op.name))
      .map(op => op.name);
  const transitionTicks = name =>
    replayOps(replay(name), 'sg', 'transition')
      .filter(op => op.name !== 'init')
      .map(op => [op.name, op.tick]);
  const at = (name, state) => transitionTicks(name).find(([entered]) => entered === state)?.[1];
  const soundTicks = name =>
    replay(name)
      .replay.operations.filter(op => op.target === 'SoundEmitter' && op.name === 'PlaySound')
      .map(op => [op.args[0], op.tick]);
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'knight bank and knight_build, four-faced, no clip before the stategraph': [
      bank === 'knight' && build === 'knight_build',
      facings(client) === 4,
      ops(client, 'AnimState', 'PlayAnimation').length === 0,
      JSON.stringify(animAssets(client).map(archiveName).slice(0, 2)) ===
        JSON.stringify(['knight.zip', 'knight_build.zip']),
    ],
    'SGknight from idle and knightbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGknight',
      graph.initialState === 'idle',
      args(master, 'inst', 'SetBrain')[0] === 'brains/knightbrain.lua',
    ],
    'KNIGHT_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.KNIGHT_HEALTH,
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.KNIGHT_DAMAGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.KNIGHT_ATTACK_PERIOD,
      args(master, 'components.combat', 'SetRange')[0] === values.KNIGHT_ATTACK_RANGE,
      args(master, 'components.combat', 'SetRange')[1] === values.KNIGHT_HIT_RANGE,
      retargetPeriod === 3 && retarget.name === 'Retarget',
      written(master, 'components.locomotor', 'walkspeed') === values.KNIGHT_WALK_SPEED,
      written(master, 'inst', 'kind') === '',
    ],
    'two gears': [
      JSON.stringify(loot) ===
        JSON.stringify([
          ['gears', 1],
          ['gears', 1],
        ]),
    ],
    'idle loops': [plays(replay('idle'))[0] === 'Play idle_loop loop'],
    'idle sound at frame 21': [
      JSON.stringify(transitionTicks('idle')) ===
        JSON.stringify([
          ['idle', 0],
          ['idle', 35],
        ]),
      JSON.stringify(soundTicks('idle')) === JSON.stringify([['dontstarve/creatures/knight/idle', 22]]),
    ],
    'chase: taunt, walk, attack, then dodge': [
      entered(replay('chase')).join() === 'idle,taunt,idle,walk_start,walk,walk,attack,idle,walk_start',
      JSON.stringify(faced('chase')) === JSON.stringify(['SetSixFaced', 'SetFourFaced']),
      JSON.stringify(calls('chase', 'components.combat', 'DoAttack')) === JSON.stringify([['player']]),
      at('chase', 'attack') === 131 &&
        soundTicks('chase').some(([sound, tick]) => sound.endsWith('/attack') && tick === 146),
      visits('chase', 'RunAway').some(visit => visit.after === 'RUNNING' && visit.target === 'player'),
      replay('chase').replay.operations.some(
        op => op.kind === 'write' && op.name === 'hit_recovery' && op.args[0] === values.KNIGHT_DODGE_HIT_RECOVERY,
      ),
    ],
    'doattack: atk hits at frame 14': [
      JSON.stringify(transitionTicks('doattack')) ===
        JSON.stringify([
          ['idle', 0],
          ['attack', 2],
          ['idle', 32],
        ]),
      calls('doattack', 'components.combat', 'StartAttack').length === 1,
      JSON.stringify(calls('doattack', 'components.combat', 'DoAttack')) === JSON.stringify([['player']]),
    ],
    'attacked hits, targets and shares': [
      entered(replay('attacked')).join() === 'idle,hit,idle',
      share?.[1] === 40 && share?.[2] === 5,
      JSON.stringify(transitionTicks('attacked-doattack')) ===
        JSON.stringify([
          ['idle', 0],
          ['hit', 2],
          ['attack', 13],
          ['hit', 14],
          ['attack', 28],
        ]),
      entered(replay('attacked-share')).join() === 'idle,hit',
      calls('attacked-share', 'components.combat', 'SetTarget').length === 1,
      calls('attacked-share', 'components.combat', 'ShareTarget').length === 1,
    ],
    'hit recovery skips its cooldown only while idle with the attack on cooldown': [
      JSON.stringify(transitionTicks('hit-recovery')) ===
        JSON.stringify([
          ['idle', 0],
          ['hit', 2],
          ['idle', 19],
          ['attack', 20],
          ['idle', 50],
          ['hit', 51],
          ['idle', 68],
          ['hit', 69],
        ]),
    ],
    'electrocute stuns': [
      entered(replay('electrocute')).join() ===
        'idle,electrocute,electrocute_pst,shock_to_stun,stun_loop,stun_pst,idle',
      plays(replay('stun-electrocute')).includes('Play stun_shock_loop loop'),
      entered(replay('stun-electrocute')).join() === 'idle,stun_pre,stun_loop,electrocute,electrocute_pst,stun_loop',
      entered(replay('stun-hits')).join() ===
        'idle,stun_pre,stun_loop,hit,stun_hit,stun_loop,hit,stun_hit,stun_pst,idle',
    ],
    'taunt is six-faced and interruptible from frame 30': [
      entered(replay('taunt')).join() === 'idle,taunt,idle,taunt',
      JSON.stringify(faced('taunt')) === JSON.stringify(['SetSixFaced', 'SetFourFaced', 'SetSixFaced']),
      calls('taunt', 'components.combat', 'ShareTarget').length === 1,
    ],
    'death, sleep, freeze': [
      entered(replay('death')).join() === 'idle,death',
      entered(replay('sleep')).join() === 'idle,sleep,sleeping,wake,idle',
      entered(replay('freeze')).join() === 'idle,frozen,thaw,hit,idle',
    ],
    'go home, follow, face, trade, panic': [
      entered(replay('gohome')).join() === 'idle,walk_start',
      entered(replay('follow')).join() === 'idle,walk_start,walk,walk,walk_stop,idle',
      visits('follow', 'FaceEntity').some(visit => visit.after === 'RUNNING' && visit.target === 'leader'),
      visits('face', 'FaceEntity').some(visit => visit.after === 'RUNNING'),
      visits('trade', 'FaceEntity')[0]?.after === 'RUNNING',
      entered(replay('haunt-panic')).join() === 'idle,walk_start',
    ],
    'regen after the delay, stopped by a new target': [
      JSON.stringify(
        replay('regen')
          .replay.operations.filter(op => /^(Add|Remove)RegenSource$/.test(op.name))
          .map(op => [op.name, op.tick]),
      ) ===
        JSON.stringify([
          ['AddRegenSource', 180],
          ['RemoveRegenSource', 181],
        ]),
    ],
    'sleep at home without threats': [
      JSON.stringify(
        replay('sleeptest')
          .replay.operations.filter(op => op.kind === 'return')
          .map(op => op.args[0]),
      ) === JSON.stringify([true, true, false]),
    ],
    'befriending sets the leader and drops the target': [
      calls('befriend', 'components.follower', 'SetLeader').length === 1,
      calls('befriend', 'components.combat', 'DropTarget').length === 1,
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported knight configuration: ${failed.join('; ')}`);
  }
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  const [, shatterOffset, shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const [, burnOffset, burnSymbol, , burnScale] = args(master, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    animationArchive: `${bank}.zip`,
    buildArchive: `${build}.zip`,
    bank,
    build,
    facings: facings(client),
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
      walkspeed: values.KNIGHT_WALK_SPEED,
      allowPlatformHopping: args(master, 'components.locomotor', 'SetAllowPlatformHopping')[0],
    },
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.KNIGHT_HEALTH,
    combat: {
      damage: values.KNIGHT_DAMAGE,
      attackPeriod: values.KNIGHT_ATTACK_PERIOD,
      hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
      range: values.KNIGHT_ATTACK_RANGE,
      hitRange: values.KNIGHT_HIT_RANGE,
      retarget: { period: retargetPeriod, dist: values.KNIGHT_TARGET_DIST },
      shareTarget: { range: share[1], max: share[2] },
    },
    dodgeHitRecovery: values.KNIGHT_DODGE_HIT_RECOVERY,
    defaultHitRecovery: values.DEFAULT_HIT_RECOVERY,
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
    combatFxHeight: written(master, 'inst', 'override_combat_fx_height'),
    kind: written(master, 'inst', 'kind'),
    brainConstants: snapshot.declarations.brainConstants['brains/knightbrain.lua'],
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
      MakeKnight: {
        parameters: [
          'string',
          `((inst: ${instance}) => void) | undefined`,
          `((inst: ${instance}) => void) | undefined`,
        ],
        returnType: 'unknown',
      },
      normal_common_postinit: inst,
      normal_master_postinit: inst,
      nightmare_common_postinit: inst,
      nightmare_master_postinit: inst,
      onruinsrespawn: other,
    },
  });
}

export default { prefab: 'knight', profile, config, signatures, clips };
