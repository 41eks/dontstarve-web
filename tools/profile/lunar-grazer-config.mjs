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
import { byName, replayOps, sounds } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

/**
 * The grazer and the children it spawns (the core that follows rock_cycle_follow, and a debris): PrefabInstance until
 * the port writes ../lunar_grazer's instance classes, which then replace these and the type imports below.
 */
const instance = 'PrefabInstance';
const core = 'PrefabInstance';
const debris = 'PrefabInstance';
const clips = () => bankClips('anim/lunar_grazer.zip', 'lunar_grazer');
const tuning = [
  'LUNAR_GRAZER_HEALTH',
  'LUNAR_GRAZER_MELT_HEALTH_THRESHOLD',
  'LUNAR_GRAZER_WAKE_RANGE',
  'LUNAR_GRAZER_AGGRO_RANGE',
  'LUNAR_GRAZER_DEAGGRO_RANGE',
  'LUNAR_GRAZER_ATTACK_RANGE',
  'LUNAR_GRAZER_HIT_RANGE',
  'LUNAR_GRAZER_ATTACK_PERIOD',
  'LUNAR_GRAZER_DAMAGE',
  'LUNAR_GRAZER_PLANAR_DAMAGE',
  'LUNAR_GRAZER_WALKSPEED',
  'LUNAR_GRAZER_HEALTH_REGEN',
  'LUNAR_GRAZER_GROGGINESS',
  'LUNAR_GRAZER_KNOCKOUTTIME',
];
/** tuning.lua LUNAR_GRAZER_HEALTH (80 · 30): a replay's full health. */
const TUNING_HEALTH = 2400;
/**
 * lunar_goop_cloud_fx.lua is a particle emitter (EnvelopeManager, VFX), engine art the port draws apart from the bank:
 * a bare entity, so its SetParent is recorded.
 */
const spawnStubs = ['lunar_goop_cloud_fx', 'lunar_goop_trail_fx'];
/** lunar_goop_trail_fx.lua's instance functions SpawnTrail and the graph call. */
const spawnStubMethods = ['SetVariation', 'Dissipate'];
/** No spawn point and no portal unless a scenario gives them: a grazer c_spawn makes. */
const lifecycle = { knownlocations: { GetLocation: 'nil' }, entitytracker: { GetEntity: 'nil' } };
const master = (name, seed, { queries = {}, ...options } = {}) => ({
  name,
  master: true,
  seed,
  tuning,
  stategraph: true,
  // Lunar rifts open on the surface, whose world has an ocean: TryTeleportToLaunchPos always teleports.
  hasOcean: true,
  spawnStubs,
  spawnStubMethods,
  // HideDebris / ShowDebris take the debris out of the scene and back (entityscript.lua); OnCaptured pushes
  // captured_despawn at once; ErodeCB fades a debris in a thread (simutil.lua), drawn by the display.
  instanceMethods: ['RemoveFromScene', 'ReturnToScene', 'PushEventImmediate', 'StartThread'],
  queries: { ...lifecycle, ...queries },
  ...options,
});

/** A player that RetargetFn can find, without grogginess or sleeper. */
const player = {
  id: 'player',
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
  // A combat component, which devour's CanHitTarget requires; the stand-in has no CanBeAttacked, so it can be hit.
  combatant: true,
};
/** The rift portal that spawned the grazer. */
const portal = { id: 'portal', position: [6, 0, 0], tags: ['lunarrift_portal'] };
/**
 * A MasterSim replay at tick 90 with math.random() fixed at .5 unless given. knownlocations.lua and entitytracker.lua
 * keep the spawn point and the portal. The health stand-in starts full (`health` overrides currenthealth) and unhurt;
 * its StartRegen / StopRegen are recorded.
 */
