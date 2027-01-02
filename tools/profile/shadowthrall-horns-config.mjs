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

// The signatures take the horns' own instance, which keeps its components and stategraph typed.
const instance = 'ShadowThrallHornsInstance';
const clips = () => bankClips('anim/shadow_thrall_horns.zip', 'shadow_thrall_horns');
const wingClips = () => bankClips('anim/shadow_thrall_wings.zip', 'shadow_thrall_wings');
// CreateFlameFx and CreateFabricFx start their loop at math.random(GetCurrentAnimationNumFrames()).
const animationFrames = Object.fromEntries(
  ['fx_flame', 'fx_fabric'].map(name => [name, wingClips().get(name).entries[0].frames]),
);

const tuning = [
  'SHADOWTHRALL_HORNS_WALKSPEED',
  'SHADOWTHRALL_HORNS_HEALTH',
  'SHADOWTHRALL_HORNS_DAMAGE',
  'SHADOWTHRALL_HORNS_PLANAR_DAMAGE',
  'SHADOWTHRALL_HORNS_ATTACK_PERIOD',
  'SHADOWTHRALL_HORNS_ATTACK_RANGE',
  'SHADOWTHRALL_HORNS_FACEPLANT_RADIUS',
  'SHADOWTHRALL_HORNS_DEVOUR_RADIUS',
  'SHADOWTHRALL_HORNS_BISHIBASHI_RANGE',
  'SHADOWTHRALL_HORNS_BISHIBASHI_WIDTH',
  'SHADOWTHRALL_AGGRO_RANGE',
  'SHADOWTHRALL_DEAGGRO_RANGE',
  'SANITYAURA_MED',
];
// Components the recorder does not list, with the methods shadowthrall_horns.lua calls.
const componentMethods = { colouraddersync: ['SetColourChangedFn'], planarentity: [], combat: ['CalcDamage'] };
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'shadowthrall_horns',
  master: true,
  seed,
  tuning,
  componentMethods,
  animationFrames,
  stategraph: true,
  ...options,
});
// combat: combat.lua on the player, whose noimpactsound DoAOESlap saves and restores.
const player = {
  id: 'player',
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
  combat: {},
};
const replay = (name, seed, { declarations, players = [], setup, drownable = {}, spawnStubs, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    players,
    ...(setup ? { steps: setup } : {}),
    // entitytracker.lua itself answers GetEntity for the hands and wings teammates.
    sourceComponents: ['entitytracker'],
    // DoChew's combat:CalcDamage answers SHADOWTHRALL_HORNS_DAMAGE; combat.lua's second return, the planar spdamage
    // table SpDamageUtil collects from planardamage, is not modelled and reaches GetAttacked as nil.
    queries: { drownable: { GetFallingReason: 'nil', ...drownable }, combat: { CalcDamage: 20 } },
    ...(spawnStubs ? { spawnStubs } : {}),
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      // combat:SetRange(SHADOWTHRALL_HORNS_ATTACK_RANGE) sets the hit range too.
      hitRange: 6,
      // RetargetFn, KeepTargetFn and the brain measure targets with entityscript.lua's own queries.
      targetDistance: true,
      // DoAOEWork reads work_action.id and collects its work tags with pairs().
      actionIds: true,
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

const profile = {
  file: 'prefabs/shadowthrall_horns.lua',
  scenes: standardScenes('shadowthrall_horns', {
    // Without one it is not in AllPlayers, where they look for their targets.
    attackerUserid: 'KU_attacker',
    chains: ['combat'],
    prefabFiles: [
      'prefabs/fx.lua',
      'prefabs/shadowthrall_horns.lua',
      'prefabs/voidcloth.lua',
      'prefabs/horrorfuel.lua',
      'prefabs/nightmarefuel.lua',
    ],
    animations: {
      planar_resist_fx: ['planar_resist_fx.zip'],
      shadow_thrall_horns: ['shadow_thrall_horns.zip'],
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
  // STRINGS.NAMES key it names (strings.lua: SHADOWTHRALL_HORNS_ALLEGIANCE = "Rasp").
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
    // shadowthrall_horns_brain.lua uses Leash without requiring it.
    'behaviours/leash',
  ],
  brainConstants: { 'brains/shadowthrall_horns_brain.lua': ['WANDER_DIST', 'FORMATION_DIST'] },
  replayAnimationSeconds: () => clipSeconds(clips(), 'shadowthrall_horns'),
  scenarios: [
    // The client creates the flame and four fabric FX; DisplayNameFn names a shadow-aligned player's thrall "Rasp";
    // colouradder's colour reaches the five FX through OnColourChanged.
    {
      name: 'client',
      prefab: 'shadowthrall_horns',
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
    // Animation completion follows the bank frame counts (idle 41, appear 78, death 58, hit 15, jump 39, jump_pst 20,
    // spit 74, slap 60, walk_loop 23, walk_pst 17). An animover pushed at tick T reaches the graph at T + 1.
    // No target: idle loops and the brain wanders around the spawn point.
    // Wander waits 2.5 s, then walks: walk_start, walk with its decel at frame 6 and accel at 10, a new walk on the
    // timeout (walk_loop's length), and walk_stop when Wander waits again.
    replay('replay-wander', 60, {
      declarations: true,
      locations: { spawnpoint: [0, 0, 0] },
      steps: [
        { advance: 41 },
        { animationDone: 'animover' },
        // walk_stop at tick 184; walk_pst (17 frames) ends at 201.
        { advance: 160 },
        { animationDone: 'animover' },
        { advance: 20 },
      ],
    }),
    // doattack with a target within 4: slap, eight-faced and snapped to 45 degrees; hits at frames 14, 20, 32, 36, 42.
    replay('replay-slap', 61, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 1] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 60 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // doattack with a target 7 away: jump, tracked until frame 6, launched at 9, lands at 29-30, then jump_pst.
    replay('replay-jump', 62, {
      stategraphOnly: true,
      entities: [{ ...player, position: [7, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 20 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // attacked: OnAttacked targets the attacker; hit can be interrupted from frame 7 and is not busy from 10.
    replay('replay-attacked', 63, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [{ advance: 1 }, attacked(), { advance: 15 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // doattack during hit waits in statemem and ChooseAttack runs at frame 10.
    replay('replay-attacked-doattack', 64, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 3 },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 12 },
      ],
    }),
    // spawndelay hides it for the delay, spawn faceplants at frames 47-48 and idles after the clip.
    // DoAOEWork destroys the CHOP workable tree and skips the DIG workable stump (not in COLLAPSIBLE_TAGS).
    replay('replay-spawn', 65, {
      stategraphOnly: true,
      entities: [
        { ...player, position: [2, 0, 0] },
        { id: 'tree', position: [0, 0, 1], tags: ['CHOP_workable'], workable: 'CHOP' },
        { id: 'stump', position: [1, 0, 1], tags: ['DIG_workable'], workable: 'DIG' },
        // A campfire's workable, whose GetWorkAction is nil (NPC_workable).
        { id: 'campfire', position: [-1, 0, 0], tags: ['NPC_workable'], workable: 'none' },
      ],
      steps: [
        { goToState: 'spawndelay', data: 0.5 },
        { advance: 16 },
        { advance: 78 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // death: colliders go at frame 9, loot at 44, removed after the clip. Without hands and wings its loot adds the
    // shadow thralls ornament (GetWintersFeastOrnaments).
    replay('replay-death', 66, {
      stategraphOnly: true,
      steps: [
        { callback: 'lootdropper.GetWintersFeastOrnaments', capture: true },
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 58 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A player 10 units away: RetargetFn finds it, ChaseAndAttack walks and ForceAttack pushes doattack after 1 s.
    replay('replay-chase', 67, {
      locations: { spawnpoint: [0, 0, 0] },
      players: [{ position: [10, 0, 0] }],
      steps: [
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 60 },
        { animationDone: 'animover' },
        { advance: 30 },
      ],
    }),
    // Hands and wings tracked: OnLoadPostPass staggers the team's lastattack, the new target is suggested to both,
    // IsMyTurnToAttack waits while a teammate attacked first (Leash to the target, FaceEntity), and the slap's
    // SetTeamAttackCooldown sets the formation of all three and the teammates' cooldown and target.
    replay('replay-team', 69, {
      locations: { spawnpoint: [0, 0, 0] },
      entities: [
        { ...player, position: [3, 0, 0] },
        {
          id: 'thrall_hands',
          position: [-2, 0, 4],
          tags: ['_combat'],
          teammate: { target: 'player', cooldown: 0.5, lastattack: 1 },
        },
        { id: 'thrall_wings', position: [-2, 0, -4], tags: ['_combat'], teammate: { target: 'player', cooldown: 2 } },
      ],
      steps: [
        { componentCall: ['entitytracker', 'TrackEntity', 'hands', 'thrall_hands'] },
        { componentCall: ['entitytracker', 'TrackEntity', 'wings', 'thrall_wings'] },
        { target: 'player' },
        { advance: 60 },
        { animationDone: 'animover' },
        { advance: 60 },
        { animationDone: 'animover' },
        { advance: 4 },
        { animationDone: 'animover' },
        { advance: 120 },
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
        { moveTarget: ['player', 50, 0, 0] },
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
        { moveTarget: ['thrall_hands', 100, 0, 0] },
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
        { moveTarget: ['thrall_wings', 100, 0, 0] },
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
        { callback: 'lootdropper.GetWintersFeastOrnaments', capture: true },
        { removeTarget: 'player' },
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
      ],
    }),
    // A jump that lands on the player: DoAOEAttack devours it, spit chews at frames 22-58 and spits it out at 58.
    replay('replay-devour', 70, {
      stategraphOnly: true,
      entities: [{ ...player, position: [7, 0, 0], devourable: true }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 20 },
        { moveTarget: ['player', 1, 0, 0] },
        { advance: 19 },
        { animationDone: 'animover' },
        { advance: 74 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // Death after the devouring landing: jump's onexit spits the player out and resets the team target.
    replay('replay-devour-death', 71, {
      stategraphOnly: true,
      entities: [{ ...player, position: [7, 0, 0], devourable: true }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 20 },
        { moveTarget: ['player', 1, 0, 0] },
        { advance: 12 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 2 },
      ],
    }),
    // Hands and wings tracked: OnLoadPostPass staggers the three lastattack values; a doattack while the hands or the wings
    // attack is refused (ChooseAttack). With only a wings teammate that is not attacking, the slap's SetTeamAttackCooldown puts it opposite the
    // horns (formation + 180).
    replay('replay-hands', 73, {
      stategraphOnly: true,
      entities: [
        { ...player, position: [3, 0, 0] },
        {
          id: 'thrall_hands',
          position: [5, 0, 3],
          tags: ['_combat'],
          teammate: { target: 'player', stateTags: ['attack'] },
        },
        {
          id: 'thrall_wings_busy',
          position: [5, 0, -3],
          tags: ['_combat'],
          teammate: { target: 'player', stateTags: ['attack'] },
        },
        { id: 'thrall_wings', position: [5, 0, -3], tags: ['_combat'], teammate: { target: 'player' } },
      ],
      steps: [
        { componentCall: ['entitytracker', 'TrackEntity', 'hands', 'thrall_hands'] },
        { componentCall: ['entitytracker', 'TrackEntity', 'wings', 'thrall_wings'] },
        { instanceCall: 'OnLoadPostPass' },
        { target: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 2 },
        { componentCall: ['entitytracker', 'ForgetEntity', 'hands'] },
        { componentCall: ['entitytracker', 'ForgetEntity', 'wings'] },
        { componentCall: ['entitytracker', 'TrackEntity', 'wings', 'thrall_wings_busy'] },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 2 },
        { componentCall: ['entitytracker', 'ForgetEntity', 'wings'] },
        { componentCall: ['entitytracker', 'TrackEntity', 'wings', 'thrall_wings'] },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 16 },
      ],
    }),
    // Hands and wings on the other sides: the two formations swap. The jump onto the devoured player resets both
    // teammates' target when spit ends.
    replay('replay-team-devour', 74, {
      stategraphOnly: true,
      entities: [
        { ...player, position: [7, 0, 0], devourable: true },
        { id: 'thrall_hands', position: [9, 0, -4], tags: ['_combat'], teammate: { target: 'player' } },
        { id: 'thrall_wings', position: [9, 0, 4], tags: ['_combat'], teammate: { target: 'player' } },
      ],
      steps: [
        { componentCall: ['entitytracker', 'TrackEntity', 'hands', 'thrall_hands'] },
        { componentCall: ['entitytracker', 'TrackEntity', 'wings', 'thrall_wings'] },
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 20 },
        { moveTarget: ['player', 1, 0, 0] },
        { advance: 19 },
        { animationDone: 'animover' },
        { advance: 74 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // The jump's target removed while it tracks (frames 0-6): onupdate drops it and faces the last position.
    // jump_pst interrupted by death before frame 2 stops the motor in onexit.
    // Over the ocean (IsPassableAtPoint false) the frame 9 leap stops at its first step.
    replay('replay-jump-interrupt', 75, {
      stategraphOnly: true,
      entities: [{ ...player, position: [7, 0, 0] }],
      steps: [
        { ocean: true },
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 3 },
        { removeTarget: 'player' },
        { advance: 37 },
        { animationDone: 'animover' },
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 2 },
      ],
    }),
    // Death in spit's first tick: onexit stops the motor (still jumping) and spits the devoured player out.
    replay('replay-spit-interrupt', 77, {
      stategraphOnly: true,
      entities: [{ ...player, position: [7, 0, 0], devourable: true }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 20 },
        { moveTarget: ['player', 1, 0, 0] },
        { advance: 19 },
        { animationDone: 'animover' },
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 2 },
      ],
    }),
    // spawndelay left by death before its timeout: onexit shows it with its shadow.
    replay('replay-spawndelay-death', 76, {
      stategraphOnly: true,
      steps: [
        { goToState: 'spawndelay', data: 2 },
        { advance: 3 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 2 },
      ],
    }),
    // A second attacker while the player stays its target within range: OnAttacked keeps the player.
    replay('replay-attacked-keep', 72, {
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
    // onfallinvoid over the void: abyss_fall has no fallinvoid clip, so DoVoidFall hides it at once; on_void_arrive
    // drops it with hit (AddVoidFallStates' voiddrop), and animqueueover idles.
    replay('replay-voidfall', 68, {
      stategraphOnly: true,
      drownable: { ShouldFallInVoid: true, OnFallInVoid: 'nil', VoidArrive: 'nil' },
      spawnStubs: ['fallingswish_clouds', 'fallingswish_lines', 'fallingswish_clouds_fast'],
      steps: [
        { advance: 1 },
        { event: 'onfallinvoid', data: {} },
        { advance: 2 },
        { event: 'on_void_arrive' },
        { advance: 15 },
        { animationDone: 'animqueueover' },
        { advance: 2 },
      ],
    }),
  ],
  typeImports: [
    ['PrefabInstance', '../prefabInstance'],
    ['ShadowThrallHornsInstance', '../shadowthrall_horns'],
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
  // The flame and fabric FX play the wings bank; the horns' own clips come from the horns bank.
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
  const children = [2, 3, 4, 5, 6].map(entity => ({
    entity,
    clip: args(client, 'AnimState', 'PlayAnimation', { entity })[0],
    symbol: args(client, 'Follower', 'FollowSymbol', { entity })[1],
    lightOverrides: ops(client, 'AnimState', 'SetSymbolLightOverride', { entity }).map(op => op.args),
  }));
  const frames = name =>
    ['client', 'master', 'master-2'].flatMap(scenario =>
      [2, 3, 4, 5, 6]
        .filter(entity => args(recordings[scenario], 'AnimState', 'PlayAnimation', { entity })[0] === name)
        .map(entity => args(recordings[scenario], 'AnimState', 'SetFrame', { entity })[0]),
    );
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(
    op => op.args[0] === 'shadowthrall_horns',
  ).args[1];
  const transitionTicks = name =>
    replayOps(replay(name), 'sg', 'transition')
      .filter(op => op.name !== 'init')
      .map(op => [op.name, op.tick]);
  const calls = (name, target, method) => replayOps(replay(name), target, 'call', method).map(op => op.args);
  const returns = (name, method) =>
    replay(name)
      .replay.operations.filter(op => op.kind === 'return' && op.name === method)
      .map(op => op.args[0]);
  const targetCalls = (name, target, method) =>
    replay(name)
      .replay.operations.filter(op => op.target === target && op.name === method)
      .map(op => op.args);
  const notInBank = Object.keys(catalog.clipsNotInBank).sort().join();
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'shadow_thrall_horns bank and build, four-faced, idle loops from the constructor': [
      bank === 'shadow_thrall_horns' && build === 'shadow_thrall_horns',
      facings(client) === 4,
      JSON.stringify(args(client, 'AnimState', 'PlayAnimation')) === JSON.stringify(['idle', true]),
      JSON.stringify(animAssets(client).map(archiveName)) ===
        JSON.stringify(['shadow_thrall_horns.zip', 'shadow_thrall_wings.zip']),
    ],
    'slap plays eight-faced and every other clip four-faced': [
      catalog.clips.slap.facings.length === 8,
      ['idle', 'appear', 'death', 'hit', 'jump', 'jump_pst', 'spit', 'walk_loop', 'walk_pst'].every(
        name => catalog.clips[name].facings.length >= 4,
      ),
    ],
    // AddVoidFallStates' default voiddrop (sleep_loop, sleep_pst) and its table form (v) are not taken: the horns
    // pass voiddrop = "hit".
    'only AddVoidFallStates branches the horns do not take play outside the bank': [
      notInBank === 'sleep_loop,sleep_pst',
      catalog.dynamicClips.every(clip => clip.expression === 'v'),
      Object.keys(fxCatalog.clipsNotInBank).length === 0,
    ],
    'flame and four fabric FX following their symbols, at a random frame': [
      JSON.stringify(children.map(child => [child.clip, child.symbol])) ===
        JSON.stringify([
          ['fx_flame', 'fx_flame_swap'],
          ['fx_fabric', 'fx_fabric_swapRF'],
          ['fx_fabric', 'fx_fabric_swapRB'],
          ['fx_fabric', 'fx_fabric_swapLF'],
          ['fx_fabric', 'fx_fabric_swapLB'],
        ]),
      frames('fx_flame').every(frame => frame >= 1 && frame <= animationFrames.fx_flame),
      frames('fx_fabric').every(frame => frame >= 1 && frame <= animationFrames.fx_fabric),
      new Set(frames('fx_fabric')).size > 1,
      facings(client, 2) === 1,
    ],
    'SGshadowthrall_horns from idle and shadowthrall_horns_brain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGshadowthrall_horns',
      graph.initialState === 'idle',
      args(master, 'inst', 'SetBrain')[0] === 'brains/shadowthrall_horns_brain.lua',
    ],
    'SHADOWTHRALL_HORNS_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.SHADOWTHRALL_HORNS_HEALTH,
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.SHADOWTHRALL_HORNS_DAMAGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.SHADOWTHRALL_HORNS_ATTACK_PERIOD,
      args(master, 'components.combat', 'SetRange')[0] === values.SHADOWTHRALL_HORNS_ATTACK_RANGE,
      args(master, 'components.planardamage', 'SetBaseDamage')[0] === values.SHADOWTHRALL_HORNS_PLANAR_DAMAGE,
      retargetPeriod === 3 && retarget.name === 'RetargetFn',
      written(master, 'components.locomotor', 'walkspeed') === values.SHADOWTHRALL_HORNS_WALKSPEED,
      written(master, 'components.sanityaura', 'aura') === -values.SANITYAURA_MED,
    ],
    'idle, slap, jump, hit, spawn, death and void fall timings': [
      JSON.stringify(transitionTicks('slap')) ===
        JSON.stringify([
          ['idle', 0],
          ['slap', 2],
          ['idle', 62],
        ]),
      calls('slap', 'components.combat', 'DoAttack').length === 5,
      entered(replay('jump')).join() === 'idle,jump,jump_pst,idle',
      entered(replay('attacked')).join() === 'idle,hit,idle',
      entered(replay('attacked-doattack')).join() === 'idle,hit,slap',
      entered(replay('spawn')).join() === 'idle,spawndelay,spawn,idle',
      targetCalls('spawn', 'target.tree.workable', 'Destroy').length >= 1,
      targetCalls('spawn', 'target.campfire.workable', 'Destroy').length >= 1,
      targetCalls('spawn', 'target.stump.workable', 'Destroy').length === 0,
      entered(replay('death')).join() === 'idle,death',
      entered(replay('voidfall')).join() === 'idle,abyss_fall,abyss_drop,idle',
      plays(replay('voidfall')).includes('Play hit'),
    ],
    // Two frame 58 events share a time, and stategraph.lua's unstable sort now runs the spit-out before the last chew,
    // which then finds nobody to chew.
    'the devoured player is chewed four times and spat out': [
      entered(replay('devour')).join() === 'idle,jump,spit,idle',
      targetCalls('devour', 'target.player.combat', 'GetAttacked').length === 4,
      targetCalls('devour', 'target.player.sg.currentstate', 'HandleEvent').some(([name]) => name === 'spitout'),
      targetCalls('devour-death', 'target.player.sg.currentstate', 'HandleEvent').some(([name]) => name === 'spitout'),
    ],
    'team: suggested target, staggered turns, formation and shared cooldown': [
      targetCalls('team', 'target.thrall_hands.combat', 'SuggestTarget').length === 1,
      targetCalls('team', 'target.thrall_hands.combat', 'OverrideCooldown').length >= 1,
      JSON.stringify(returns('team', 'SetKeepTargetFunction')) === JSON.stringify([true, true, true, false, false]),
      JSON.stringify(returns('team', 'GetWintersFeastOrnaments')) === JSON.stringify([{ kind: 'nil' }]),
      JSON.stringify(returns('death', 'GetWintersFeastOrnaments')) ===
        JSON.stringify([{ basic: 1, special: 'winter_ornament_shadowthralls' }]),
    ],
    'the chase retargets the player and the brain wanders home': [
      // The scenario player is entity 1, so the horns is entity 2.
      replay('chase').replay.operations.some(
        op => op.entity === 2 && op.target === 'components.combat' && op.name === 'SetTarget',
      ),
      replay('chase').replay.operations.some(op => op.entity === 2 && op.target === 'sg' && op.name === 'jump'),
      entered(replay('wander')).includes('walk_stop'),
    ],
    'a shadow-aligned player sees the allegiance name': [
      ops(client, 'inst', 'displaynamefn', { kind: 'return' })[0]?.args[0] === 'SHADOWTHRALL_HORNS_ALLEGIANCE',
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported shadowthrall_horns configuration: ${failed.join('; ')}`);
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
      children: children.map(({ clip, symbol, lightOverrides }) => ({ clip, symbol, lightOverrides })),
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
    walkspeed: values.SHADOWTHRALL_HORNS_WALKSPEED,
    health: values.SHADOWTHRALL_HORNS_HEALTH,
    nofadeout: written(master, 'components.health', 'nofadeout'),
    combat: {
      damage: values.SHADOWTHRALL_HORNS_DAMAGE,
      attackPeriod: values.SHADOWTHRALL_HORNS_ATTACK_PERIOD,
      range: values.SHADOWTHRALL_HORNS_ATTACK_RANGE,
      retargetPeriod,
      forcefacing: written(master, 'components.combat', 'forcefacing'),
      hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    },
    planarDamage: values.SHADOWTHRALL_HORNS_PLANAR_DAMAGE,
    aggroRange: values.SHADOWTHRALL_AGGRO_RANGE,
    deaggroRange: values.SHADOWTHRALL_DEAGGRO_RANGE,
    faceplantRadius: values.SHADOWTHRALL_HORNS_FACEPLANT_RADIUS,
    devourRadius: values.SHADOWTHRALL_HORNS_DEVOUR_RADIUS,
    slapBeam: { length: values.SHADOWTHRALL_HORNS_BISHIBASHI_RANGE, width: values.SHADOWTHRALL_HORNS_BISHIBASHI_WIDTH },
    lootTable: loot,
    lootdropper: {
      ySpeed: written(master, 'components.lootdropper', 'y_speed'),
      ySpeedVariance: written(master, 'components.lootdropper', 'y_speed_variance'),
      spawnLootInsidePrefab: written(master, 'components.lootdropper', 'spawn_loot_inside_prefab'),
    },
    displayNameKey: ops(client, 'inst', 'displaynamefn', { kind: 'return' })[0].args[0],
    brainConstants: snapshot.declarations.brainConstants['brains/shadowthrall_horns_brain.lua'],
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

export default { prefab: 'shadowthrall_horns', profile, config, signatures };
