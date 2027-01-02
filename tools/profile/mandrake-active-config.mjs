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

const instance = 'MandrakeActiveInstance';
/** Each clip's seconds in the mirrored mandrake bank. */
const seconds = () => clipSeconds(bankClips('anim/mandrake.zip', 'mandrake'), 'mandrake');
const tuning = [
  'PLANTMOB_BURNTIME_MULT',
  'PLANTMOB_FIRE_DAMAGE_SCALE',
  'MANDRAKE_SLEEP_RANGE',
  'MANDRAKE_SLEEP_TIME',
  'HAUNT_PANIC_TIME_SMALL',
];
// taskHandles: StopFindLeaderTask and replant read the task inst:DoPeriodicTask returned, and Cancel is recorded.
const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  stategraph: true,
  taskHandles: true,
  tuning,
  ...options,
});
/** A MasterSim replay on open ground at tick 90, with math.random() fixed at .5 and no leader unless given. */
const replay = (name, seed, { declarations, setup, queries, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    ...(setup ? { steps: setup } : {}),
    state: { isday: false, isnight: true },
    queries: { freezable: { IsFrozen: false, IsThawing: false }, burnable: { IsBurning: false }, ...queries },
    spawnStubs: ['electrocute_fx'],
    replay: {
      world: true,
      random: 0.5,
      startTick: 90,
      // brains/mandrakebrain.lua builds FaceEntity without requiring behaviours/faceentity.lua; in the game another
      // brain has defined the global first.
      requires: ['componentutil', 'physics', 'behaviours/faceentity'],
      entities: [],
      ...options,
    },
  });

/**
 * prefabs/mandrake_active.lua fn. The client returns at the pristine boundary. The MasterSim scenarios run the
 * leader-finding task and its follow listeners, onpicked by day and by night, the startday replant (planted at once,
 * and blocked until the death timer runs out), ondeath and oncooked. mandrake_inactive.lua and mandrake_planted.lua
 * build the prefabs those callbacks spawn.
 */