const replay = (name, seed, { declarations, setup, random = 0.5, health = TUNING_HEALTH, hurt = false, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    ...(setup ? { steps: setup } : {}),
    sourceComponents: ['knownlocations', 'entitytracker'],
    componentFields: { health: { currenthealth: health } },
    // No gestalt capture targets it unless a scenario says so.
    queries: { health: { IsHurt: hurt, IsDead: false }, gestaltcapturable: { IsTargeted: false } },
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      targetDistance: true,
      // combat:SetRange(LUNAR_GRAZER_ATTACK_RANGE, LUNAR_GRAZER_HIT_RANGE): devour's CanHitTarget reach.
      hitRange: 1.7,
      locations: 'source',
      locomotorUpdates: true,
      random,
      startTick: 90,
      trackTeleport: true,
      requires: ['physics', 'mathutil', 'easing'],
      entities: [],
      ...options,
    },
  });

const profile = {
  file: 'prefabs/lunar_grazer.lua',
  scenes: standardScenes('lunar_grazer', {
    chains: ['combat'],
    prefabFiles: [
      'prefabs/lunar_goop_trail_fx.lua',
      'prefabs/lunar_goop_cloud_fx.lua',
      'prefabs/lunar_grazer.lua',
      'prefabs/fx.lua',
    ],
    animations: {
      lunar_goop_trail: ['lunar_goop_trail.zip'],
      lunar_grazer: ['lunar_grazer.zip'],
      planar_resist_fx: ['planar_resist_fx.zip'],
    },
    extraModules: [
      'behaviours/leash',
      'components/lootdropper',
      'behaviours/wander',
      'behaviours/chaseandattack',
      'behaviours/panic',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'physics'],
  replayAnimationSeconds: () => clipSeconds(clips(), 'lunar_grazer'),
  // STRAFE_INNER_DIST is TUNING.LUNAR_GRAZER_ATTACK_RANGE and STRAFE_OUTER_DIST two more (brain 5-6): config derives them.
  brainConstants: { 'brains/lunar_grazer_brain.lua': ['WANDER_DIST'] },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      declarations: true,
      // The cloud task is cancellable, as SetCloudProtection's protection task is.
      taskHandles: true,
      findEntitiesCalls: [
        [{ position: [1, 0, 0], grogginess: true }],
        [{ position: [1, 0, 0], sleeper: true }],
        [{ position: [1, 0, 0], sleeper: true, dead: true }],
      ],
      steps: [
        { call: ['ShowDebris'] },
        { call: ['ScatterDebris'] },
        { save: {} },
        { call: ['TossDebris'] },
        { call: ['DropDebris'] },
        { call: ['HideDebris'] },
        { call: ['ShowDebris'] },
        { call: ['HideDebris'] },
        { save: {} },
        { call: ['SpawnTrail', 1, 0.5] },
        { call: ['EnableCloud', false] },
        { call: ['EnableCloud', true] },
        { call: ['OnLoad', { debris: true }] },
        { call: ['OnLoad', {}] },
        // Waking and sleeping without a spawn point: tracking and the cloud task start and stop.
        { call: ['OnEntityWake'] },
        // DoCloudTask: a groggy player 1 unit away, a sleeper 1 unit away, and a dead sleeper.
        { periodic: true },
        { periodic: true },
        { periodic: true },
        { call: ['OnEntitySleep'] },
        { event: ['newstate'] },
        { run: ['gestaltcapturable', 'SetOnCapturedFn', 'self', 'nil', 'nil'] },
        { call: ['ShowDebris'] },
        { call: ['OnRemoveEntity'] },
      ],
    }),
    // Spawned by a rift portal: OnSpawnedBy remembers the spawn point, tracks the portal and waits out the delay.
    // OnLoadPostPass listens to the tracked portal again, sleeping keeps it, and the portal's removal makes an awake
    // grazer despawn.
    master('master-portal', 43, {
      queries: {
        entitytracker: { GetEntity: 'tagged:lunarrift_portal' },
        knownlocations: { GetLocation: 'point:4,0,2' },
      },
      steps: [
        { call: ['OnSpawnedBy', 'tagged:lunarrift_portal', 2] },
        { call: ['OnLoadPostPass'] },
        { call: ['OnEntitySleep'] },
        { call: ['_onportalremoved'] },
      ],
    }),
    // A spawn point but no portal any more: the load removes the grazer, and so does sleeping.
    master('master-orphan', 44, {
      queries: { entitytracker: { GetEntity: 'nil' }, knownlocations: { GetLocation: 'point:4,0,2' } },
      steps: [{ call: ['OnEntitySleep'] }, { call: ['OnLoadPostPass'] }],
    }),
    // The portal goes while the grazer sleeps: it is removed at once.
    master('master-portal-asleep', 45, {
      asleep: true,
      steps: [{ call: ['_onportalremoved'] }],
    }),
    // The core FX and the debris, the file's other prefabs, which the grazer spawns on the server: their client
    // constructors return at the pristine boundary.
    { name: 'client-core', prefab: 'lunar_grazer_core_fx', master: false, seed: 42 },
    { name: 'client-debris', prefab: 'lunar_grazer_debris', master: false, seed: 42 },
    // Frame counts of the lunar_grazer bank: idle 48, spawn 111, devour 56, hit 15, walk_pre 41, walk_loop 96,
    // walk_pst 22, despawn_fall 12, despawn_fall_pst_ground 37, despawn_splat 4, despawn_splat_pst 4. An animover pushed
    // at tick T reaches the graph at T + 1.
    //
    // A rift portal spawns it: OnSpawnedBy hides it for the 0.5 s delay (spawndelay), then dissipated scatters six
    // debris and regenerates. RetargetFn wakes it for the player within LUNAR_GRAZER_WAKE_RANGE; the brain's Debris
    // node pushes lunar_grazer_respawn: spawn draws the debris in over 1 s, spawn_actual plays spawn with the core's
    // rock_gather, drops debris at frame 24 and noattack at 86, and idles on animover.
    replay('replay-spawn', 60, {
      declarations: true,
      entities: [portal, { ...player, position: [3, 0, 0] }],
      nearestPlayer: 'player',
      steps: [
        { instanceCall: 'OnSpawnedBy', args: ['portal', 0.5] },
        // spawn_actual at tick 80; spawn (111 frames) ends at 191.
        { advance: 191 },
        { animationDone: 'animover' },
        { advance: 2 },
        // KeepTargetFn measures from the spawn point OnSpawnedBy remembered.
        { callback: 'combat.keeptargetfn', args: ['player'], capture: true },
      ],
    }),
    // A player 1 unit away that is no sleeper: once combat is off cooldown, EngageTarget's AttackNonSleeper chases and
    // attacks; doattack enters devour, six-faced and facing the player, StartAttack at frame 12 and DoAttack at 32.
    // On cooldown afterwards, Leash with DoStalking strafes around the target.
    replay('replay-attack', 61, {
      entities: [{ ...player, position: [1, 0, 0] }],
      // Off cooldown at tick 30 (startTick 90 is 3 s into the 4 s period); walk_start queues the doattack and frame 35
      // enters devour at tick 39; devour (56 frames) ends at 95.
      // KeepTargetFn with no spawn point keeps a player within LUNAR_GRAZER_DEAGGRO_RANGE (IsNear).
      steps: [
        { target: 'player' },
        { advance: 95 },
        { animationDone: 'animover' },
        { advance: 30 },
        { callback: 'combat.keeptargetfn', args: ['player'], capture: true },
      ],
    }),
    // A knocked-out player: AttackSleeper stalks for 2 s, then attacks; the hit knocks it back and protects it from the
    // cloud for 1.5 s.
    replay('replay-sleeper', 62, {
      entities: [{ ...player, position: [1, 0, 0], grogginess: { knockedOut: true } }],
      // walk_pre ends at 44; the Wait ends at 93 and the doattack enters devour at 94, which ends at 150.
      steps: [
        { target: 'player' },
        { advance: 44 },
        { animationDone: 'animover' },
        { advance: 106 },
        { animationDone: 'animover' },
        { advance: 5 },
      ],
    }),
    // No target and no spawn point: Wander loiters; after the 6 s WaitNode the Despawn condition pushes
    // lunar_grazer_despawn, and the idle grazer melts: despawn_fall (frame 3 adds noattack), then melt_fade drops the
    // debris, erodes for 2 s (the debris play rock_off at frame 32) and dissipates with regen.
    // Wander walks at tick 78 (walk_pre ends at 119); the despawn at 181 melts the walking grazer at 182; despawn_fall
    // ends at 194, melt_fade's erosion at 254.
    replay('replay-despawn', 63, {
      steps: [
        { advance: 119 },
        { animationDone: 'animover' },
        { advance: 75 },
        { animationDone: 'animover' },
        { advance: 65 },
      ],
    }),
    // Home 8 units away: Wander walks back and the despawn waits; walk_loop plays through twice, its frame 90 finding no
    // queued attack. A gestalt aiming at it stops the walk, but the next locomote, with IsTargeted false, walks on.
    replay('replay-walk', 68, {
      steps: [
        { componentCall: ['knownlocations', 'RememberLocation', 'spawnpoint', { vector: [8, 0, 0] }] },
        // walk_start from tick 3 (walk_pre, 41 frames); walk from 45 (walk_loop, 96 frames) and again from 142 and 238.
        { advance: 44 },
        { animationDone: 'animover' },
        { advance: 97 },
        { animationDone: 'animover' },
        { advance: 10 },
        { event: 'gestaltcapturable_targeted' },
        { advance: 86 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // Planar hits make it react: hit, interruptible from frame 7, idles on animover. A hit without planar damage at
    // full health is resisted. minhealth splats it: despawn_splat, splat_pst tosses the debris, splat_fade erodes into
    // dissipated.
    // Hurt, so the brain keeps it dissipated, regenerating, instead of respawning for the attacker. hit from tick 3
    // ends at 18; splat from 21 at 25, splat_pst at 30, splat_fade's erosion at 91.
    replay('replay-hit-splat', 64, {
      hurt: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 2 },
        {
          event: 'attacked',
          data: { attacker: 'player', damage: 10, spdamage: { planar: 10 } },
          dataTargets: ['attacker'],
        },
        { advance: 16 },
        { animationDone: 'animover' },
        { advance: 2 },
        { event: 'minhealth' },
        { advance: 5 },
        { animationDone: 'animover' },
        { advance: 5 },
        { animationDone: 'animover' },
        { advance: 65 },
        // Dissipated and regenerating, a forced despawn (the portal closing) stops persisting, erodes the debris and
        // removes it 1 s later.
        { event: 'lunar_grazer_despawn', data: { force: true } },
        { advance: 31 },
      ],
    }),
    // Below LUNAR_GRAZER_MELT_HEALTH_THRESHOLD even a plain hit reacts, and hit's frame 2 melts it.
    replay('replay-hit-melt', 65, {
      health: 2000,
      hurt: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        // melt from tick 4; despawn_fall ends at 16, melt_fade's erosion at 77.
        { advance: 16 },
        { animationDone: 'animover' },
        { advance: 65 },
      ],
    }),
    // A gestalt capture: captured enters hit without its sound; OnCaptured stops persisting and captured_despawn
    // hides it, tosses the debris and after 1 s dissipates, where force_despawn erodes the debris and removes it 1 s
    // later.
    replay('replay-captured', 66, {
      steps: [
        { event: 'captured' },
        { advance: 3 },
        { run: ['gestaltcapturable', 'SetOnCapturedFn', 'self', 'nil', 'nil'] },
        { advance: 70 },
      ],
    }),
    // The portal goes: _onportalremoved forces the despawn of the awake grazer, which melts; dissipated then removes it.
    replay('replay-portal-removed', 67, {
      entities: [portal],
      steps: [
        { componentCall: ['entitytracker', 'TrackEntity', 'portal', 'portal'] },
        { instanceCall: '_onportalremoved', args: ['portal'] },
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 100 },
      ],
    }),
  ],
  typeImports: [
    ['PrefabInstance', '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
    ['CombatInst', '../../../componets/src/combat'],
    ['Vector3', 'three'],
  ],
};

