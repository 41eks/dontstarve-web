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

const instance = 'BishopInstance';
/** The local fx and light entities, the reticule, and the ruins respawner. */
const entity = 'PrefabInstance';
const shot = 'BishopShotFx';
const reticule = 'BishopTargetingFx';
const clips = () => bankClips('anim/bishop.zip', 'bishop');
const shotClips = () => bankClips('anim/bishop_attack.zip', 'bishop_attack');
const hitClips = () => bankClips('anim/wx78_taser_blast_fx.zip', 'wx78_taser_blast_fx');

const tuning = [
  'BISHOP_WALK_SPEED',
  'BISHOP_HEALTH',
  'BISHOP_DAMAGE',
  'BISHOP_ATTACK_PERIOD',
  'BISHOP_ATTACK_DIST',
  'BISHOP_TARGET_DIST',
  'CLOCKWORK_HEALTH_REGEN',
  'CLOCKWORK_HEALTH_REGEN_PERIOD',
  'CLOCKWORK_HEALTH_REGEN_DELAY',
];
const componentMethods = {
  health: ['AddRegenSource', 'RemoveRegenSource', 'IsHurt'],
  sleeper: ['GoToSleep'],
};
const engineObjects = { AnimState: ['SetSymbolBloom'] };
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'bishop',
  master: true,
  seed,
  tuning,
  componentMethods,
  engineObjects,
  stategraph: true,
  sourceComponents: ['followermemory', 'updatelooper'],
  ...options,
});
const player = { id: 'player', tags: ['_combat', '_health', 'character', 'player'], health: { dead: false } };
/** Where the beam starts: the bank's shot_marker symbol, above and in front of the bishop. */
const symbols = { shot_marker: [0.5, 1.6, 0] };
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
      looper: true,
      hitRange: 8,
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
      sources: ['prefabs/clockwork_common.lua', 'prefabs/bishop_charge.lua', 'components/updatelooper.lua'],
      symbols,
      entities: [],
      ...options,
    },
  });
const attacked = () => ({ event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] });
const doattack = () => ({ event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] });

