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
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// The signatures take the hands' own instance, which keeps its components and stategraph typed.
const instance = 'ShadowThrallHandsInstance';
const clips = () => bankClips('anim/shadow_thrall_hands.zip', 'shadow_thrall_hands');
const wingClips = () => bankClips('anim/shadow_thrall_wings.zip', 'shadow_thrall_wings');
// CreateFlameFx and CreateFabricFx start their loop at math.random(GetCurrentAnimationNumFrames()).
const animationFrames = Object.fromEntries(
  ['fx_flame', 'fx_fabric'].map(name => [name, wingClips().get(name).entries[0].frames]),
);

const tuning = [
  'SHADOWTHRALL_HANDS_WALKSPEED',
  'SHADOWTHRALL_HANDS_RUNSPEED',
  'SHADOWTHRALL_HANDS_HEALTH',
  'SHADOWTHRALL_HANDS_DAMAGE',
  'SHADOWTHRALL_HANDS_PLANAR_DAMAGE',
  'SHADOWTHRALL_HANDS_ATTACK_PERIOD',
  'SHADOWTHRALL_HANDS_ATTACK_RANGE',
  'SHADOWTHRALL_AGGRO_RANGE',
  'SHADOWTHRALL_DEAGGRO_RANGE',
  'SANITYAURA_MED',
];
// Components the recorder does not list, with the methods shadowthrall_hands.lua calls.
const componentMethods = { colouraddersync: ['SetColourChangedFn'], planarentity: [] };
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'shadowthrall_hands',
  master: true,
  seed,
  tuning,
  componentMethods,
  animationFrames,
  stategraph: true,
  ...options,
});
const player = {
  id: 'player',
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
  combat: {},
};
const replay = (name, seed, { declarations, players = [], drownable = {}, spawnStubs, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    players,
    // entitytracker.lua itself answers GetEntity for the horns and wings teammates.
    sourceComponents: ['entitytracker'],
    queries: { drownable: { GetFallingReason: 'nil', ...drownable } },
    ...(spawnStubs ? { spawnStubs } : {}),
    replay: {
      world: true,
      // The locomotor pushes locomote only while it updates: not after Stop until it moves again.
      locomotorUpdates: true,
      scheduler: true,
      combat: true,
      // combat:SetRange(SHADOWTHRALL_HANDS_ATTACK_RANGE) sets the hit range too.
      hitRange: 8,
      // RetargetFn, KeepTargetFn and the brain measure targets with entityscript.lua's own queries.
      targetDistance: true,
      sortOneOf: true,
      // SetTarget keeps the target it has and names the old one in newcombattarget, which OnNewCombatTarget reads.
      oldTarget: true,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil', 'physics', 'mathutil', 'components/combat_replica'],
      entities: [],
      ...options,
    },
  });
const attacked = () => ({ event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] });
// Each step has its own data: the replay writes the target entity into it.
const doattack = () => ({ event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] });
const animover = { animationDone: 'animover' };
const track = (name, id) => ({ componentCall: ['entitytracker', 'TrackEntity', name, id] });
const forget = name => ({ componentCall: ['entitytracker', 'ForgetEntity', name] });
const keepsPlayer = { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true };
const ornaments = { callback: 'lootdropper.GetWintersFeastOrnaments', capture: true };
// The locomotor wants to run on (or walk), as ChaseAndAttack asks of it: run repeats instead of stopping.
const runOn = { locomotor: ['RunInDirection', 0] };
const walkOn = { locomotor: ['WalkInDirection', 0] };
const mate = (id, position, teammate) => ({ id, position, tags: ['_combat'], teammate });