const profile = {
  file: 'prefabs/mandrake_active.lua',
  scenes: standardScenes('mandrake_active', {
    // It follows the closest of AllPlayers.
    attackerUserid: 'KU_attacker',
    attackerComponents: ['leader'],
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: ['prefabs/mandrake_active.lua', 'prefabs/mandrake_inactive.lua', 'prefabs/mandrake_planted.lua'],
    animations: { mandrake: ['mandrake.zip'] },
    extraModules: ['components/lootdropper', 'behaviours/follow', 'behaviours/faceentity', 'behaviours/wander'],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'physics'],
  prefabFiles: ['prefabs/mandrake_inactive.lua', 'prefabs/mandrake_planted.lua'],
  stubs: {
    // simutil.lua FindClosestPlayerToInst walks AllPlayers: none unless a scenario gives players. A forest has an
    // ocean, so physics.lua TryTeleportToLaunchPos teleports the launched cooked mandrake without a tile query.
    // componentutil.lua:7-20 IsEntityDead / IsEntityDeadOrGhost, which the player query calls; the module itself
    // needs STRINGS at load.
    mandrake_globals: `AllPlayers = AllPlayers or {} TheWorld.has_ocean = true
      function IsEntityDead(inst, require_health)
        local health = inst.replica.health
        if health == nil then return require_health == true end
        return health:IsDead()
      end
      function IsEntityDeadOrGhost(inst, require_health)
        if inst:HasTag("playerghost") then return true end
        return IsEntityDead(inst, require_health)
      end`,
  },
  replayAnimationSeconds: seconds,
  // brains/mandrakebrain.lua: Follow's distances.
  brainConstants: ['MIN_FOLLOW_DIST', 'TARGET_FOLLOW_DIST', 'MAX_FOLLOW_DIST'],
  // prefabs/mandrake_active.lua: replant's retries before CheckDay.
  prefabConstants: ['DEATH_TIMER'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      state: { isday: false },
      steps: [
        // The constructor's StartFindLeaderTask: FindNewLeader finds no player.
        { periodic: true },
        // follower.lua pushes startfollowing / stopfollowing: the task stops, then starts again.
        { event: ['startfollowing', {}] },
        { event: ['stopfollowing', {}] },
        // mandrake_planted.lua's onpicked by night: picked, then CheckDay 26 frames later leaves it alive.
        { call: ['onpicked'] },
        { task: true },
      ],
    }),
    // FindNewLeader: a living player within 5 becomes the leader.
    master('master-leader', 48, { players: [{ position: [3, 0, 0] }], steps: [{ periodic: true }] }),
    // By day CheckDay kills it; frozen, it is unfrozen first for the freeze fx.
    master('master-day-frozen', 49, {
      state: { isday: true },
      queries: { freezable: { IsFrozen: true } },
      steps: [{ call: ['onpicked'] }, { task: true }],
    }),
    // By day CheckDay kills it.
    master('master-day', 43, {
      state: { isday: true },
      queries: { freezable: { IsFrozen: false } },
      steps: [{ call: ['onpicked'] }, { task: true }],
    }),
    // startday: replant spawns mandrake_planted at its position and removes itself.
    master('master-replant', 44, {
      state: { isday: true },
      queries: { freezable: { IsFrozen: false }, burnable: { IsBurning: false } },
      steps: [{ watch: ['startday'] }],
    }),
    // Burning at dawn: replant retries every second until retries pass DEATH_TIMER, then CheckDay kills it.
    master('master-replant-burning', 45, {
      state: { isday: true },
      queries: { freezable: { IsFrozen: false }, burnable: { IsBurning: true } },
      steps: [{ watch: ['startday'] }, { task: true }, { task: true }, { task: true }, { task: true }, { task: true }],
    }),
    // SGMandrake death's animover: ondeath turns it into the inactive mandrake at the death clip's end.
    // GetCurrentAnimationLength: the death clip the spawned mandrake plays, from the mirrored bank.
    master('master-death', 46, { animationLength: seconds().death, steps: [{ call: ['ondeath'] }] }),
    // SGMandrake death's timeout while burning: oncooked launches a cooked mandrake that puts the area to sleep.
    // Half a second later the cooked mandrake runs doareasleep. It is no player, so a player in range yawns; a rider's
    // mount gets ridersleep; then a sleeper, a creature with only grogginess and one with neither.
    master('master-cooked', 47, {
      findEntities: [
        { tags: ['player'] },
        { tags: ['sleeper'], mount: true, sleeper: true },
        { tags: ['sleeper'], sleeper: true },
        { tags: ['sleeper'], grogginess: true },
        { tags: ['sleeper'] },
      ],
      steps: [{ call: ['oncooked'] }, { spawnedTask: 'cookedmandrake' }],
    }),
    // The idle loop restarts on animover; Wander walks; the graph and brain declarations come from this replay.
    // Frame counts in the mirrored mandrake bank: idle_loop 26, picked 27, plant 41, hit 21, death 42, walk_pre 3,
    // walk_loop 8, walk_pst 2, frozen 3, shock_loop 6, shock_pst 5. An animover pushed at tick T reaches the graph at
    // T + 1, as SGManager queues events.
    replay('replay-idle', 60, {
      declarations: true,
      steps: [{ advance: 26 }, { animationDone: 'animover' }, { advance: 40 }],
    }),
    // No leader for long enough that Wander picks a direction: walk_pre, the looping walk with its footsteps, walk_pst.
    replay('replay-wander', 61, {
      steps: [
        { advance: 120 },
        { animationDone: 'animover' },
        { advance: 8 },
        { animationDone: 'animover' },
        { advance: 120 },
      ],
    }),
    // mandrake_planted.lua's onpicked sends it to picked (the pop at frame 10); its animover enters idle without the
    // item tag.
    replay('replay-picked', 62, {
      steps: [{ goToState: 'picked' }, { advance: 27 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // plant, then ground's looping clip on animover; item plays object.
    replay('replay-plant', 63, {
      steps: [
        { goToState: 'plant' },
        { advance: 41 },
        { animationDone: 'animover' },
        { advance: 2 },
        { goToState: 'item' },
        { advance: 2 },
      ],
    }),
    // attacked enters hit and plays the hit sound twice (the handler's and hit.onenter's); animover returns to idle.
    replay('replay-hit', 64, {
      steps: [
        { event: 'attacked', data: { damage: 5 } },
        { advance: 21 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // death: the death sound, no facing and the death clip; its animover runs ondeath.
    replay('replay-death', 65, {
      animationLength: seconds().death,
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 42 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // death while burning: Extinguish and a 21-frame timeout, which runs oncooked before the animover.
    replay('replay-death-burning', 66, {
      burning: true,
      steps: [{ event: 'death', data: { cause: 'fire' } }, { advance: 24 }],
    }),
    // A leader 10 units away, beyond MAX_FOLLOW_DIST: Follow walks to it. The leader leaves: the walk ends.
    replay('replay-follow', 67, {
      leader: 'player',
      entities: [{ id: 'player', position: [10, 0, 0], tags: ['player'] }],
      steps: [
        { advance: 4 },
        { animationDone: 'animover' },
        { advance: 15 },
        { removeTarget: 'player' },
        { advance: 8 },
        { animationDone: 'animqueueover' },
        { advance: 2 },
      ],
    }),
    // A leader 5 units away, inside MAX_FOLLOW_DIST: FaceEntity holds it while KeepFaceTargetFn sees the leader.
    replay('replay-face', 68, {
      leader: 'player',
      entities: [{ id: 'player', position: [5, 0, 0], tags: ['player'] }],
      steps: [{ advance: 20 }, { removeTarget: 'player' }, { advance: 20 }],
    }),
    // freezable's freeze enters frozen; unfreeze leaves it.
    replay('replay-freeze', 69, {
      queries: { freezable: { IsFrozen: true, IsThawing: false } },
      steps: [{ event: 'freeze' }, { advance: 3 }, { event: 'unfreeze' }, { advance: 3 }],
    }),
    // freeze, then onthaw: the looping frozen_loop_pst with its thaw sound; unfreeze leaves thaw for hit.
    replay('replay-thaw', 71, {
      queries: { freezable: { IsFrozen: true, IsThawing: true } },
      steps: [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 6 },
        { event: 'unfreeze' },
        { advance: 2 },
      ],
    }),
    // An electric weapon attack: SGMandrake's attacked handler takes CommonHandlers.TryElectrocuteOnAttacked.
    replay('replay-attacked-electric', 72, {
      steps: [
        {
          event: 'attacked',
          data: { damage: 5, stimuli: 'electric', weapon: { components: { weapon: { stimuli: 'electric' } } } },
        },
        { advance: 3 },
      ],
    }),
    // electrocute: the shock loop, then shock_pst and idle.
    replay('replay-electrocute', 70, {
      steps: [
        { event: 'electrocute', data: {} },
        { advance: 35 },
        { animationDone: 'animover' },
        { advance: 6 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
  ],
  typeImports: [
    [instance, '../mandrake_active'],
    ['MandrakeSleeper', '../mandrake'],
  ],
};

/** The recordings by scenario name. */
const byName = snapshot =>
  Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));

/** The one global SpawnPrefab of a scenario: the prefab and the entity it made. */
function spawned(recording) {
  const [prefab, child] = args(recording, 'global', 'SpawnPrefab', { entity: 0 });
  return { prefab, entity: child.entity };
}

/** The delays of the recorded entity's DoTaskInTime calls from one Lua line. */
const delays = (recording, line) => ops(recording, 'inst', 'DoTaskInTime', { line }).map(op => op.args[0]);

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning } = master;
  const brain = snapshot.declarations.brains.modules.find(module => module.file === 'brains/mandrakebrain.lua');
  const root = brain.trees[0].root;
  const period = Number(root.arguments[1].expression);
  const follow = snapshot.declarations.brainConstants;
  const { DEATH_TIMER } = snapshot.prefabConstants;
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  // The constructor starts the leader task; stopfollowing starts another.
  const findTasks = ops(master, 'inst', 'DoPeriodicTask');
  const [findPeriod] = findTasks[0].args;
  const [checkDayDelay] = delays(master, 133);
  const [, , burnSymbol] = args(master, 'components.burnable', 'AddBurnFX');
  const [, , shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const burnTimes = firstArgs(ops(master, 'components.burnable', 'SetBurnTime'));
  // onpicked, then CheckDay: by night nothing; by day Kill; frozen, Unfreeze first.
  const dayKill = recordings['master-day'];
  const frozenKill = recordings['master-day-frozen'];
  // replant: mandrake_planted at its position, planted:replant, Remove; burning, retried each second.
  const replant = recordings['master-replant'];
  const planted = spawned(replant);
  const retry = recordings['master-replant-burning'];
  // ondeath and oncooked.
  const death = recordings['master-death'];
  const inactive = spawned(death);
  const cooked = recordings['master-cooked'];
  const cookedItem = spawned(cooked);
  const leader = recordings['master-leader'];
  const [leaderArg] = args(leader, 'components.follower', 'SetLeader');
  if (
    root.call !== 'PriorityNode' ||
    !(period > 0) ||
    archiveName(animation) !== 'mandrake.zip' ||
    initialLoop !== undefined ||
    facings(client) !== 4 ||
    args(master, 'inst', 'SetStateGraph')[0] !== 'SGMandrake' ||
    graph.initialState !== 'idle' ||
    written(master, 'sg.mem', 'burn_on_electrocute') !== true ||
    // MakeSmallBurnableCharacter's 6, then fn's 6 * PLANTMOB_BURNTIME_MULT.
    burnTimes.length !== 2 ||
    burnTimes[1] !== 6 * tuning.PLANTMOB_BURNTIME_MULT ||
    written(master, 'components.health', 'fire_damage_scale') !== tuning.PLANTMOB_FIRE_DAMAGE_SCALE ||
    written(master, 'components.health', 'nofadeout') !== true ||
    written(master, 'components.burnable', 'nocharring') !== true ||
    // StopFindLeaderTask cancels the constructor's task on startfollowing; stopfollowing starts another.
    ops(master, 'task', 'Cancel').length !== 1 ||
    findTasks.length !== 2 ||
    findTasks[1].args[0] !== findPeriod ||
    leaderArg?.kind !== 'reference' ||
    JSON.stringify(firstArgs(ops(master, 'sg', 'GoToState'))) !== '["picked"]' ||
    ops(master, 'components.health', 'Kill').length !== 0 ||
    ops(dayKill, 'components.health', 'Kill').length !== 1 ||
    ops(dayKill, 'components.freezable', 'Unfreeze').length !== 0 ||
    ops(frozenKill, 'components.freezable', 'Unfreeze').length !== 1 ||
    ops(frozenKill, 'components.health', 'Kill').length !== 1 ||
    planted.prefab !== 'mandrake_planted' ||
    ops(replant, 'inst', 'Remove').length !== 1 ||
    JSON.stringify(delays(retry, 80)) !== JSON.stringify(Array(DEATH_TIMER).fill(1)) ||
    ops(retry, 'components.health', 'Kill').length !== 1 ||
    ops(retry, 'inst', 'Remove').length !== 0 ||
    inactive.prefab !== 'mandrake' ||
    JSON.stringify(args(death, 'AnimState', 'SetTime', { entity: inactive.entity })) !==
      JSON.stringify([seconds().death]) ||
    ops(death, 'inst', 'Remove').length !== 1 ||
    cookedItem.prefab !== 'cookedmandrake' ||
    JSON.stringify(ops(cooked, 'inst', 'DoTaskInTime', { entity: cookedItem.entity }).map(op => op.args[0])) !==
      '[0.5]' ||
    ops(cooked, 'inst', 'Remove').length !== 1
  ) {
    throw new Error('Unsupported mandrake_active configuration');
  }
  const bank_clips = bankClips(animation, bank);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    facings: 4,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: bank_clips, facings: 4 }),
    clipSeconds: clipSeconds(new Map([...bank_clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetCapsule')[0] },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brainModule: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: args(master, 'components.health', 'SetMaxHealth')[0],
    walkspeed: written(master, 'components.locomotor', 'walkspeed'),
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: burnTimes[1],
      symbol: burnSymbol,
    },
    fireDamageScale: tuning.PLANTMOB_FIRE_DAMAGE_SCALE,
    freezable: { shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0], symbol: shatterSymbol },
    burnOnElectrocute: true,
    findLeader: { period: findPeriod, range: 5 },
    checkDayDelay,
    replant: { prefab: planted.prefab, retryDelay: 1, deathTimer: DEATH_TIMER },
    death: { prefab: inactive.prefab, clip: 'death' },
    cooked: { prefab: cookedItem.prefab, sleepDelay: 0.5 },
    sleep: { range: tuning.MANDRAKE_SLEEP_RANGE, time: tuning.MANDRAKE_SLEEP_TIME },
    brain: {
      period,
      follow: { min: follow.MIN_FOLLOW_DIST, target: follow.TARGET_FOLLOW_DIST, max: follow.MAX_FOLLOW_DIST },
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      CheckDay: { parameters: [instance], returnType: 'void' },
      doareasleep: { parameters: ['MandrakeSleeper', 'number', 'number'], returnType: 'void' },
      canplant: { parameters: [instance], returnType: 'boolean' },
      replant: { parameters: [instance, 'number | undefined'], returnType: 'void' },
      ondeath: { parameters: [instance], returnType: 'void' },
      oncooked: { parameters: [instance], returnType: 'void' },
      FindNewLeader: { parameters: [instance], returnType: 'void' },
      StartFindLeaderTask: { parameters: [instance], returnType: 'void' },
      StopFindLeaderTask: { parameters: [instance], returnType: 'void' },
      onpicked: { parameters: [instance], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'mandrake_active', profile, config, signatures };
