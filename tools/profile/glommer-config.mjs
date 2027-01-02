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
  persistRegistrations,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'PrefabInstance';
const glommer = 'GlommerInstance';
/** A clip's frame count in the mirrored glommer bank, the same in every facing. */
const frames = clip => {
  const counts = new Set(
    bankClips('anim/glommer.zip', 'glommer')
      .get(clip)
      .entries.map(entry => entry.frames),
  );
  if (counts.size !== 1) {
    throw new Error(`Expected one frame count for glommer's ${clip}`);
  }
  return [...counts][0];
};
const tuning = ['TOTAL_DAY_TIME', 'SANITYAURA_TINY', 'HAUNT_PANIC_TIME_SMALL'];
const master = (name, seed, options = {}) => ({ name, master: true, seed, stategraph: true, tuning, ...options });
/**
 * A MasterSim replay on open ground at tick 90, with math.random() fixed at .5 unless given, no leader and no other
 * entities. The original scheduler.lua runs the flap task SGglommer's StartFlap starts.
 */
const replay = (
  name,
  seed,
  {
    declarations,
    setup,
    componentFields,
    animationFrames,
    random = 0.5,
    freezable = { IsFrozen: false, IsThawing: false },
    ...options
  },
) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    // Construction steps before the replay, such as OnLoad, and component fields the graph reads.
    ...(setup ? { steps: setup } : {}),
    ...(componentFields ? { componentFields } : {}),
    ...(animationFrames ? { animationFrames } : {}),
    state: { isday: true },
    queries: { freezable, sleeper: { IsAsleep: false } },
    // commonstates.lua spawn_electrocute_fx: the FX prefab is a bare entity.
    spawnStubs: ['electrocute_fx'],
    // componentutil.lua: CanEntityBeElectrocuted (CommonHandlers.OnAttacked, OnElectrocute) and EntityHasCorpse.
    // glommerbrain.lua builds DoAction without requiring behaviours/doaction.lua; in the game one of the 77 brains
    // that require it has defined the global first.
    replay: {
      world: true,
      scheduler: true,
      random,
      startTick: 90,
      requires: ['componentutil', 'behaviours/doaction', 'physics'],
      // SGglommer's timelines, frozen, thaw and AddSleepStates' onsleep / onwake call these directly.
      sources: ['ocean_util.lua'],
      entities: [],
      ...options,
    },
  });

/**
 * prefabs/glommer.lua fn. The client returns at the pristine boundary. The MasterSim scenarios draw the sleeper's test
 * period from two seeds, run the follow listeners with and without a glommerflower leader, OnSave / OnLoad /
 * OnEntitySleep with and without ShouldLeaveWorld, and ShouldSleep / ShouldWakeUp on each guard.
 */
