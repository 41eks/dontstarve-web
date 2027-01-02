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
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'PrefabInstance';
const tuning = [
  'GRASSGEKKO_LIFE',
  'GRASSGEKKO_RUN_SPEED',
  'GRASSGEKKO_WALK_SPEED',
  'GRASSGEKKO_REGROW_TIME',
  'MIN_CATNAP_INTERVAL',
  'MAX_CATNAP_INTERVAL',
  'MIN_CATNAP_LENGTH',
  'MAX_CATNAP_LENGTH',
  'PLANTMOB_BURNTIME_MULT',
  'PLANTMOB_FIRE_DAMAGE_SCALE',
  'HAUNT_PANIC_TIME_SMALL',
];
const master = (name, seed, options = {}) => ({ name, master: true, seed, stategraph: true, tuning, ...options });
/**
 * A MasterSim replay on open ground at tick 90, with math.random() fixed at .5 and no entities unless given. The
 * gekko is awake, unfrozen and not thawing unless `freezable` answers otherwise.
 */
const replay = (
  name,
  seed,
  { declarations, players = [], freezable = { IsFrozen: false, IsThawing: false }, ...options },
) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    state: { isday: true },
    queries: {
      freezable,
      sleeper: { IsAsleep: false },
      drownable: { GetFallingReason: 'nil' },
    },
    // AllPlayers, which grassgekkobrain.lua's second RunAway searches with FindClosestPlayer.
    players,
    // commonstates.lua spawn_electrocute_fx: the FX prefab is a bare entity.
    spawnStubs: ['electrocute_fx'],
    // componentutil.lua: CanEntityBeElectrocuted (CommonHandlers.OnAttacked, OnElectrocute) and EntityHasCorpse.
    replay: { world: true, random: 0.5, startTick: 90, requires: ['componentutil'], entities: [], ...options },
  });

/**
 * prefabs/grassgekko.lua fn. The client returns at the pristine boundary. The MasterSim scenarios draw the sleeper's
 * test period and the catnap interval and length from two seeds, run the timer listener and OnLoad with and without a
 * growing tail, and run SleepTest, WakeTest and the playerprox near callback on their guard branches.
 */
