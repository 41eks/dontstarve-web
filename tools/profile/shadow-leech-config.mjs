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
import { byName, replayOps, sounds } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** ../shadow_leech's instance class. */
const instance = 'ShadowLeechInstance';
/** daywalker.lua's instance, not ported: the leech only calls its leech methods (ShadowLeechDaywalker). */
const daywalker = 'ShadowLeechDaywalker';
const clips = () => bankClips('anim/shadow_leech.zip', 'shadow_leech');
/** A clip's frame count in the mirrored bank, the same in every facing. */
const bankFrames = clip => {
  const counts = new Set(
    clips()
      .get(clip)
      .entries.map(entry => entry.frames),
  );
  if (counts.size !== 1) {
    throw new Error(`Expected one frame count for shadow_leech's ${clip}`);
  }
  return [...counts][0];
};
const tuning = ['SHADOW_LEECH_HEALTH', 'SHADOW_LEECH_RUNSPEED', 'SANITYAURA_MED'];
const master = (name, seed, options = {}) => ({ name, master: true, seed, tuning, stategraph: true, ...options });
/** The daywalker the leech tracks, with the leech methods daywalker.lua 250-372 gives it. */
const daywalkerAt = (x, z = 0) => ({
  id: 'daywalker1',
  position: [x, 0, z],
  rotation: 90,
  tags: ['daywalker', 'epic', 'largecreature'],
  methods: ['StartTrackingLeech', 'AttachLeech', 'OnAttachmentInterrupted'],
});
/**
 * A MasterSim replay on open ground at tick 90 with math.random() fixed at .5 unless given. The original
 * entitytracker.lua holds the daywalker an instance function or step tracks.
 */
const replay = (name, seed, { declarations, setup, random = 0.5, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    ...(setup ? { steps: setup } : {}),
    sourceComponents: ['entitytracker'],
    queries: { health: { IsDead: false } },
    replay: {
      world: true,
      scheduler: true,
      random,
      startTick: 90,
      trackTeleport: true,
      requires: ['physics', 'mathutil'],
      entities: [],
      ...options,
    },
  });

/**
 * prefabs/shadow_leech.lua fn. The client adds transparentonsanity (off dedicated servers) and returns at the pristine
 * boundary; MasterSim adds entitytracker, sanityaura, health, combat, lootdropper, locomotor, SGshadow_leech and
 * shadow_leechbrain. daywalker.lua spawns the leeches and attaches them; its side is a replay target here.
 */