const profile = {
  file: 'prefabs/bishop.lua',
  scenes: clockworkScenes('bishop', 'prefabs/bishop.lua', {
    chains: ['combat', 'freeze', 'sinking'],
    prefabFiles: ['prefabs/bishop_charge.lua'],
    animations: {
      bishop: ['bishop.zip'],
      bishop_attack: ['bishop_attack.zip'],
      wx78_taser_blast_fx: ['wx78_taser_blast_fx.zip'],
    },
  }),
  prefabFiles: ['prefabs/bishop_charge.lua'],
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'behaviours/follow'],
  brainConstants: {
    'brains/bishopbrain.lua': [
      'START_FACE_DIST',
      'KEEP_FACE_DIST',
      'GO_HOME_DIST_SQ',
      'MAX_CHASE_TIME',
      'MAX_CHASE_DIST',
      'RUN_AWAY_DIST',
      'STOP_RUN_AWAY_DIST',
    ],
  },
  replayAnimationSeconds: () => ({
    ...clipSeconds(shotClips(), 'bishop_attack'),
    ...clipSeconds(hitClips(), 'bishop_charge2_fx'),
    ...clipSeconds(clips(), 'bishop'),
  }),
  scenarios: [
    { name: 'client', prefab: 'bishop', master: false, seed: 42, engineObjects, sourceComponents: ['updatelooper'] },
    master('master', 42),
    // Other seeds: MakeMediumPropagator draws its flash point, range and heat.
    master('master-2', 43),
    master('master-3', 44),
    // bishop_targeting_fx: the reticule, its light tail between 1 and 2 behind it, and KillFx.
    { name: 'targeting-client', prefab: 'bishop_targeting_fx', master: false, seed: 42 },
    {
      name: 'targeting-master',
      prefab: 'bishop_targeting_fx',
      master: true,
      seed: 42,
      steps: [
        { call: ['SetDistFromBishop', 3] },
        { call: ['SetDistFromBishop', 3] },
        { call: ['SetDistFromBishop', 7.5] },
        { call: ['SetDistFromBishop', 12] },
        { call: ['KillFx'] },
      ],
    },
    // Animation completion follows the bank frame counts (idle_loop 34, taunt 42, hit 17, atk2_pst 19, stun_pre 14,
    // stun_loop 28, stun_hit 11, stun_pst 38, shock_to_stun 15, sleep_pre 39, sleep_pst 25, death 43, walk_pre 4,
    // walk_loop 20, walk_pst 9). An animover pushed at tick T reaches the graph at T + 1, as SGManager queues events.
    // Entities keep the position the steps give them: the engine does not move the bishop, so the steps move the target.
    // No target, no home, no player: idle loops, with its sound at frame 1.
    replay('replay-idle', 60, {
      declarations: true,
      steps: [{ advance: 34 }, { animationDone: 'animover' }, { advance: 3 }],
    }),
    // A character 11 units away: Retarget (12) finds it, ChaseAndAttack cries (taunt) and walks; within 8 it attacks:
    // one second of tracking, then attack_shoot hits it where the reticule stood, and the hit fx ends after 27 frames.
    replay('replay-chase', 61, {
      entities: [{ ...player, position: [11, 0, 0] }],
      steps: [
        { advance: 90 },
        { animationDone: 'animover' },
        { advance: 4 },
        { animationDone: 'animover' },
        { advance: 21 },
        { moveTarget: ['player', 6, 0, 0] },
        { advance: 6 },
        { animationDone: 'animqueueover' },
        { advance: 40 },
        { advance: 8 },
        { animationDone: 'animover' },
        { advance: 14 },
      ],
    }),
    // The reticule follows a moving target: 0.5 of the way per tick, 0.02 less each tick, until it stops after 24 ticks.
    replay('replay-attack-track', 62, {
      stategraphOnly: true,
      entities: [{ ...player, position: [6, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        doattack(),
        { advance: 8 },
        { moveTarget: ['player', 5, 0, 4] },
        { advance: 8 },
        { moveTarget: ['player', 14, 0, 6] },
        { advance: 10 },
        { moveTarget: ['player', 0, 0, 5] },
        { advance: 22 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A target closer than 3, on the bishop itself, then behind it: the reticule stays at least 3 away and never turns
    // by 90 degrees or more in one step.
    replay('replay-attack-near', 63, {
      stategraphOnly: true,
      entities: [{ ...player, position: [1, 0, 0] }],
      steps: [
        { advance: 1 },
        doattack(),
        { advance: 3 },
        { moveTarget: ['player', 0, 0, 1] },
        { advance: 3 },
        { moveTarget: ['player', 0, 0, 0] },
        { advance: 3 },
        { moveTarget: ['player', 0, 0, -12] },
        { advance: 4 },
      ],
    }),
    // No target: the shot goes 6 units ahead. The immune target there takes half damage.
    replay('replay-attack-notarget', 64, {
      stategraphOnly: true,
      entities: [{ ...player, position: [6, 0, 0.5], tags: [...player.tags, 'electricdamageimmune'] }],
      steps: [{ advance: 1 }, { event: 'doattack' }, { advance: 49 }, { animationDone: 'animover' }, { advance: 13 }],
    }),
    // The bishop is gone while its hit fx lasts: the fx attacks with its own combat.
    replay('replay-attack-casterless', 86, {
      stategraphOnly: true,
      entities: [{ ...player, position: [6, 0, 20] }],
      steps: [
        { advance: 1 },
        { event: 'doattack' },
        { advance: 34 },
        { valid: false },
        { moveTarget: ['player', 6, 0, 0] },
        { advance: 20 },
      ],
    }),
    // The target leaves the world while the bishop aims: the shot goes where the reticule was. Nothing is hit.
    replay('replay-attack-lost', 65, {
      stategraphOnly: true,
      symbols: {},
      entities: [{ ...player, position: [6, 0, 0] }],
      steps: [{ advance: 1 }, doattack(), { advance: 9 }, { removeTarget: 'player' }, { advance: 26 }],
    }),
    // attack interrupted by electrocute: the reticule goes and the head stops glowing. attack_shoot interrupted at once
    // and during the bulb fade.
    replay('replay-attack-interrupted', 66, {
      stategraphOnly: true,
      entities: [{ ...player, position: [6, 0, 0] }],
      steps: [
        { advance: 1 },
        doattack(),
        { advance: 9 },
        { event: 'electrocute', data: {} },
        { advance: 2 },
        { goToState: 'attack_shoot' },
        { advance: 3 },
        { event: 'electrocute', data: {} },
        { advance: 2 },
        { goToState: 'attack_shoot' },
        { advance: 8 },
        { event: 'electrocute', data: {} },
        { advance: 2 },
      ],
    }),
    // Falling asleep while aiming idles; the bishop's removal takes the reticule along.
    replay('replay-attack-asleep', 67, {
      stategraphOnly: true,
      entities: [{ ...player, position: [6, 0, 0] }],
      steps: [
        { advance: 1 },
        doattack(),
        { advance: 9 },
        { asleep: true },
        { advance: 2 },
        { asleep: false },
        doattack(),
        { advance: 9 },
        { instanceCall: 'OnRemoveEntity' },
      ],
    }),
    // attacked: OnAttacked targets the attacker and shares the target (40, at most 5); hit, whose animover idles.
    replay('replay-attacked', 68, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [{ advance: 1 }, attacked(), { advance: 17 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // doattack during hit waits in statemem and attacks at frame 8; after that it attacks at once.
    replay('replay-attacked-doattack', 69, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 3 },
        doattack(),
        { advance: 8 },
        { goToState: 'hit' },
        { advance: 10 },
        doattack(),
        { advance: 2 },
      ],
    }),
    // electrocute: shock_loop, then shock_to_stun, stun_loop and stun_pst, befriendable while stunned.
    replay('replay-electrocute', 70, {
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
    replay('replay-stun-hits', 71, {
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
    replay('replay-stun-electrocute', 72, {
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
    // A taunt and a stun shock interrupted: four faces again, and no longer befriendable.
    replay('replay-interrupted', 87, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { goToState: 'taunt' },
        { advance: 2 },
        attacked(),
        { advance: 2 },
        { goToState: 'stun_pre' },
        { advance: 8 },
        { event: 'electrocute', data: {} },
        { advance: 2 },
        { goToState: 'hit' },
        { advance: 1 },
      ],
    }),
    // death: the clip, the colliders go and the loot drops.
    replay('replay-death', 73, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 43 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // gotosleep, sleeping and onwakeup.
    replay('replay-sleep', 74, {
      stategraphOnly: true,
      steps: [
        { event: 'gotosleep' },
        { advance: 39 },
        { animationDone: 'animover' },
        { advance: 20 },
        { event: 'onwakeup' },
        { advance: 25 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // freeze, onthaw, unfreeze into hit.
    replay('replay-freeze', 75, {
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
    replay('replay-gohome', 76, {
      locations: { home: [5, 0, 0] },
      walkTo: true,
      steps: [{ advance: 3 }],
    }),
    // A leader 15 units away: Follow walks; at 6 units it stops and FaceEntity faces the leader.
    replay('replay-follow', 77, {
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
    // A ghost haunt sets hauntable.panic: PanicTrigger runs Panic.
    replay('replay-haunt-panic', 81, {
      setup: [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }],
      steps: [{ advance: 10 }],
    }),
    // Another wild chess piece hits it: OnAttacked ignores it. A player hits it: target and share.
    replay('replay-attacked-share', 82, {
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
    replay('replay-regen', 83, {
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
    replay('replay-sleeptest', 84, {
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
    replay('replay-befriend', 85, {
      stategraphOnly: true,
      entities: [{ ...player, userid: 'KU_player', prefab: 'wilson', position: [3, 0, 0], leader: { followers: [] } }],
      steps: [
        { goToState: 'stun_loop' },
        { target: 'player' },
        { callback: 'followermemory.onreuniteleaderfn', args: ['player'] },
        { advance: 1 },
      ],
    }),
    // A player 10 units away without combat: the brain faces it.
    replay('replay-face', 78, { players: [{ position: [10, 0, 0] }], steps: [{ advance: 10 }] }),
    // A player using an item on the bishop (USEITEMON): WaitForTrader faces it.
    replay('replay-trade', 79, { players: [{ position: [5, 0, 0], trading: true }], steps: [{ advance: 10 }] }),
  ],
  typeImports: [
    [instance, '../bishop'],
    [shot, '../bishop'],
    [reticule, '../bishop'],
    [entity, '../prefabInstance'],
    ['CombatInst', '../../../componets/src/combat'],
    ['Vector3', 'three'],
  ],
};

/** The arguments of each AnimState and Light setter `entity` got, by method; a repeated setter lists every call. */
const look = (recording, id) => {
  const calls = {};
  for (const op of recording.operations) {
    if (op.entity === id && (op.target === 'AnimState' || op.target === 'Light') && op.kind === 'call') {
      const key = `${op.target}.${op.name}`;
      calls[key] = [...(calls[key] ?? []), op.args];
    }
  }
  return calls;
};
const light = calls => ({
  radius: calls['Light.SetRadius'][0][0],
  intensity: calls['Light.SetIntensity'][0][0],
  falloff: calls['Light.SetFalloff'][0][0],
  colour: calls['Light.SetColour'][0],
});

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning: values } = master;
  const replay = name => recordings[`replay-${name}`];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const bankClipTable = clips();
  const catalog = clipCatalog({
    plays: snapshot.clipPlays.filter(play => bankClipTable.has(play.clip) || !shotClips().has(play.clip)),
    bankClips: bankClipTable,
    facings: facings(client),
  });
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const operations = (name, target, method) =>
    replay(name).replay.operations.filter(op => op.target === target && op.name === method);
  const calls = (name, target, method) => replayOps(replay(name), target, 'call', method).map(op => op.args);
  const functionCalls = (name, lua) =>
    replay(name).replay.operations.filter(op => op.kind === 'functionCall' && op.function.name === lua);
  const visits = (name, node) =>
    replay(name)
      .replay.operations.filter(op => op.kind === 'visit' && op.name === node)
      .map(op => op.args[0]);
  const spawned = name => operations(name, 'global', 'SpawnPrefab').map(op => op.args[0]);
  const share = calls('attacked', 'components.combat', 'ShareTarget')[0];
  const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === 'bishop').args[1];
  // The local entities of one shot: CreateShotSegFx's segments, the reticule and its light tail.
  const segments = operations('chase', 'AnimState', 'SetBank')
    .filter(op => op.args[0] === 'bishop_attack')
    .map(op => op.entity);
  const chase = { operations: replay('chase').replay.operations };
  const segment = look(chase, segments[0]);
  const targeting = look(recordings['targeting-master'], 1);
  const tail = look(recordings['targeting-master'], 2);
  const tailAt = recordings['targeting-master'].operations
    .filter(op => op.entity === 2 && op.target === 'Transform' && op.name === 'SetPosition')
    .map(op => op.args[0]);
  const glow = (name, on) =>
    Object.fromEntries(
      functionCalls(name, 'SetHeadGlow')
        .filter(op => op.args[1] === on)
        .slice(0, 1)
        .flatMap(call =>
          replay(name)
            .replay.operations.filter(op => op.name === 'SetSymbolLightOverride' && op.tick === call.tick)
            .slice(0, 7)
            .map(op => op.args),
        ),
    );
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'bishop bank and bishop_build, four-faced, no clip before the stategraph': [
      bank === 'bishop' && build === 'bishop_build',
      facings(client) === 4,
      ops(client, 'AnimState', 'PlayAnimation').length === 0,
      JSON.stringify(animAssets(client).map(archiveName).slice(0, 2)) ===
        JSON.stringify(['bishop.zip', 'bishop_build.zip']),
    ],
    'SGbishop from idle and bishopbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGbishop',
      graph.initialState === 'idle',
      args(master, 'inst', 'SetBrain')[0] === 'brains/bishopbrain.lua',
    ],
    'BISHOP_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.BISHOP_HEALTH,
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.BISHOP_DAMAGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.BISHOP_ATTACK_PERIOD,
      args(master, 'components.combat', 'SetRange')[0] === values.BISHOP_ATTACK_DIST,
      retargetPeriod === 3 && retarget.name === 'Retarget',
      written(master, 'components.locomotor', 'walkspeed') === values.BISHOP_WALK_SPEED,
    ],
    'two gears and a purple gem': [
      JSON.stringify(loot) ===
        JSON.stringify([
          ['gears', 1],
          ['gears', 1],
          ['purplegem', 1],
        ]),
    ],
    'idle loops': [plays(replay('idle'))[0] === 'Play idle_loop loop'],
    'chase: taunt, walk, aim, shoot, idle': [
      entered(replay('chase')).join() === 'idle,taunt,idle,walk_start,walk,walk,walk_stop,attack,attack_shoot,idle',
      spawned('chase').join() === 'bishop_targeting_fx,bishop_charge2_fx',
      JSON.stringify(
        calls('chase', 'components.combat', 'DoAttack').map(([target, , , stimuli]) => [target, stimuli]),
      ) === JSON.stringify([['player', 'electric']]),
      operations('chase', 'target', 'electrocute').length === 1,
    ],
    'an immune target takes half damage': [
      operations('attack-notarget', 'components.combat', 'SetDefaultDamage')
        .map(op => op.args[0])
        .join() ===
        // The fx's own, then the bishop's halved and restored.
        `${values.BISHOP_DAMAGE},${values.BISHOP_DAMAGE / 2},${values.BISHOP_DAMAGE}`,
    ],
    'no symbol, no beam; a lost target is not hit': [
      functionCalls('attack-lost', 'UpdateShotFx').length === 1,
      functionCalls('attack-lost', 'CreateShotSegFx').length === 0,
      calls('attack-lost', 'components.combat', 'DoAttack').length === 0,
    ],
    'the hit fx attacks with its own combat once its caster is gone': [
      operations('attack-casterless', 'components.combat', 'DoAttack').length === 1,
      operations('attack-casterless', 'components.combat', 'DoAttack')[0].entity !== 1,
    ],
    'interrupted aims and shots': [
      entered(replay('attack-interrupted')).join() ===
        'idle,attack,electrocute,attack_shoot,electrocute,attack_shoot,electrocute',
      entered(replay('attack-asleep')).join() === 'idle,attack,idle,attack',
    ],
    'the reticule light tail moves from 1 to 2 behind': [JSON.stringify(tailAt) === '[-1,-1.75,-2]'],
    'attacked hits, targets and shares': [
      entered(replay('attacked')).join() === 'idle,hit,idle',
      share?.[1] === 40 && share?.[2] === 5,
      entered(replay('attacked-doattack')).join() === 'idle,hit,attack,hit,attack',
      calls('attacked-share', 'components.combat', 'ShareTarget').length === 1,
    ],
    'electrocute stuns': [
      entered(replay('electrocute')).join() ===
        'idle,electrocute,electrocute_pst,shock_to_stun,stun_loop,stun_pst,idle',
      entered(replay('stun-electrocute')).join() === 'idle,stun_pre,stun_loop,electrocute,electrocute_pst,stun_loop',
      entered(replay('stun-hits')).slice(-2).join() === 'stun_pst,idle',
    ],
    'death, sleep, freeze': [
      entered(replay('death')).join() === 'idle,death',
      entered(replay('sleep')).join() === 'idle,sleep,sleeping,wake,idle',
      entered(replay('freeze')).join() === 'idle,frozen,thaw,hit,idle',
    ],
    'go home, follow, face, trade, panic': [
      entered(replay('gohome')).join() === 'idle,walk_start',
      entered(replay('follow')).join() === 'idle,walk_start,walk,walk,walk_stop,idle',
      visits('face', 'FaceEntity').some(visit => visit.after === 'RUNNING'),
      visits('trade', 'FaceEntity')[0]?.after === 'RUNNING',
      entered(replay('haunt-panic')).join() === 'idle,walk_start',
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
    throw new Error(`Unsupported bishop configuration: ${failed.join('; ')}`);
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
    symbolBloom: args(client, 'AnimState', 'SetSymbolBloom')[0],
    symbolLightOverride: Object.fromEntries(
      ops(client, 'AnimState', 'SetSymbolLightOverride', { entity: 1 }).map(op => op.args),
    ),
    headGlow: glow('chase', true),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: { width: shadowWidth, height: shadowHeight },
    locomotor: {
      walkspeed: values.BISHOP_WALK_SPEED,
      allowPlatformHopping: args(master, 'components.locomotor', 'SetAllowPlatformHopping')[0],
    },
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.BISHOP_HEALTH,
    combat: {
      damage: values.BISHOP_DAMAGE,
      attackPeriod: values.BISHOP_ATTACK_PERIOD,
      hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
      range: values.BISHOP_ATTACK_DIST,
      retarget: { period: retargetPeriod, dist: values.BISHOP_TARGET_DIST },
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
    shotFx: {
      bank: segment['AnimState.SetBank'][0][0],
      build: segment['AnimState.SetBuild'][0][0],
      archive: `${segment['AnimState.SetBuild'][0][0]}.zip`,
      clip: segment['AnimState.PlayAnimation'][0][0],
      frames: shotClips().get(segment['AnimState.PlayAnimation'][0][0]).entries[0].frames,
      lightOverride: segment['AnimState.SetLightOverride'][0][0],
      markerSymbol: 'shot_marker',
    },
    targetingFx: {
      bank: targeting['AnimState.SetBank'][0][0],
      build: targeting['AnimState.SetBuild'][0][0],
      archive: `${targeting['AnimState.SetBuild'][0][0]}.zip`,
      multColour: targeting['AnimState.SetMultColour'][0],
      sortOrder: targeting['AnimState.SetSortOrder'][0][0],
      light: light(targeting),
      lightTail: light(tail),
    },
    combatFxSize: written(master, 'inst', 'override_combat_fx_size'),
    soundPath: written(master, 'inst', 'soundpath'),
    effortSound: written(master, 'inst', 'effortsound'),
    brainConstants: snapshot.declarations.brainConstants['brains/bishopbrain.lua'],
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  const master = { parameters: [instance, entity], returnType: 'void' };
  const fx = { parameters: [reticule], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      Retarget: { parameters: [instance], returnType: 'CombatInst | undefined' },
      // The y offset's key is "y", the fade's the clip frame.
      GetSavedRnd: { parameters: [shot, "'y' | number"], returnType: 'number' },
      CreateShotSegFx: { parameters: ['number', 'number'], returnType: shot },
      DoClearShotFx: inst,
      UpdateShotFx: inst,
      OnShowShotDirty: inst,
      StartShotFx: { parameters: [instance, 'Vector3'], returnType: 'void' },
      OnRemoveEntity: inst,
      normal_common_postinit: inst,
      normal_master_postinit: inst,
      nightmare_common_postinit: inst,
      nightmare_master_postinit: inst,
      onruinsrespawn: master,
      CreateLightTail: { parameters: [], returnType: entity },
      OnDistFromBishopDirty: fx,
      SetDistFromBishop: { parameters: [reticule, 'number'], returnType: 'void' },
      KillFx: fx,
      reticulefn: { parameters: [], returnType: reticule },
    },
  });
}

export default { prefab: 'bishop', profile, config, signatures, clips };