/**
 * lunar_grazer.lua's module constants (lines 18, 73, 178-179), SGlunar_grazer.lua's timings and protections, checked
 * against the recordings in config.
 */
const constants = {
  numTrailVariations: 7,
  numDebris: 6,
  debrisVariations: 5,
  cloud: { radius: 2.5, physicsPadding: 3, period: 1, protection: 0.5 },
  /** SGlunar_grazer.lua 844-845: devour's knockback on a sleeper, then 1.5 s out of the cloud. */
  sleeperHit: { knockbackRadius: 1, strengthMult: 0.7, protection: 1.5 },
  /** SGlunar_grazer.lua 168-170, 189-191: force_despawn erodes the debris for 1 s and removes the grazer 1 s later. */
  forceDespawn: { erodeSeconds: 1, removeDelay: 1 },
  /** SGlunar_grazer.lua 611: captured_despawn's timeout. */
  capturedDespawnTimeout: 1,
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning } = master;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  const coreClient = recordings['client-core'];
  const debrisClient = recordings['client-debris'];
  const brain = snapshot.declarations.brains.modules.find(module => module.file === 'brains/lunar_grazer_brain.lua');
  const root = brain.trees[0].root;
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const bank_clips = clips();
  // Everything but devour plays four-faced; devour sets six faces (SGlunar_grazer.lua 823) and its clips must cover
  // them.
  const plays = snapshot.clipPlays;
  const catalog = clipCatalog({ plays, bankClips: bank_clips, facings: 4 });
  clipCatalog({ plays: plays.filter(play => play.within.startsWith('devour.')), bankClips: bank_clips, facings: 6 });
  const families = ['rock_0', 'rock_float_0', 'rock_form_0', 'rock_off_0'];
  const missing = families.flatMap(family =>
    Array.from({ length: constants.debrisVariations }, (_, i) => `${family}${i + 1}`).filter(
      clip => !bank_clips.has(clip),
    ),
  );
  // master: the debris's variations, math.random(5).
  const anyEntity = (recording, kind, target, name) =>
    recording.operations.filter(op => op.kind === kind && op.target === target && op.name === name);
  const variations = anyEntity(master, 'write', 'inst', 'variation').map(op => op.args[0]);
  // ShowDebris on construction (the SG's idle.onenter) spawns NUM_DEBRIS.
  const firstShow = master.operations.findIndex(
    op => op.kind === 'write' && op.name === 'debrisshown' && op.args[0] === true,
  );
  const debrisCount = anyEntity(master, 'call', 'global', 'SpawnPrefab').filter(
    op => op.args[0] === 'lunar_grazer_debris' && master.operations.indexOf(op) > firstShow,
  ).length;
  const protections = name => [...replayOps(recordings[name], 'target', 'call', 'DoTaskInTime')].map(op => op.args[1]);
  const masterProtections = anyEntity(master, 'call', 'inst', 'DoTaskInTime')
    .filter(op => op.entity !== master.entity)
    .map(op => op.args[0]);
  const regen = replayOps(recordings['replay-despawn'], 'components.health', 'call', 'StartRegen')[0]?.args;
  const removes = replayOps(recordings['replay-captured'], 'inst', 'call', 'DoTaskInTime').map(op => op.args[0]);
  if (
    archiveName(animation) !== 'lunar_grazer.zip' ||
    bank !== build ||
    facings(client) !== 4 ||
    loop !== true ||
    args(coreClient, 'AnimState', 'PlayAnimation')[1] !== true ||
    args(master, 'inst', 'SetStateGraph')[0] !== 'SGlunar_grazer' ||
    graph.initialState !== 'idle' ||
    root.call !== 'PriorityNode' ||
    missing.length !== 0 ||
    debrisCount !== constants.numDebris ||
    variations.some(v => v < 1 || v > constants.debrisVariations) ||
    JSON.stringify(masterProtections) !== JSON.stringify([constants.cloud.protection, constants.cloud.protection]) ||
    JSON.stringify(protections('replay-sleeper')) !== JSON.stringify([constants.sleeperHit.protection]) ||
    JSON.stringify(regen) !== JSON.stringify([tuning.LUNAR_GRAZER_HEALTH_REGEN, 1, false]) ||
    JSON.stringify(removes) !== JSON.stringify([constants.forceDespawn.removeDelay])
  ) {
    throw new Error('Unsupported lunar_grazer configuration');
  }
  const allSounds = [...new Set(snapshot.recordings.filter(recording => recording.replay).flatMap(sounds))].sort();
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build: `${build}.zip`,
    initialClip,
    loop,
    facings: 4,
    devourFacings: 6,
    ...catalog,
    clipSeconds: clipSeconds(new Map([...bank_clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    multColour: args(client, 'AnimState', 'SetMultColour'),
    bloom: args(client, 'AnimState', 'SetBloomEffectHandle')[0],
    pointFiltering: args(client, 'AnimState', 'UsePointFiltering')[0],
    lightOverride: args(client, 'AnimState', 'SetLightOverride')[0],
    symbolAddColour: args(client, 'AnimState', 'SetSymbolAddColour'),
    scrapbookAnim: written(client, 'inst', 'scrapbook_anim'),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius,
      height,
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: {
      max: args(master, 'components.health', 'SetMaxHealth')[0],
      min: args(master, 'components.health', 'SetMinHealth')[0],
      nofadeout: written(master, 'components.health', 'nofadeout'),
      regen: tuning.LUNAR_GRAZER_HEALTH_REGEN,
      meltThreshold: tuning.LUNAR_GRAZER_MELT_HEALTH_THRESHOLD,
    },
    combat: {
      damage: args(master, 'components.combat', 'SetDefaultDamage')[0],
      range: args(master, 'components.combat', 'SetRange'),
      attackPeriod: args(master, 'components.combat', 'SetAttackPeriod')[0],
      retargetPeriod: args(master, 'components.combat', 'SetRetargetFunction')[0],
      hiteffectsymbol: written(master, 'components.combat', 'hiteffectsymbol'),
      wakeRange: tuning.LUNAR_GRAZER_WAKE_RANGE,
      aggroRange: tuning.LUNAR_GRAZER_AGGRO_RANGE,
      deaggroRange: tuning.LUNAR_GRAZER_DEAGGRO_RANGE,
    },
    planarDamage: args(master, 'components.planardamage', 'SetBaseDamage')[0],
    explosiveResist: args(master, 'components.damagetyperesist', 'AddResist').filter(
      value => typeof value !== 'object',
    ),
    locomotor: {
      walkspeed: written(master, 'components.locomotor', 'walkspeed'),
      triggersCreep: args(master, 'components.locomotor', 'SetTriggersCreep')[0],
      softstop: written(master, 'components.locomotor', 'softstop'),
      pathcaps: written(master, 'components.locomotor', 'pathcaps'),
    },
    gestaltcapturable: {
      level: args(master, 'components.gestaltcapturable', 'SetLevel')[0],
      planar: args(master, 'components.gestaltcapturable', 'SetIsPlanar')[0],
    },
    cloudSleep: { grogginess: tuning.LUNAR_GRAZER_GROGGINESS, knockoutTime: tuning.LUNAR_GRAZER_KNOCKOUTTIME },
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brainModule: args(master, 'inst', 'SetBrain')[0],
    brain: {
      period: 0.5,
      strafeInnerDist: tuning.LUNAR_GRAZER_ATTACK_RANGE,
      strafeOuterDist: tuning.LUNAR_GRAZER_ATTACK_RANGE + 2,
      wanderDist: snapshot.declarations.brainConstants['brains/lunar_grazer_brain.lua'].WANDER_DIST,
    },
    children: {
      cloud: 'lunar_goop_cloud_fx',
      trail: 'lunar_goop_trail_fx',
      core: {
        prefab: 'lunar_grazer_core_fx',
        tags: tags(coreClient),
        facings: facings(coreClient),
        clip: args(coreClient, 'AnimState', 'PlayAnimation')[0],
        followSymbol: anyEntity(master, 'call', 'Follower', 'FollowSymbol')[0].args[1],
      },
      debris: {
        prefab: 'lunar_grazer_debris',
        tags: tags(debrisClient),
        clip: args(debrisClient, 'AnimState', 'PlayAnimation')[0],
        physics: {
          mass: args(debrisClient, 'Physics', 'SetMass')[0],
          friction: args(debrisClient, 'Physics', 'SetFriction')[0],
          damping: args(debrisClient, 'Physics', 'SetDamping')[0],
          restitution: args(debrisClient, 'Physics', 'SetRestitution')[0],
          sphere: args(debrisClient, 'Physics', 'SetSphere')[0],
          collisionGroup: args(debrisClient, 'Physics', 'SetCollisionGroup')[0],
          collisionMask: args(debrisClient, 'Physics', 'SetCollisionMask'),
        },
        symbolMultColour: args(debrisClient, 'AnimState', 'SetSymbolMultColour'),
        symbolLightOverride: args(debrisClient, 'AnimState', 'SetSymbolLightOverride'),
        symbolBloom: args(debrisClient, 'AnimState', 'SetSymbolBloom')[0],
      },
    },
    ...constants,
    sounds: allSounds,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...persistRegistrations(instance, ['OnSave', 'OnLoad']),
      { target: 'inst', name: 'OnLoadPostPass', kind: 'write', parameters: [instance], returnType: 'void' },
      { target: 'inst', name: 'OnEntitySleep', kind: 'write', parameters: [instance], returnType: 'void' },
      { target: 'inst', name: 'OnEntityWake', kind: 'write', parameters: [instance], returnType: 'void' },
      { target: 'inst', name: 'OnRemoveEntity', kind: 'write', parameters: [instance], returnType: 'void' },
    ],
    localContracts: {
      // lunar_goop_trail_fx.lua, not ported: a trail is a plain prefab instance whose SetVariation and Dissipate the
      // grazer calls.
      RecycleTrail: { parameters: [instance, 'PrefabInstance'], returnType: 'void' },
      SpawnTrail: { parameters: [instance, 'number', 'number', 'Vector3 | undefined'], returnType: 'void' },
      StartTracking: { parameters: [instance], returnType: 'void' },
      StopTracking: { parameters: [instance], returnType: 'void' },
      HideDebris: { parameters: [instance], returnType: 'void' },
      ShowDebris: { parameters: [instance], returnType: 'void' },
      ScatterDebris: { parameters: [instance], returnType: 'void' },
      TossDebris: { parameters: [instance], returnType: 'void' },
      DropDebris: { parameters: [instance], returnType: 'void' },
      // The cloud's victims: players and sleepers, which carry the protection task.
      OnClearCloudProtection: { parameters: ['PrefabInstance'], returnType: 'void' },
      SetCloudProtection: { parameters: [instance, 'PrefabInstance', 'number'], returnType: 'void' },
      StartCloudTask: { parameters: [instance], returnType: 'void' },
      StopCloudTask: { parameters: [instance], returnType: 'void' },
      EnableCloud: { parameters: [instance, 'boolean | undefined'], returnType: 'void' },
      IsCloudEnabled: { parameters: [instance], returnType: 'boolean' },
      IsTargetSleeping: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      // Asleep in debris: the nearest player in wake range or nil; awake: a player or sleeper and true, or nothing.
      RetargetFn: { parameters: [instance], returnType: 'CombatInst | undefined | [CombatInst, true]' },
      KeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      // gestaltcapturable.lua OnCaptured(obj, doer): the capturing gestalt and who threw it.
      OnCaptured: { parameters: [instance, 'PrefabInstance', 'PrefabInstance | undefined'], returnType: 'void' },
      // lunarrift_portal.lua calls it on the grazers it spawns, with a delay before they rise.
      OnSpawnedBy: { parameters: [instance, 'PrefabInstance', 'number'], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
      corefn: { parameters: [], returnType: core },
      debrisfn: { parameters: [], returnType: debris },
    },
  });
}

export default { prefab: 'lunar_grazer', profile, config, signatures };