const profile = {
  file: 'prefabs/shadow_leech.lua',
  scenes: standardScenes('shadow_leech', {
    attackerTags: ['crazy'],
    chains: ['combat'],
    prefabFiles: ['prefabs/nightmarefuel.lua', 'prefabs/queen_torch.lua', 'prefabs/shadow_leech.lua'],
    animations: { nightmarefuel: ['nightmarefuel.zip'], shadow_leech: ['shadow_leech.zip'] },
    extraModules: [
      'behaviours/runaway',
      'components/lootdropper',
      'behaviours/leash',
      'behaviours/faceentity',
      'behaviours/wander',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil'],
  replayAnimationSeconds: () => clipSeconds(clips(), 'shadow_leech'),
  brainConstants: ['JUMP_DIST'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      declarations: true,
      sanityObserver: { crazy: true },
      steps: [{ field: ['sanityaura', 'aurafn', 'self', 'sanity-observer'] }],
    }),
    // The instance functions daywalker.lua and the graph call, on a tracked daywalker.
    master('master-daywalker', 43, {
      queries: { entitytracker: { GetEntity: 'tagged:daywalker' } },
      instanceMethods: ['ForceFacePoint'],
      // A sane observer feels no aura.
      sanityObserver: { crazy: false },
      steps: [
        { field: ['sanityaura', 'aurafn', 'self', 'sanity-observer'] },
        { call: ['OnLoadPostPass'] },
        { call: ['ToggleBrain', false] },
        { call: ['ToggleBrain', true] },
        { call: ['OnSpawnFor', 'tagged:daywalker', 0.4] },
        { call: ['OnFlungFrom', 'tagged:daywalker', 1.5, false] },
      ],
    }),
    // Frame counts of the shadow_leech bank: idle 39, spawn 52, jump_pre 7, jump 23, flail_loop 12, flail_pst 14,
    // attach_loop 39, toss 26, disappear 15, appear 24, run_pre 8, run_loop 12, run_pst 12. An animover pushed at
    // tick T reaches the graph at T + 1, as SGManager queues events.
    //
    // daywalker.lua SpawnLeeches: OnSpawnFor tracks the daywalker 4 units away, hides the leech for the 0.4 s delay;
    // spawn removes noattack at frame 35 and idles on animover. The brain's jumps while busy are ignored; once idle
    // the jump runs jump_pre facing the daywalker, then jump, whose frame 11 / 12 TryAttach find it too far, then
    // flail for three loops and flail_pst.
    replay('replay-spawn', 60, {
      declarations: true,
      entities: [daywalkerAt(4)],
      steps: [
        { instanceCall: 'OnSpawnFor', args: ['daywalker1', 0.4] },
        { advance: 67 },
        { animationDone: 'animover' },
        { advance: 14 },
        { advance: 7 },
        { animationDone: 'animover' },
        { advance: 23 },
        { animationDone: 'animover' },
        { advance: 37 },
        { advance: 14 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A load: OnLoadPostPass gives the tracked daywalker back its leech. Jumping onto it 1.5 units away, frame 11's
    // TryAttach calls AttachLeech, whose SetLeechAttached (daywalker.lua 261-265) enters attached: the brain stops.
    // OnFlungFrom throws it back: attached's onexit restarts the brain and tells the daywalker; flung removes
    // noattack at frame 18 and flails. A second fling without a speed in a random direction, while it still flails: on
    // tick 35 of flail's 36 tick timeout, so that the fling and the timeout are not on the same tick.
    replay('replay-attach-fling', 61, {
      entities: [daywalkerAt(1.5)],
      setup: [],
      steps: [
        { componentCall: ['entitytracker', 'TrackEntity', 'daywalker', 'daywalker1'] },
        { instanceCall: 'OnLoadPostPass' },
        { advance: 1 },
        { advance: 7 },
        { animationDone: 'animover' },
        { advance: 12 },
        { goToState: 'attached' },
        { advance: 20 },
        { instanceCall: 'OnFlungFrom', args: ['daywalker1', 1.5, false] },
        { advance: 26 },
        { animationDone: 'animover' },
        { advance: 36 },
        { instanceCall: 'OnFlungFrom', args: ['daywalker1', 'nil', true] },
        { advance: 3 },
      ],
    }),
    // attacked enters hit; frame 12 adds noattack, so a second attacked is ignored. The animover teleports up to
    // 8 units from the daywalker's side on passable ground and appears, which drops temp_invincible at frame 17.
    // Without a daywalker and on impassable ground the four tries fail and it appears where it was.
    replay('replay-hit', 62, {
      stategraphOnly: true,
      entities: [daywalkerAt(10)],
      steps: [
        { componentCall: ['entitytracker', 'TrackEntity', 'daywalker', 'daywalker1'] },
        { event: 'attacked', data: { damage: 10 } },
        { advance: 13 },
        { event: 'attacked', data: { damage: 10 } },
        { advance: 2 },
        { animationDone: 'animover' },
        { advance: 24 },
        { animationDone: 'animover' },
        { advance: 2 },
        { componentCall: ['entitytracker', 'ForgetEntity', 'daywalker'] },
        { ocean: true },
        { event: 'attacked', data: { damage: 10 } },
        { advance: 15 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // death drops the nightmarefuel loot 1 unit up, stops persisting and removes the leech on animover.
    replay('replay-death', 63, {
      stategraphOnly: true,
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 15 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // The daywalker 10 units away: Leash runs to it (AddRunStates with delaystart runs forward at frame 6). It comes
    // within JUMP_DIST: the running leech jumps.
    replay('replay-leash', 64, {
      entities: [daywalkerAt(10)],
      steps: [
        { componentCall: ['entitytracker', 'TrackEntity', 'daywalker', 'daywalker1'] },
        { advance: 11 },
        { animationDone: 'animover' },
        { advance: 12 },
        { moveTarget: ['daywalker1', 5, 0, 0] },
        { advance: 21 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // No daywalker: Leash and FaceEntity fail and Wander runs it about (OnLocomote(true, false) has only run
    // states); when Wander stops, run_stop plays run_pst and idles on animqueueover. spawn_delay without a delay
    // waits math.random().
    replay('replay-wander', 65, {
      steps: [
        { advance: 86 },
        { animationDone: 'animover' },
        { advance: 102 },
        { animationDone: 'animqueueover' },
        { advance: 2 },
        { goToState: 'spawn_delay' },
        { advance: 16 },
        { advance: 52 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // The daywalker is removed between the brain's jump (tick 1) and the graph handling it: jump_pre keeps no target,
    // so jump leaps 6 units along the rotation and TryAttach has nothing to attach to. entitytracker forgot it on
    // onremove, so Wander takes over. A second daywalker is removed during jump_pre: onupdate drops it. (The animover
    // would then hand jump the last position, a Vector3 that is no entity, and SGshadow_leech.lua:244 fails on a nil
    // dist; the replay stops before it.)
    replay('replay-target-lost', 66, {
      entities: [daywalkerAt(4), { ...daywalkerAt(4), id: 'daywalker2' }],
      steps: [
        { componentCall: ['entitytracker', 'TrackEntity', 'daywalker', 'daywalker1'] },
        { advance: 1 },
        { removeTarget: 'daywalker1' },
        { targetEvent: ['daywalker1', 'onremove'] },
        { advance: 8 },
        { animationDone: 'animover' },
        { advance: 24 },
        { animationDone: 'animover' },
        { advance: 37 },
        { advance: 14 },
        { animationDone: 'animover' },
        { advance: 2 },
        { componentCall: ['entitytracker', 'TrackEntity', 'daywalker', 'daywalker2'] },
        { advance: 16 },
        { removeTarget: 'daywalker2' },
        { advance: 3 },
      ],
    }),
  ],
  typeImports: [
    ['PrefabInstance', '../prefabInstance'],
    [instance, '../shadow_leech'],
    [daywalker, '../shadow_leech'],
  ],
};

/** The value of a `{ expression }` tree argument, such as a period or a distance. */
const literal = argument => Number(argument.expression);

/**
 * SGshadow_leech.lua's literals, each checked against what the replays recorded: TryAttach's reach (22), jump's
 * target-less leap (233) and speed (244: distance over 11 frames, at most 16.5) slowed to .35 at frame 15 (259),
 * flung's backward speed (348) slowed at frame 18 (358), flail's three loops (288), hit's four teleport tries
 * (114-116: radius GetRandomMinMax(4 - k, 8), ±45° from the daywalker's side) and death's loot height (166).
 */
const graphConstants = {
  attachDistance: 1.8,
  jump: { forwardDistance: 6, maxSpeed: 16.5, speedFrames: 11, landSpeedMult: 0.35 },
  flungSpeed: -10,
  flailLoops: 3,
  hitTeleport: { tries: 4, maxRadius: 8, spreadDegrees: 45 },
  deathLootHeight: 1,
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
  const groups = ops(client, 'Physics', 'SetCollisionGroup').map(op => op.args[0]);
  const masks = ops(client, 'Physics', 'SetCollisionMask').map(op => op.args);
  const auras = [master, recordings['master-daywalker']].map(
    recording => args(recording, 'components.sanityaura', 'aurafn', { kind: 'return' })[0],
  );
  const brain = snapshot.declarations.brains.modules.find(module => module.file === 'brains/shadow_leechbrain.lua');
  const root = brain.trees[0].root;
  const guarded = root.arguments[0].entries[0].value.arguments[2];
  // The guarded children: RunAwayFromQueenTorch, the jump and the leash.
  const leash = guarded.arguments[0].entries[2].value;
  const velocities = name =>
    replayOps(recordings[name], 'Physics', 'call', 'SetMotorVelOverride').map(op => Number(op.args[0].toFixed(4)));
  const flail = replayOps(recordings['replay-spawn'], 'sg', 'setTimeout')
    .filter(op => op.name === 'flail')
    .map(op => op.args[0]);
  const teleports = replayOps(recordings['replay-hit'], 'Physics', 'call', 'Teleport').map(op => op.args);
  const [lootPoint] = replayOps(recordings['replay-death'], 'components.lootdropper', 'call', 'DropLoot').map(
    op => op.args[0],
  );
  const attaches = name =>
    recordings[name].replay.operations.filter(op => op.target === 'target.daywalker1' && op.name === 'AttachLeech');
  const allSounds = [...new Set(snapshot.recordings.filter(recording => recording.replay).flatMap(sounds))].sort();
  const { jump } = graphConstants;
  const leap = Math.min(jump.maxSpeed, jump.forwardDistance / (jump.speedFrames / 30));
  if (
    archiveName(animation) !== 'shadow_leech.zip' ||
    bank !== build ||
    facings(client) !== 6 ||
    loop !== true ||
    args(master, 'inst', 'SetStateGraph')[0] !== 'SGshadow_leech' ||
    snapshot.declarations.stategraphs[0].graphs[0].initialState !== 'idle' ||
    root.call !== 'PriorityNode' ||
    guarded.call !== 'PriorityNode' ||
    leash.call !== 'Leash' ||
    // MakeCharacterPhysics' group and mask, then shadow_leech.lua 67-71's SANITY group colliding with SANITY and
    // WORLD.
    groups.length !== 2 ||
    masks.length !== 2 ||
    masks[1][0] !== groups[1] ||
    // CalcSanityAura: -SANITYAURA_MED to a crazy observer, nothing to a sane one.
    JSON.stringify(auras) !== JSON.stringify([-tuning.SANITYAURA_MED, 0]) ||
    // jump: 4 units in 11 frames, slowed to .35; the target-less leap; flung at -10 · 1.5, slowed to .35.
    JSON.stringify(velocities('replay-spawn')) !==
      JSON.stringify(
        [4 / (jump.speedFrames / 30), (4 / (jump.speedFrames / 30)) * jump.landSpeedMult].map(v =>
          Number(v.toFixed(4)),
        ),
      ) ||
    velocities('replay-target-lost')[0] !== Number(leap.toFixed(4)) ||
    JSON.stringify(velocities('replay-attach-fling').slice(1, 4)) !==
      JSON.stringify([
        graphConstants.flungSpeed * 1.5,
        graphConstants.flungSpeed * 1.5 * 0.35,
        graphConstants.flungSpeed,
      ]) ||
    flail[0] !== (bankFrames('flail_loop') / 30) * graphConstants.flailLoops ||
    // hit: k = 1 lands GetRandomMinMax(3, 8) = 5.5 units out on the side away from the daywalker; impassable ground
    // keeps the leech where it is.
    teleports.length !== 1 ||
    teleports[0][0] !== -5.5 ||
    lootPoint.y !== graphConstants.deathLootHeight ||
    // TryAttach reaches the daywalker 1.5 units away, not 4.
    attaches('replay-attach-fling').length !== 1 ||
    attaches('replay-spawn').length !== 0
  ) {
    throw new Error('Unsupported shadow_leech configuration');
  }
  const bank_clips = clips();
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build: `${build}.zip`,
    initialClip,
    loop,
    facings: 6,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: bank_clips, facings: 6 }),
    clipSeconds: clipSeconds(new Map([...bank_clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    multColour: args(client, 'AnimState', 'SetMultColour'),
    // transparentonsanity, off dedicated servers: the alpha it reaches and its oscillation.
    transparentOnSanity: {
      mostAlpha: written(client, 'components.transparentonsanity', 'most_alpha'),
      oscAmp: written(client, 'components.transparentonsanity', 'osc_amp'),
    },
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius,
      height,
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      collisionGroup: groups[1],
      collisionMask: masks[1],
    },
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: {
      max: args(master, 'components.health', 'SetMaxHealth')[0],
      nofadeout: written(master, 'components.health', 'nofadeout'),
    },
    loot: args(master, 'components.lootdropper', 'SetLoot')[0],
    locomotor: {
      runspeed: written(master, 'components.locomotor', 'runspeed'),
      triggersCreep: args(master, 'components.locomotor', 'SetTriggersCreep')[0],
      pathcaps: written(master, 'components.locomotor', 'pathcaps'),
    },
    sanityAuraCrazy: -tuning.SANITYAURA_MED,
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brainModule: args(master, 'inst', 'SetBrain')[0],
    brain: {
      period: literal(root.arguments[1]),
      jumpPeriod: literal(guarded.arguments[1]),
      jumpDistance: snapshot.declarations.brainConstants.JUMP_DIST,
      leash: {
        maxDist: literal(leash.arguments[2]),
        returnDist: literal(leash.arguments[3]),
        running: leash.arguments[4].expression === 'true',
      },
    },
    ...graphConstants,
    sounds: allSounds,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      // sanityaura.lua GetAura: aurafn(inst, observer), the observer a player with sanity.
      {
        target: 'components.sanityaura',
        name: 'aurafn',
        kind: 'write',
        parameters: [instance, 'PrefabInstance'],
        returnType: 'number',
      },
      { target: 'inst', name: 'OnLoadPostPass', kind: 'write', parameters: [instance], returnType: 'void' },
    ],
    localContracts: {
      CalcSanityAura: { parameters: [instance, 'PrefabInstance'], returnType: 'number' },
      ToggleBrain: { parameters: [instance, 'boolean'], returnType: 'void' },
      StartTrackingDaywalker: { parameters: [instance, daywalker], returnType: 'void' },
      OnSpawnFor: { parameters: [instance, daywalker, 'number'], returnType: 'void' },
      OnFlungFrom: {
        parameters: [instance, daywalker, 'number | undefined', 'boolean | undefined'],
        returnType: 'void',
      },
      OnLoadPostPass: { parameters: [instance], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'shadow_leech', profile, config, signatures };