const profile = {
  file: 'prefabs/shadowthrall_hands.lua',
  scenes: standardScenes('shadowthrall_hands', {
    // Without one it is not in AllPlayers, where they look for their targets.
    attackerUserid: 'KU_attacker',
    chains: ['combat'],
    prefabFiles: [
      'prefabs/fx.lua',
      'prefabs/shadowthrall_hands.lua',
      'prefabs/voidcloth.lua',
      'prefabs/horrorfuel.lua',
      'prefabs/nightmarefuel.lua',
    ],
    animations: {
      planar_resist_fx: ['planar_resist_fx.zip'],
      shadow_thrall_hands: ['shadow_thrall_hands.zip'],
      shadow_thrall_wings: ['shadow_thrall_wings.zip'],
      voidcloth: ['voidcloth.zip'],
      horrorfuel: ['horrorfuel.zip'],
      nightmarefuel: ['nightmarefuel.zip'],
    },
    extraModules: [
      'behaviours/leash',
      'components/lootdropper',
      'behaviours/chaseandattack',
      'behaviours/faceentity',
      'behaviours/wander',
    ],
  }),
  // DisplayNameFn reads ThePlayer, here a player with the shadow allegiance (player_shadow_aligned), and answers the
  // STRINGS.NAMES key it names (strings.lua: SHADOWTHRALL_HANDS_ALLEGIANCE = "Jitters").
  stubs: {
    theplayer: 'ThePlayer = { HasTag = function(_, tag) return tag == "player_shadow_aligned" end }',
    strings:
      'STRINGS = { NAMES = setmetatable({}, { __index = function(_, key) return key end }), UI = { OPTIONS = {} } }',
  },
  requires: [
    'class',
    'brain',
    'behaviourtree',
    'util',
    'simutil',
    // shadowthrall_hands_brain.lua uses Leash without requiring it.
    'behaviours/leash',
  ],
  brainConstants: { 'brains/shadowthrall_hands_brain.lua': ['WANDER_DIST', 'FORMATION_DIST'] },
  replayAnimationSeconds: () => clipSeconds(clips(), 'shadowthrall_hands'),
  scenarios: [
    // The client creates the flame and two fabric FX; DisplayNameFn names a shadow-aligned player's thrall "Jitters";
    // colouradder's colour reaches the three FX through OnColourChanged.
    {
      name: 'client',
      prefab: 'shadowthrall_hands',
      master: false,
      seed: 42,
      componentMethods,
      animationFrames,
      steps: [
        { call: ['displaynamefn'], capture: true },
        { run: ['colouraddersync', 'SetColourChangedFn', 'self', 0.5, 0.25, 0, 1] },
      ],
    },
    master('master', 42),
    // Other seeds: each flame and fabric FX starts its loop at math.random(GetCurrentAnimationNumFrames()).
    master('master-2', 43),
    // Animation completion follows the bank frame counts (idle 28, appear 68, death 67, hit 16, run_pre 4, run_loop 14,
    // run_pst 10, walk_pre 8, walk_loop 18, walk_pst 12). An animover pushed at tick T reaches the graph at T + 1.
    // No target: idle loops and the brain wanders around the spawn point; walk repeats on its timeout.
    replay('replay-wander', 60, {
      declarations: true,
      locations: { spawnpoint: [0, 0, 0] },
      steps: [
        { advance: 28 },
        animover,
        // walk_start when Wander's 2.5 s wait ends; walk_pre is 8 frames.
        { advance: 58 },
        animover,
        { advance: 100 },
        { animationDone: 'animqueueover' },
        { advance: 20 },
      ],
    }),
    // doattack while the locomotor wants to run: run_start, then run repeats until its fourth loop, hitting the player
    // once a loop (statemem.targets) around frames 11-13, and run_stop.
    replay('replay-run', 61, {
      stategraphOnly: true,
      entities: [{ ...player, position: [1.5, 0, 0.5] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        runOn,
        { advance: 2 },
        doattack(),
        { advance: 4 },
        animover,
        { advance: 14 },
        animover,
        // A hit while running is ignored.
        attacked(),
        { advance: 14 },
        animover,
        // The third loop reaches the player only at frame 12, the fourth only with frame 13's wider circle behind it.
        { moveTarget: ['player', 20, 0, 0] },
        { advance: 13 },
        { moveTarget: ['player', 1.5, 0, 0.5] },
        { advance: 1 },
        animover,
        { moveTarget: ['player', -1, 0, 0] },
        { advance: 14 },
        animover,
        { advance: 10 },
        animover,
        { advance: 2 },
      ],
    }),
    // The first run ends before its hits: run_stop hides "fx". In the second run_start the locomotor moves, stops, moves
    // and stops, so run is entered with stop; run turns it off and on again and stops after its hits.
    replay('replay-run-stop', 62, {
      stategraphOnly: true,
      entities: [{ ...player, position: [7, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        doattack(),
        { advance: 4 },
        animover,
        { advance: 10 },
        animover,
        { advance: 2 },
        doattack(),
        { advance: 2 },
        runOn,
        { advance: 1 },
        { locomotor: ['Stop'] },
        { advance: 1 },
        runOn,
        { advance: 1 },
        { locomotor: ['Stop'] },
        { advance: 1 },
        animover,
        { advance: 4 },
        runOn,
        { advance: 2 },
        { locomotor: ['Stop'] },
        { advance: 8 },
        animover,
        { advance: 10 },
        animover,
        { advance: 2 },
      ],
    }),
    // The locomotor changes to a walk during run: run ends in walk_start.
    replay('replay-run-walk', 63, {
      stategraphOnly: true,
      entities: [{ ...player, position: [7, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        runOn,
        doattack(),
        { advance: 4 },
        animover,
        { advance: 5 },
        walkOn,
        { advance: 9 },
        animover,
        { advance: 8 },
        animover,
        { advance: 20 },
        { locomotor: ['Stop'] },
        { advance: 12 },
        { animationDone: 'animqueueover' },
        { advance: 2 },
      ],
    }),
    // Death during run_start and during run: onexit restores the range, and after run the collisions and the wind loop.
    replay('replay-run-death', 64, {
      stategraphOnly: true,
      entities: [{ ...player, position: [7, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        runOn,
        doattack(),
        { advance: 4 },
        animover,
        { advance: 5 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 2 },
      ],
    }),
    replay('replay-run-start-death', 65, {
      stategraphOnly: true,
      entities: [{ ...player, position: [7, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        doattack(),
        { advance: 2 },
        // A hit in run_start is ignored too.
        attacked(),
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 2 },
      ],
    }),
    // attacked: OnAttacked targets the attacker; hit can be interrupted from frame 12 and is not busy from 14.
    replay('replay-attacked', 66, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [{ advance: 1 }, attacked(), { advance: 17 }, animover, { advance: 2 }],
    }),
    // doattack during hit waits in statemem and ChooseAttack runs at frame 14; a target removed by then is refused.
    replay('replay-attacked-doattack', 67, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [{ advance: 1 }, attacked(), { advance: 3 }, doattack(), { advance: 15 }],
    }),
    replay('replay-attacked-refused', 68, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 3 },
        doattack(),
        { advance: 2 },
        { removeTarget: 'player' },
        { advance: 12 },
        animover,
        { advance: 2 },
      ],
    }),
    // A second attacker while the player stays its target within range: OnAttacked keeps the player.
    replay('replay-attacked-keep', 69, {
      stategraphOnly: true,
      entities: [
        { ...player, position: [3, 0, 0] },
        { id: 'pig', position: [2, 0, 2], tags: ['_combat'] },
      ],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'attacked', data: { attacker: 'pig', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 2 },
        // No attacker (a fire or a trap): OnAttacked changes nothing.
        { event: 'attacked', data: { damage: 10 } },
        { advance: 2 },
        // A new target after the player: newcombattarget names the old one, so OnNewCombatTarget suggests nothing.
        { target: 'pig' },
        { advance: 1 },
      ],
    }),
    // spawndelay hides it for the delay, then spawn rises and idles after the clip.
    replay('replay-spawn', 70, {
      stategraphOnly: true,
      steps: [{ goToState: 'spawndelay', data: 0.5 }, { advance: 16 }, { advance: 68 }, animover, { advance: 2 }],
    }),
    // spawndelay left by death before its timeout: onexit shows it with its shadow.
    replay('replay-spawndelay-death', 71, {
      stategraphOnly: true,
      steps: [
        { goToState: 'spawndelay', data: 2 },
        { advance: 3 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 2 },
      ],
    }),
    // death: colliders go at frame 19, loot at 53, removed after the clip. Without horns and wings its loot adds the
    // shadow thralls ornament (GetWintersFeastOrnaments).
    replay('replay-death', 72, {
      stategraphOnly: true,
      steps: [
        ornaments,
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 67 },
        animover,
        { advance: 2 },
      ],
    }),
    // A player 10 units away: RetargetFn finds it, ChaseAndAttack moves and ForceAttack pushes doattack after 1 s.
    replay('replay-chase', 73, {
      locations: { spawnpoint: [0, 0, 0] },
      players: [{ position: [10, 0, 0] }],
      steps: [
        { advance: 57 },
        animover,
        { advance: 27 },
        animover,
        { advance: 14 },
        animover,
        { advance: 14 },
        animover,
        { advance: 14 },
        animover,
        { advance: 14 },
        animover,
        { advance: 10 },
        animover,
        { advance: 40 },
      ],
    }),
    // Horns and wings tracked: the new target is suggested to both, IsMyTurnToAttack waits while a teammate attacked
    // first (Leash to the target, FaceEntity), the run's SetTeamAttackCooldown sets the formation of all three and the
    // teammates' cooldown and target, and the hit ends the run after one loop.
    replay('replay-team', 74, {
      locations: { spawnpoint: [0, 0, 0] },
      entities: [
        { ...player, position: [1.5, 0, 0] },
        mate('thrall_horns', [-2, 0, 4], { target: 'player', cooldown: 0.5, lastattack: 1 }),
        mate('thrall_wings', [-2, 0, -4], { target: 'player', cooldown: 2 }),
      ],
      steps: [
        track('horns', 'thrall_horns'),
        track('wings', 'thrall_wings'),
        { target: 'player' },
        { advance: 38 },
        animover,
        { advance: 14 },
        animover,
        { advance: 10 },
        animover,
        { advance: 120 },
        keepsPlayer,
        { moveTarget: ['player', 50, 0, 0] },
        keepsPlayer,
        { moveTarget: ['thrall_horns', 100, 0, 0] },
        keepsPlayer,
        { moveTarget: ['thrall_wings', 100, 0, 0] },
        keepsPlayer,
        ornaments,
        { removeTarget: 'player' },
        keepsPlayer,
      ],
    }),
    // OnLoadPostPass staggers the three lastattack values; a doattack while the horns or the wings attack is refused
    // (ChooseAttack). With only the wings, the run's SetTeamAttackCooldown puts it opposite the hands (formation + 180).
    replay('replay-turns', 75, {
      stategraphOnly: true,
      entities: [
        { ...player, position: [3, 0, 0] },
        mate('thrall_horns', [5, 0, 3], { target: 'player', stateTags: ['attack'] }),
        mate('thrall_wings_busy', [5, 0, -3], { target: 'player', stateTags: ['attack'] }),
        mate('thrall_wings', [5, 0, -3], { target: 'player' }),
      ],
      steps: [
        track('horns', 'thrall_horns'),
        track('wings', 'thrall_wings'),
        { instanceCall: 'OnLoadPostPass' },
        { target: 'player' },
        doattack(),
        { advance: 2 },
        forget('horns'),
        forget('wings'),
        track('wings', 'thrall_wings_busy'),
        doattack(),
        { advance: 2 },
        forget('wings'),
        track('wings', 'thrall_wings'),
        doattack(),
        { advance: 5 },
        animover,
        { advance: 3 },
      ],
    }),
    // Horns and wings on the other sides: the two formations swap.
    replay('replay-formation', 76, {
      stategraphOnly: true,
      entities: [
        { ...player, position: [7, 0, 0] },
        mate('thrall_horns', [9, 0, -4], { target: 'player' }),
        mate('thrall_wings', [9, 0, 4], { target: 'player' }),
      ],
      steps: [
        track('horns', 'thrall_horns'),
        track('wings', 'thrall_wings'),
        { advance: 1 },
        { target: 'player' },
        doattack(),
        { advance: 4 },
        animover,
        { advance: 3 },
      ],
    }),
    // The horns has devoured the player, which the hands has never targeted: GetTarget and IsTarget answer the devoured
    // player, so the waiting hands goes to and faces it.
    replay('replay-devoured', 77, {
      locations: { spawnpoint: [0, 0, 0] },
      entities: [
        { ...player, position: [6, 0, 0] },
        mate('thrall_horns', [6, 0, 1], { devoured: 'player', lastattack: 1 }),
      ],
      steps: [
        track('horns', 'thrall_horns'),
        { advance: 26 },
        // Spawning retargets nothing (RetargetFn) and stamps its lastattack. Targeting the player too, off cooldown, the
        // horns' turn comes first: it attacked earlier, and IsTheirTurnToAttack reads its devoured player.
        { goToState: 'spawn' },
        { target: 'player' },
        { advance: 68 },
        animover,
        { advance: 20 },
      ],
    }),
    // The horns devours the hands' target out of its range: RetargetFn waits instead of taking the nearer player, and
    // does so again for the last target once it has been dropped. With the target spat out and gone it takes the player.
    replay('replay-devoured-retarget', 78, {
      stategraphOnly: true,
      players: [{ position: [5, 0, 0] }],
      entities: [
        { ...player, position: [15, 0, 0] },
        { id: 'pig', position: [6, 0, 0], tags: ['_combat'] },
        mate('thrall_horns', [15, 0, 1], { devoured: 'player' }),
      ],
      steps: [
        track('horns', 'thrall_horns'),
        { target: 'player' },
        { advance: 60 },
        { target: 'pig' },
        { advance: 90 },
        { removeTarget: 'pig' },
        forget('horns'),
        { advance: 90 },
      ],
    }),
    // onfallinvoid over the void: abyss_fall has no fallinvoid clip, so DoVoidFall hides it at once; on_void_arrive
    // drops it with hit (AddVoidFallStates' voiddrop), and animqueueover idles.
    replay('replay-voidfall', 79, {
      stategraphOnly: true,
      drownable: { ShouldFallInVoid: true, OnFallInVoid: 'nil', VoidArrive: 'nil' },
      spawnStubs: ['fallingswish_clouds', 'fallingswish_lines', 'fallingswish_clouds_fast'],
      steps: [
        { advance: 1 },
        { event: 'onfallinvoid', data: {} },
        { advance: 2 },
        { event: 'on_void_arrive' },
        { advance: 16 },
        { animationDone: 'animqueueover' },
        { advance: 2 },
      ],
    }),
  ],
  typeImports: [
    ['PrefabInstance', '../prefabInstance'],
    ['ShadowThrallHandsInstance', '../shadowthrall_hands'],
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
  // The flame and fabric FX play the wings bank; the hands' own clips come from the hands bank.
  const isFx = play => play.within === 'CreateFlameFx' || play.within === 'CreateFabricFx';
  const catalog = clipCatalog({
    plays: snapshot.clipPlays.filter(play => !isFx(play)),
    bankClips: bankClipTable,
    facings: facings(client),
  });
  const fxCatalog = clipCatalog({
    plays: snapshot.clipPlays.filter(isFx),
    bankClips: new Map([...wingClips()].filter(([name]) => name === 'fx_flame' || name === 'fx_fabric')),
    facings: facings(client, 2),
  });
  const children = [2, 3, 4].map(entity => ({
    clip: args(client, 'AnimState', 'PlayAnimation', { entity })[0],
    symbol: args(client, 'Follower', 'FollowSymbol', { entity })[1],
    lightOverrides: ops(client, 'AnimState', 'SetSymbolLightOverride', { entity }).map(op => op.args),
  }));
  const frames = name =>
    ['client', 'master', 'master-2'].flatMap(scenario =>
      [2, 3, 4]
        .filter(entity => args(recordings[scenario], 'AnimState', 'PlayAnimation', { entity })[0] === name)
        .map(entity => args(recordings[scenario], 'AnimState', 'SetFrame', { entity })[0]),
    );
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(
    op => op.args[0] === 'shadowthrall_hands',
  ).args[1];
  const calls = (name, target, method) => replayOps(replay(name), target, 'call', method).map(op => op.args);
  const returns = (name, method) =>
    replay(name)
      .replay.operations.filter(op => op.kind === 'return' && op.name === method)
      .map(op => op.args[0]);
  const targetCalls = (name, target, method) =>
    replay(name)
      .replay.operations.filter(op => op.target === target && op.name === method)
      .map(op => op.args);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'shadow_thrall_hands bank and build, four-faced, idle loops from the constructor': [
      bank === 'shadow_thrall_hands' && build === 'shadow_thrall_hands',
      facings(client) === 4,
      same(args(client, 'AnimState', 'PlayAnimation'), ['idle', true]),
      same(animAssets(client).map(archiveName), ['shadow_thrall_hands.zip', 'shadow_thrall_wings.zip']),
    ],
    // AddVoidFallStates' default voiddrop (sleep_loop, sleep_pst) and its table form (v) are not taken: the hands
    // pass voiddrop = "hit".
    'only AddVoidFallStates branches the hands do not take play outside the bank': [
      Object.keys(catalog.clipsNotInBank).sort().join() === 'sleep_loop,sleep_pst',
      catalog.dynamicClips.every(clip => clip.expression === 'v'),
      Object.keys(fxCatalog.clipsNotInBank).length === 0,
    ],
    'flame and two fabric FX following their symbols, at a random frame': [
      same(
        children.map(child => [child.clip, child.symbol]),
        [
          ['fx_flame', 'fx_flame_swap'],
          ['fx_fabric', 'fx_fabric_swap1'],
          ['fx_fabric', 'fx_fabric_swap2'],
        ],
      ),
      frames('fx_flame').every(frame => frame >= 1 && frame <= animationFrames.fx_flame),
      frames('fx_fabric').every(frame => frame >= 1 && frame <= animationFrames.fx_fabric),
      new Set(frames('fx_fabric')).size > 1,
      facings(client, 2) === 1,
    ],
    'SGshadowthrall_hands from idle and shadowthrall_hands_brain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGshadowthrall_hands',
      graph.initialState === 'idle',
      args(master, 'inst', 'SetBrain')[0] === 'brains/shadowthrall_hands_brain.lua',
    ],
    'SHADOWTHRALL_HANDS_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.SHADOWTHRALL_HANDS_HEALTH,
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.SHADOWTHRALL_HANDS_DAMAGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.SHADOWTHRALL_HANDS_ATTACK_PERIOD,
      args(master, 'components.combat', 'SetRange')[0] === values.SHADOWTHRALL_HANDS_ATTACK_RANGE,
      args(master, 'components.planardamage', 'SetBaseDamage')[0] === values.SHADOWTHRALL_HANDS_PLANAR_DAMAGE,
      retargetPeriod === 3 && retarget.name === 'RetargetFn',
      written(master, 'components.locomotor', 'walkspeed') === values.SHADOWTHRALL_HANDS_WALKSPEED,
      written(master, 'components.locomotor', 'runspeed') === values.SHADOWTHRALL_HANDS_RUNSPEED,
      written(master, 'components.sanityaura', 'aura') === -values.SANITYAURA_MED,
    ],
    'the run loops four times, hits once a loop and stops, or stops, walks or dies out of it': [
      entered(replay('run')).join() === 'idle,walk_start,run_start,run,run,run,run,run_stop,idle',
      calls('run', 'components.combat', 'DoAttack').length === 4,
      entered(replay('run-stop')).join() === 'idle,run_start,run,run_stop,run_start,run,run_stop,idle',
      calls('run-stop', 'components.combat', 'DoAttack').length === 0,
      entered(replay('run-walk')).join() === 'idle,walk_start,run_start,run,walk_start,walk,walk,walk_stop,idle',
      entered(replay('run-death')).join() === 'idle,walk_start,run_start,run,death',
      entered(replay('run-start-death')).join() === 'idle,run_start,death',
    ],
    'hit, spawn, death and void fall transitions': [
      entered(replay('attacked')).join() === 'idle,hit,idle',
      entered(replay('attacked-doattack')).join() === 'idle,hit,run_start',
      entered(replay('attacked-refused')).join() === 'idle,hit,idle',
      entered(replay('spawn')).join() === 'idle,spawndelay,spawn,idle',
      entered(replay('spawndelay-death')).join() === 'idle,spawndelay,death',
      entered(replay('death')).join() === 'idle,death',
      entered(replay('voidfall')).join() === 'idle,abyss_fall,abyss_drop,idle',
      plays(replay('voidfall')).includes('Play hit'),
    ],
    'team: suggested target, turns, one loop when it hits, formation and shared cooldown': [
      entered(replay('team')).slice(0, 5).join() === 'idle,run_start,run,run_stop,idle',
      targetCalls('team', 'target.thrall_horns.combat', 'SuggestTarget').length === 1,
      targetCalls('team', 'target.thrall_horns.combat', 'OverrideCooldown').length >= 1,
      entered(replay('turns')).filter(name => name === 'run_start').length === 1,
      same(returns('team', 'SetKeepTargetFunction'), [true, true, true, false, false]),
      same(returns('team', 'GetWintersFeastOrnaments'), [{ kind: 'nil' }]),
      same(returns('death', 'GetWintersFeastOrnaments'), [{ basic: 1, special: 'winter_ornament_shadowthralls' }]),
    ],
    // RetargetFn at ticks 45 and 135 waits for the player the horns devours; at 225 it takes the scenario's player.
    'a target the horns devours is waited for': [
      same(
        replay('devoured-retarget')
          .replay.operations.filter(op => op.kind === 'functionCall' && op.function?.name === 'RetargetFn')
          .map(op => op.returns.filter(value => value?.kind !== 'nil').length),
        [0, 0, 1],
      ),
      entered(replay('devoured')).join() === 'idle,spawn,idle',
    ],
    'the chase retargets the player and the brain wanders home': [
      // The scenario player is entity 1, so the hands is entity 2.
      replay('chase').replay.operations.some(
        op => op.entity === 2 && op.target === 'components.combat' && op.name === 'SetTarget',
      ),
      replay('chase').replay.operations.some(op => op.entity === 2 && op.target === 'sg' && op.name === 'run'),
      entered(replay('wander')).includes('walk_stop'),
    ],
    'a shadow-aligned player sees the allegiance name': [
      ops(client, 'inst', 'displaynamefn', { kind: 'return' })[0]?.args[0] === 'SHADOWTHRALL_HANDS_ALLEGIANCE',
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported shadowthrall_hands configuration: ${failed.join('; ')}`);
  }
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  return {
    prefab: snapshot.prefab,
    bank,
    build,
    archives: animAssets(client).map(archiveName),
    facings: facings(client),
    ...catalog,
    clipSeconds: clipSeconds(new Map([...bankClipTable].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    symbolLightOverrides: ops(client, 'AnimState', 'SetSymbolLightOverride').map(op => op.args),
    fx: {
      bank: args(client, 'AnimState', 'SetBank', { entity: 2 })[0],
      build: args(client, 'AnimState', 'SetBuild', { entity: 2 })[0],
      clips: fxCatalog.clips,
      children,
    },
    tags: tags(client),
    physics: {
      radiusOverride: args(client, 'inst', 'SetPhysicsRadiusOverride')[0],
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
    sanityAura: written(master, 'components.sanityaura', 'aura'),
    walkspeed: values.SHADOWTHRALL_HANDS_WALKSPEED,
    runspeed: values.SHADOWTHRALL_HANDS_RUNSPEED,
    health: values.SHADOWTHRALL_HANDS_HEALTH,
    nofadeout: written(master, 'components.health', 'nofadeout'),
    combat: {
      damage: values.SHADOWTHRALL_HANDS_DAMAGE,
      attackPeriod: values.SHADOWTHRALL_HANDS_ATTACK_PERIOD,
      range: values.SHADOWTHRALL_HANDS_ATTACK_RANGE,
      retargetPeriod,
      forcefacing: written(master, 'components.combat', 'forcefacing'),
      hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    },
    planarDamage: values.SHADOWTHRALL_HANDS_PLANAR_DAMAGE,
    aggroRange: values.SHADOWTHRALL_AGGRO_RANGE,
    deaggroRange: values.SHADOWTHRALL_DEAGGRO_RANGE,
    lootTable: loot,
    lootdropper: {
      ySpeed: written(master, 'components.lootdropper', 'y_speed'),
      ySpeedVariance: written(master, 'components.lootdropper', 'y_speed_variance'),
      spawnLootInsidePrefab: written(master, 'components.lootdropper', 'spawn_loot_inside_prefab'),
    },
    displayNameKey: ops(client, 'inst', 'displaynamefn', { kind: 'return' })[0].args[0],
    brainConstants: snapshot.declarations.brainConstants['brains/shadowthrall_hands_brain.lua'],
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      RetargetFn: { parameters: [instance], returnType: 'CombatInst | undefined' },
      KeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      OnLoadPostPass: inst,
      DisplayNameFn: { parameters: [instance], returnType: 'string | undefined' },
      GetWintersFeastOrnaments: {
        parameters: [instance],
        returnType: '{ readonly basic: number; readonly special: string } | undefined',
      },
      CreateFlameFx: { parameters: [], returnType: 'PrefabInstance' },
      CreateFabricFx: { parameters: [], returnType: 'PrefabInstance' },
      OnColourChanged: { parameters: [instance, 'number', 'number', 'number', 'number'], returnType: 'void' },
    },
  });
}

export default { prefab: 'shadowthrall_hands', profile, config, signatures };