const profile = {
  file: 'prefabs/glommer.lua',
  scenes: standardScenes('glommer', {
    chains: ['combat', 'freeze'],
    prefabFiles: [
      'prefabs/glommer.lua',
      'prefabs/glommerwings.lua',
      'prefabs/glommerfuel.lua',
      'prefabs/meats.lua',
      'prefabs/ash.lua',
    ],
    animations: {
      glommer: ['glommer.zip'],
      monstermeat: ['meat_monster.zip'],
      glommer_wings: ['glommer_wings.zip'],
      glommer_fuel: ['glommer_fuel.zip'],
    },
    extraModules: [
      'components/lootdropper',
      'behaviours/doaction',
      'behaviours/follow',
      'behaviours/faceentity',
      'behaviours/wander',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'ocean_util', 'components/sleeper'],
  // AddWalkStates' walk times out after GetCurrentAnimationLength().
  replayAnimationSeconds: () => clipSeconds(bankClips('anim/glommer.zip', 'glommer'), 'glommer'),
  // brains/glommerbrain.lua: Follow's distances and Wander's.
  brainConstants: ['MIN_FOLLOW_DIST', 'TARGET_FOLLOW_DIST', 'MAX_FOLLOW_DIST', 'MAX_WANDER_DIST'],
  // prefabs/glommer.lua: the leader distances of ShouldWakeUp and ShouldSleep.
  prefabConstants: ['WAKE_TO_FOLLOW_DISTANCE', 'SLEEP_NEAR_LEADER_DISTANCE'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      skins: true,
      steps: [
        // statueglommer.lua's flower leads: companion; stopfollowing removes it; another leader adds nothing.
        { set: ['follower', 'leader', 'tagged:glommerflower'] },
        { event: ['startfollowing', {}] },
        { event: ['stopfollowing', {}] },
        { set: ['follower', 'leader', 'tagged:player'] },
        { event: ['startfollowing', {}] },
        // Nothing to save until statueglommer.lua sets ShouldLeaveWorld; a load restores it, nil data keeps it.
        { save: true },
        { call: ['OnLoad', { ShouldLeaveWorld: true }] },
        { call: ['OnLoad'] },
        { save: true },
        // periodicspawner.lua TrySpawn's onspawn sends the glommer to goo with the spawned fuel.
        { run: ['periodicspawner', 'SetOnSpawnFn', 'self', 'item:glommerfuel:'] },
        // Asleep with ShouldLeaveWorld: removed.
        { call: ['OnEntitySleep'] },
      ],
    }),
    // A second seed draws a different testperiod. Asleep without ShouldLeaveWorld: kept.
    master('master-seed', 43, {
      steps: [{ call: ['OnLoad', { ShouldLeaveWorld: false }] }, { save: true }, { call: ['OnEntitySleep'] }],
    }),
    // Night near the leader: sleeps and stays asleep.
    master('master-night-near', 44, {
      state: { isnight: true, isfullmoon: false },
      queries: { follower: { IsNearLeader: true }, freezable: { IsFrozen: false }, burnable: { IsBurning: false } },
      steps: [{ run: ['sleeper', 'SetSleepTest', 'self'] }, { run: ['sleeper', 'SetWakeTest', 'self'] }],
    }),
    // A full moon keeps it awake beside the leader.
    master('master-night-fullmoon', 45, {
      state: { isnight: true, isfullmoon: true },
      queries: { follower: { IsNearLeader: true }, freezable: { IsFrozen: false }, burnable: { IsBurning: false } },
      steps: [{ run: ['sleeper', 'SetSleepTest', 'self'] }],
    }),
    // Night away from the leader: stays awake, and wakes to follow.
    master('master-night-far', 46, {
      state: { isnight: true, isfullmoon: false },
      queries: { follower: { IsNearLeader: false }, freezable: { IsFrozen: false }, burnable: { IsBurning: false } },
      steps: [{ run: ['sleeper', 'SetSleepTest', 'self'] }, { run: ['sleeper', 'SetWakeTest', 'self'] }],
    }),
    // Day: DefaultSleepTest refuses and DefaultWakeTest wakes before the leader is asked.
    master('master-day', 47, {
      state: { isday: true, isnight: false },
      queries: { follower: { IsNearLeader: true }, freezable: { IsFrozen: false }, burnable: { IsBurning: false } },
      steps: [{ run: ['sleeper', 'SetSleepTest', 'self'] }, { run: ['sleeper', 'SetWakeTest', 'self'] }],
    }),
    // Animation completion follows the glommer bank's frame counts (idle_loop 48, walk_pre 5, walk_loop 35,
    // walk_pst 5, place 35, bored 69, sleep_pre 16, sleep_loop 56, sleep_pst 19, hit 10, death 30, death2 30,
    // shock_pst 9). An animover pushed at tick T reaches the graph at T + 1, as SGManager queues events.
    //
    // No leader: the idle loop restarts on animover; Wander walks around its own position and stops.
    replay('replay-wander', 60, {
      declarations: true,
      steps: [
        { advance: 48 },
        { animationDone: 'animover' },
        { advance: 35 },
        { animationDone: 'animover' },
        { advance: 106 },
        { animationDone: 'animqueueover' },
        { advance: 3 },
      ],
    }),
    // math.random() above .75 plays the idle voice on entry and at frame 3; below .05 the animover enters bored, which
    // lands and rises four times and rises again on exit.
    replay('replay-bored', 61, {
      random: 0.9,
      steps: [
        { advance: 48 },
        { random: 0.01 },
        { animationDone: 'animover' },
        { advance: 70 },
        { random: 0.5 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A leader 10 units away, beyond MAX_FOLLOW_DIST: Follow walks to it (the bank has no run). The leader leaves:
    // Follow stops the locomotor and the walk ends.
    replay('replay-follow', 62, {
      leader: 'flower',
      entities: [{ id: 'flower', position: [10, 0, 0], tags: ['glommerflower'] }],
      steps: [
        { advance: 7 },
        { animationDone: 'animover' },
        { advance: 15 },
        { removeTarget: 'flower' },
        { advance: 8 },
        { animationDone: 'animqueueover' },
        { advance: 2 },
      ],
    }),
    // A leader 5 units away, inside MAX_FOLLOW_DIST: Follow fails and FaceEntity holds the leader; idle has no
    // canrotate, so it does not turn. The leader leaves: KeepFaceTargetFn fails and Wander takes over.
    replay('replay-face', 63, {
      leader: 'flower',
      entities: [{ id: 'flower', position: [5, 0, 0], tags: ['glommerflower'] }],
      steps: [{ advance: 20 }, { removeTarget: 'flower' }, { advance: 20 }],
    }),
    // The leader comes within TARGET_FOLLOW_DIST while the glommer walks to it: Follow succeeds, then fails inside
    // MAX_FOLLOW_DIST; FaceEntity stops the locomotor and faces the leader while walk still has canrotate.
    replay('replay-follow-arrive', 71, {
      leader: 'flower',
      entities: [{ id: 'flower', position: [10, 0, 0], tags: ['glommerflower'] }],
      steps: [
        { advance: 7 },
        { animationDone: 'animover' },
        { advance: 3 },
        { moveTarget: ['flower', 3, 0, 0] },
        { advance: 13 },
        { animationDone: 'animqueueover' },
        { advance: 20 },
      ],
    }),
    // A ghost's haunt (MakeHauntablePanic's callback) wakes the sleeper and sets hauntable.panic: PanicTrigger runs
    // Panic, which walks in a random direction. The hauntable panic timer is the component's and is not run here.
    replay('replay-haunt-panic', 72, {
      setup: [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }],
      steps: [{ advance: 7 }, { animationDone: 'animover' }, { advance: 30 }],
    }),
    // statueglommer.lua sets ShouldLeaveWorld: WanderOff's GOHOME enters flyaway, which pushes the looping walk at
    // frame 9 with a random upward motor velocity and removes the glommer after 5 seconds.
    replay('replay-flyaway', 64, {
      actions: ['GOHOME'],
      setup: [{ call: ['OnLoad', { ShouldLeaveWorld: true }] }],
      steps: [{ advance: 151 }],
    }),
    // periodicspawner.lua TrySpawn's onspawn: goo hides the fuel, plays its two sounds and shows the fuel at frame 30.
    replay('replay-goo', 65, {
      steps: [
        { run: ['periodicspawner', 'SetOnSpawnFn', 'self', 'item:glommerfuel:'] },
        { advance: 35 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // gotosleep lands; sleeping stops the flap at frame 0 and restarts it with the sleep voice at frame 35; onwakeup
    // wakes and rises.
    replay('replay-sleep', 66, {
      steps: [
        { event: 'gotosleep' },
        { advance: 16 },
        { animationDone: 'animover' },
        { advance: 56 },
        { animationDone: 'animover' },
        { advance: 5 },
        { event: 'onwakeup' },
        { advance: 19 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // Frozen by freezable: freeze lands and stops the flap; onthaw enters thaw; unfreeze leaves for hit.
    replay('replay-freeze', 67, {
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 10 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // attacked enters hit; electrocute enters electrocute, then electrocute_pst and idle.
    replay('replay-hit-electrocute', 68, {
      steps: [
        { event: 'attacked', data: { damage: 10 } },
        { advance: 10 },
        { animationDone: 'animover' },
        { advance: 2 },
        { event: 'electrocute', data: {} },
        { advance: 35 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // death: deathanimfn picks death; the timeline stops the flap and lands at frame 10. With is_corpsing nil the
    // animover keeps death.
    replay('replay-death', 69, {
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 30 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A death health.lua marks as corpsing: deathanimfn picks death2, and its animover enters corpse, which plays
    // corpse. The replay ends before corpse's frame-1 TryReplaceWithCorpsePrefab spawns glommercorpse.
    replay('replay-death-corpse', 70, {
      componentFields: { health: { is_corpsing: true } },
      // corpse.onenter: deathtimeelapsed from GetCurrentAnimationNumFrames().
      animationFrames: { death2: frames('death2') },
      steps: [
        { event: 'death', data: { cause: 'unknown', corpsing: true } },
        { advance: 30 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
  ],
  typeImports: [
    [instance, '../prefabInstance'],
    [glommer, '../glommer'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

/** The recordings by scenario name. */
const byName = snapshot =>
  Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));

/** The value a `run` step's callback returned, such as ShouldSleep's. */
const returned = (recording, component, setter) =>
  args(recording, `components.${component}`, setter, { kind: 'return' })[0];

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning } = master;
  const brain = snapshot.declarations.brains.modules.find(module => module.file === 'brains/glommerbrain.lua');
  const root = brain.trees[0].root;
  const period = Number(root.arguments[1].expression);
  const follow = snapshot.declarations.brainConstants;
  const leader = snapshot.prefabConstants;
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const flyaway = graph.states.find(state => state.name === 'flyaway');
  const removeAfter = flyaway.timeline.at(-1);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  // sleeper.testperiod = GetRandomWithVariance(6, 2).
  const periods = [master, recordings['master-seed']].map(recording =>
    written(recording, 'components.sleeper', 'testperiod'),
  );
  const [lootTable, loot] = args(master, 'global', 'SetSharedLootTable', { entity: null });
  const [, , shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  // SGglommer StartFlap: DoPeriodicTask(4*FRAMES), as the replay's scheduler.lua task records it.
  const wander = recordings['replay-wander'];
  const flapTask = ops({ ...wander, operations: wander.replay.operations }, 'inst', 'FlapTask', { kind: 'write' })[0]
    ?.args[0];
  // The sleep and wake tests on each recorded guard.
  const sleeps = Object.fromEntries(
    ['master-night-near', 'master-night-fullmoon', 'master-night-far', 'master-day'].map(name => [
      name,
      returned(recordings[name], 'sleeper', 'SetSleepTest'),
    ]),
  );
  const wakes = Object.fromEntries(
    ['master-night-near', 'master-night-far', 'master-day'].map(name => [
      name,
      returned(recordings[name], 'sleeper', 'SetWakeTest'),
    ]),
  );
  const nearLeader = name => firstArgs(ops(recordings[name], 'components.follower', 'IsNearLeader'));
  const skins = Object.fromEntries(
    master.skins.map(({ name, operations }) => {
      const [skinBuild, base] = operations.length === 1 && operations[0].name === 'SetSkin' ? operations[0].args : [];
      if (base !== build) {
        throw new Error(`Unsupported glommer skin operations for ${name}`);
      }
      return [name, `dynamic/${skinBuild}.zip`];
    }),
  );
  if (
    root.call !== 'PriorityNode' ||
    !(period > 0) ||
    archiveName(animation) !== 'glommer.zip' ||
    build !== bank ||
    initialLoop !== undefined ||
    facings(client) !== 4 ||
    args(master, 'inst', 'SetStateGraph')[0] !== 'SGglommer' ||
    graph.initialState !== 'init' ||
    periods.some(value => !(value >= 4 && value <= 8)) ||
    periods[0] === periods[1] ||
    lootTable !== snapshot.prefab ||
    flapTask?.fn?.file !== 'stategraphs/SGglommer.lua' ||
    removeAfter.callback.startLine !== 208 ||
    // ShouldSleep: night, near the leader and no full moon; ShouldWakeUp: day or away from the leader.
    JSON.stringify(sleeps) !==
      '{"master-night-near":true,"master-night-fullmoon":false,"master-night-far":false,"master-day":false}' ||
    JSON.stringify(wakes) !== '{"master-night-near":false,"master-night-far":true,"master-day":true}' ||
    JSON.stringify(nearLeader('master-night-near')) !==
      JSON.stringify([leader.SLEEP_NEAR_LEADER_DISTANCE, leader.WAKE_TO_FOLLOW_DISTANCE]) ||
    nearLeader('master-day').length !== 0 ||
    // The glommerflower leader adds companion; stopfollowing removes it; another leader adds nothing.
    JSON.stringify(firstArgs(ops(master, 'inst', 'AddTag').filter(op => op.source.line === 69))) !== '["companion"]' ||
    JSON.stringify(firstArgs(ops(master, 'inst', 'RemoveTag'))) !== '["companion"]' ||
    // OnSave writes ShouldLeaveWorld as loaded: nothing at first, then true; false is kept as false.
    JSON.stringify(ops(master, 'inst', 'OnSave', { kind: 'return' }).map(op => op.args[0])) !==
      '[{},{"ShouldLeaveWorld":true}]' ||
    JSON.stringify(args(recordings['master-seed'], 'inst', 'OnSave', { kind: 'return' })) !==
      '[{"ShouldLeaveWorld":false}]' ||
    ops(master, 'inst', 'Remove').length !== 1 ||
    ops(recordings['master-seed'], 'inst', 'Remove').length !== 0 ||
    Object.keys(skins).join() !== 'glommer_fantasy'
  ) {
    throw new Error('Unsupported glommer configuration');
  }
  const bank_clips = bankClips(animation, bank);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build: `${build}.zip`,
    initialClip,
    facings: 4,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: bank_clips, facings: 4 }),
    clipSeconds: clipSeconds(new Map([...bank_clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      // MakeGhostPhysics's mask with TheWorld:CanFlyingCrossBarriers() (world.lua:395) true in forest and caves.
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    minimap: {
      icon: args(client, 'MiniMapEntity', 'SetIcon')[0],
      priority: args(client, 'MiniMapEntity', 'SetPriority')[0],
      canUseCache: args(client, 'MiniMapEntity', 'SetCanUseCache')[0],
      revealableIconPrefab: args(master, 'components.maprevealable', 'SetIconPrefab')[0],
    },
    floaterSize: args(client, 'components.floater', 'SetSize')[0],
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brainModule: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    skins,
    loot: loot.map(([prefab, chance]) => ({ prefab, chance })),
    sleeper: {
      watchlight: written(master, 'components.sleeper', 'watchlight'),
      resistance: args(master, 'components.sleeper', 'SetResistance')[0],
      // GetRandomWithVariance(6, 2).
      testPeriod: { base: 6, variance: 2 },
      // follower:IsNearLeader distances: ShouldWakeUp wakes beyond 14, ShouldSleep sleeps within 7.
      wakeToFollowDistance: leader.WAKE_TO_FOLLOW_DISTANCE,
      sleepNearLeaderDistance: leader.SLEEP_NEAR_LEADER_DISTANCE,
    },
    sanityAura: written(master, 'components.sanityaura', 'aura'),
    walkspeed: written(master, 'components.locomotor', 'walkspeed'),
    pathcaps: written(master, 'components.locomotor', 'pathcaps'),
    periodicspawner: {
      prefab: written(master, 'components.periodicspawner', 'prefab'),
      basetime: written(master, 'components.periodicspawner', 'basetime'),
      randtime: written(master, 'components.periodicspawner', 'randtime'),
    },
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: args(master, 'components.freezable', 'SetResistance')[0],
      shatterSymbol,
    },
    hauntable: {
      panicable: written(master, 'components.hauntable', 'panicable'),
      cooldown: written(master, 'components.hauntable', 'cooldown'),
      panicTime: tuning.HAUNT_PANIC_TIME_SMALL,
    },
    brain: {
      period,
      follow: { min: follow.MIN_FOLLOW_DIST, target: follow.TARGET_FOLLOW_DIST, max: follow.MAX_FOLLOW_DIST },
      wanderDistance: follow.MAX_WANDER_DIST,
    },
    flapPeriod: flapTask.period,
    flyawayRemoveSeconds: removeAfter.seconds,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(glommer),
    registrations: [
      ...persistRegistrations(glommer, ['OnSave', 'OnLoad']),
      { target: 'inst', name: 'OnEntitySleep', kind: 'write', parameters: [glommer], returnType: 'void' },
      {
        target: 'components.sleeper',
        name: 'SetSleepTest',
        kind: 'call',
        parameters: [glommer],
        returnType: 'boolean',
      },
      {
        target: 'components.sleeper',
        name: 'SetWakeTest',
        kind: 'call',
        parameters: [glommer],
        returnType: 'boolean',
      },
    ],
    localContracts: {
      // periodicspawner.lua TrySpawn: onspawn(inst, spawned prefab).
      OnSpawnFuel: { parameters: [glommer, instance], returnType: 'void' },
      OnStopFollowing: { parameters: [glommer], returnType: 'void' },
      OnStartFollowing: { parameters: [glommer], returnType: 'void' },
      fn: { parameters: [], returnType: glommer },
    },
  });
}

export default { prefab: 'glommer', profile, config, signatures };