const profile = {
  file: 'prefabs/grassgekko.lua',
  scenes: standardScenes('grassgekko', {
    attackerUserid: 'KU_attacker',
    chains: ['combat', 'freeze', 'ignite', 'sinking'],
    // Until it has been washed ashore.
    sinkFor: 400,
    prefabFiles: [
      'prefabs/grassgekko.lua',
      'prefabs/grassgekkoherd.lua',
      'prefabs/meats.lua',
      'prefabs/cutgrass.lua',
      'prefabs/ash.lua',
    ],
    animations: { grassgecko: ['grassgecko.zip'], cutgrass: ['cutgrass.zip'], plant_meat: ['plant_meat.zip'] },
    extraModules: [
      'components/lootdropper',
      'behaviours/wander',
      'behaviours/faceentity',
      'behaviours/runaway',
      'behaviours/leash',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util'],
  // brains/grassgekkobrain.lua: the RunAway distances and the herd wander distance (GetWanderDistFn).
  brainConstants: ['AVOID_PLAYER_DIST', 'AVOID_PLAYER_STOP', 'AVOID_DIST', 'AVOID_STOP', 'MAX_WANDER_DIST'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      // ontimerdone ignores other timers; growTail marks the regrowth the idle state starts. No growTail timer: OnLoad
      // keeps the tail.
      steps: [
        { event: ['timerdone', { name: 'other' }] },
        { event: ['timerdone', { name: 'growTail' }] },
        { call: ['OnLoad', {}] },
      ],
    }),
    // A second seed draws a different testperiod, nap_interval and nap_length.
    master('master-seed', 43),
    // A saved growTail timer hides the tail on load.
    master('master-load-tail', 44, {
      steps: [{ component: ['timer', 'StartTimer', 'growTail', 960] }, { call: ['OnLoad', {}] }],
    }),
    // last_wake_time is the construction time 0. Before nap_interval SleepTest refuses; after it, it draws nap_length
    // and records last_sleep_time. WakeTest refuses until nap_length has passed, then draws nap_interval.
    master('master-catnap', 45, {
      queries: { playerprox: { IsPlayerClose: false } },
      state: { israining: false },
      steps: [
        { time: 10, run: ['sleeper', 'SetSleepTest', 'self'] },
        { time: 200, run: ['sleeper', 'SetSleepTest', 'self'] },
        { time: 210, run: ['sleeper', 'SetWakeTest', 'self'] },
        { time: 300, run: ['sleeper', 'SetWakeTest', 'self'] },
      ],
    }),
    // A nearby player keeps it awake and wakes it; rain wakes it at once.
    master('master-player-rain', 46, {
      queries: { playerprox: { IsPlayerClose: true }, sleeper: { IsAsleep: true } },
      state: { israining: true },
      steps: [
        { time: 200, run: ['sleeper', 'SetSleepTest', 'self'] },
        { time: 1, run: ['sleeper', 'SetWakeTest', 'self'] },
        { run: ['playerprox', 'SetOnPlayerNear', 'self'] },
      ],
    }),
    // Animation completion follows the grassgecko bank's frame counts (idle_loop 51, walk_pre 5, walk_loop 18,
    // tail_off 10, run_loop 12, hit 12, tail_regrow 24, sleep_pre 54, sleep_loop 54, sleep_pst 20, gecko_pop 60,
    // death 22, shock_pst 9). An animover pushed at tick T reaches the graph at T + 1, as SGManager queues events.
    //
    // No threat, a herd 4 units away: the idle loop restarts on animover. Wander waits 1 + .5 * 3 seconds, walks
    // inside the herd's 8 units (GetWanderDistFn), then holds: the locomote handler leaves walk straight for idle.
    // walk_loop ends before its frame-23 footstep, so each loop plays frames 1, 8 and 15.
    replay('replay-wander', 47, {
      declarations: true,
      locations: { herd: [4, 0, 0] },
      steps: [
        { advance: 51 },
        { animationDone: 'animover' },
        { advance: 32 },
        ...Array.from({ length: 5 }, () => [{ animationDone: 'animover' }, { advance: 19 }]).flat(),
        { animationDone: 'animover' },
        { advance: 12 },
      ],
    }),
    // A herd 20 units away is beyond GetWanderDistFn's 8: Wander walks home with GoToPoint.
    replay('replay-wander-home', 48, {
      locations: { herd: [20, 0, 0] },
      steps: [{ advance: 14 }, { animationDone: 'animover' }, { advance: 3 }],
    }),
    // The threat leaves while it runs: RunAway fails, Wander's first visit stops the locomotor, and locomote takes the
    // running gekko through run_stop to idle.
    replay('replay-flee-stop', 56, {
      entities: [{ id: 'hunter', position: [3, 0, 0], tags: ['scarytoprey'] }],
      steps: [
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 4 },
        { removeTarget: 'hunter' },
        { advance: 13 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A scarytoprey 3 units away: RunAway runs, so locomote enters scare. Frame 3 plays tail_off, frame 4 drops cutgrass
    // and starts growTail; tail_off ends before frame 15, so animover enters run and onexit hides the tail. run_loop
    // ends before its frame-15 and frame-23 footsteps. A hit leaves for run at frame 5. sg.mem.burn_on_electrocute
    // shortens electrocute to ELECTROCUTE_SHORT_DURATION; its onexit ignites, and electrocute_pst's frame 4 scares it
    // again without a tail to drop.
    replay('replay-scare', 49, {
      entities: [{ id: 'hunter', position: [3, 0, 0], tags: ['scarytoprey'] }],
      steps: [
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 13 },
        { animationDone: 'animover' },
        { advance: 1 },
        { event: 'attacked', data: { damage: 10 } },
        { advance: 7 },
        { event: 'electrocute', data: {} },
        { advance: 28 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // timerdone growTail marks the regrowth; the next idle enters regrow_tail, which shows the tail, then idle. The
    // last tick lets SGManager handle the locomote the brain pushes when Wander walks again.
    replay('replay-regrow', 50, {
      steps: [
        { event: 'timerdone', data: { name: 'growTail' } },
        { advance: 51 },
        { animationDone: 'animover' },
        { advance: 24 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // gotosleep, sleep_pre's frame-15 sound, sleeping's two sounds twice, then onwakeup: wake's frame-1 check finds
    // no running intent and frame 12 returns to idle before sleep_pst ends.
    replay('replay-sleep', 51, {
      steps: [
        { event: 'gotosleep' },
        { advance: 55 },
        { animationDone: 'animover' },
        { advance: 55 },
        { animationDone: 'animover' },
        { advance: 5 },
        { event: 'onwakeup' },
        { advance: 14 },
      ],
    }),
    // Asleep next to a threat: RunAway's locomote is ignored while busy, and wake's frame-1 check enters scare.
    replay('replay-wake-scared', 52, {
      entities: [{ id: 'hunter', position: [3, 0, 0], tags: ['scarytoprey'] }],
      steps: [{ event: 'gotosleep' }, { advance: 3 }, { event: 'onwakeup' }, { advance: 3 }],
    }),
    // grass.lua's morph enters emerge. A player within 7 makes it face away; frames 12 and 32 play sounds, frame 45
    // drops noelectrocute, an animover before the clip ends is ignored, and the one at its end enters idle.
    replay('replay-emerge-player', 53, {
      nearestPlayer: 'player',
      players: [{ position: [5, 0, 0] }],
      entities: [{ id: 'player', position: [5, 0, 0], tags: ['player'] }],
      steps: [
        { goToState: 'emerge' },
        { advance: 46 },
        { event: 'animover' },
        { advance: 14 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // Frozen by freezable: freeze enters frozen, which stays while IsFrozen; onthaw enters thaw (frozen's onexit keeps
    // the swap_frozen symbol while thawing), and unfreeze leaves for hit, which the graph has.
    replay('replay-freeze', 57, {
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 2 },
      ],
    }),
    // With no player near, emerge turns to math.random(360).
    replay('replay-emerge-alone', 54, { steps: [{ goToState: 'emerge' }, { advance: 2 }] }),
    // death: death's frame-3 and frame-9 sounds, then OnCorpseDeathAnimOver on animover.
    replay('replay-death', 55, {
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 23 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
  ],
  typeImports: [
    [instance, '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

/** A catnap value the recording drew with math.random(low, high): an integer in that range. */
function drawn(recording, name, low, high) {
  const values = ops(recording, 'inst', name, { kind: 'write' }).map(op => op.args[0]);
  if (!values.length || values.some(value => !Number.isInteger(value) || value < low || value > high)) {
    throw new Error(`Unexpected ${name} ${JSON.stringify(values)} in ${recording.scenario.name}`);
  }
  return values;
}

function config(snapshot) {
  const [client, master, seed, loadTail, catnap] = snapshot.recordings;
  const { tuning } = master;
  const distances = snapshot.declarations.brainConstants;
  const root = snapshot.declarations.brains.modules.find(module => module.file === 'brains/grassgekkobrain.lua')
    .trees[0].root;
  const period = Number(root.arguments[1].expression);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  // sleeper.testperiod = GetRandomWithVariance(12, 4); nap_interval starts at MAX_CATNAP_INTERVAL's range and
  // nap_length at MIN..MAX_CATNAP_LENGTH, redrawn by WakeTest and SleepTest.
  const periods = [master, seed].map(recording => written(recording, 'components.sleeper', 'testperiod'));
  const intervals = [master, seed, catnap].flatMap(recording =>
    drawn(recording, 'nap_interval', tuning.MIN_CATNAP_INTERVAL, tuning.MAX_CATNAP_INTERVAL),
  );
  const lengths = [master, seed, catnap].flatMap(recording =>
    drawn(recording, 'nap_length', tuning.MIN_CATNAP_LENGTH, tuning.MAX_CATNAP_LENGTH),
  );
  const [lootTable, loot] = args(master, 'global', 'SetSharedLootTable', { entity: null });
  const tail = ops(loadTail, 'inst', 'hasTail', { kind: 'write' }).map(op => op.args[0]);
  const [, , burnSymbol] = args(master, 'components.burnable', 'AddBurnFX');
  const burnTimes = firstArgs(ops(master, 'components.burnable', 'SetBurnTime'));
  if (
    root.call !== 'PriorityNode' ||
    !(period > 0) ||
    archiveName(animation) !== 'grassgecko.zip' ||
    build !== bank ||
    initialLoop !== undefined ||
    facings(client) !== 4 ||
    args(master, 'inst', 'SetStateGraph')[0] !== 'SGgrassgekko' ||
    periods.some(period => !(period >= 8 && period <= 16)) ||
    periods[0] === periods[1] ||
    new Set(intervals).size < 2 ||
    new Set(lengths).size < 2 ||
    lootTable !== snapshot.prefab ||
    written(master, 'components.health', 'fire_damage_scale') !== tuning.PLANTMOB_FIRE_DAMAGE_SCALE ||
    // MakeSmallBurnableCharacter's burn time, then the PLANTMOB_BURNTIME_MULT one.
    burnTimes.length !== 2 ||
    burnTimes[1] !== burnTimes[0] * tuning.PLANTMOB_BURNTIME_MULT ||
    // OnLoad with a growTail timer: hasTail true, then false with the tail symbol hidden.
    JSON.stringify(tail) !== '[true,false]' ||
    JSON.stringify(args(loadTail, 'AnimState', 'Hide')) !== '["tail"]'
  ) {
    throw new Error('Unsupported grassgekko configuration');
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
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetCapsule')[0] },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: args(master, 'components.health', 'SetMaxHealth')[0],
    hurtSound: args(master, 'components.combat', 'SetHurtSound')[0],
    runspeed: written(master, 'components.locomotor', 'runspeed'),
    walkspeed: written(master, 'components.locomotor', 'walkspeed'),
    loot: loot.map(([prefab, chance]) => ({ prefab, chance })),
    playerprox: args(master, 'components.playerprox', 'SetDist'),
    herdPrefab: args(master, 'components.herdmember', 'SetHerdPrefab')[0],
    // GetRandomWithVariance(12, 4).
    sleepTestPeriod: { base: 12, variance: 4 },
    catnap: {
      interval: [tuning.MIN_CATNAP_INTERVAL, tuning.MAX_CATNAP_INTERVAL],
      length: [tuning.MIN_CATNAP_LENGTH, tuning.MAX_CATNAP_LENGTH],
    },
    tailRegrowTime: tuning.GRASSGEKKO_REGROW_TIME,
    brain: {
      period,
      scaryToPrey: { see: distances.AVOID_PLAYER_DIST, safe: distances.AVOID_PLAYER_STOP },
      player: { see: distances.AVOID_DIST, safe: distances.AVOID_STOP },
      wanderDistance: distances.MAX_WANDER_DIST,
    },
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: burnTimes[1],
      symbol: burnSymbol,
    },
    fireDamageScale: written(master, 'components.health', 'fire_damage_scale'),
    freezable: { shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0] },
    propagator: propagator([master, seed], 'small'),
    hauntable: {
      panicable: written(master, 'components.hauntable', 'panicable'),
      cooldown: written(master, 'components.hauntable', 'cooldown'),
    },
    hauntPanicTime: tuning.HAUNT_PANIC_TIME_SMALL,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance, ['OnLoad']),
    localContracts: { fn: { parameters: [], returnType: instance } },
  });
}

export default { prefab: 'grassgekko', profile, config, signatures };
