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
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'BeeInstance';
const entity = 'PrefabInstance';
const tuning = [
  'BEE_HEALTH',
  'BEE_DAMAGE',
  'BEE_ATTACK_PERIOD',
  'BEE_ATTACK_RANGE',
  'BEE_ALLERGY_EXTRADAMAGE',
  'TOTAL_DAY_TIME',
  'HAUNT_CHANCE_HALF',
  'HAUNT_SMALL',
  'HAUNT_COOLDOWN_MEDIUM',
  'HAUNT_PANIC_TIME_SMALL',
];

/** Recorded methods the built-in recorder table lacks. */
const componentMethods = {
  combat: ['SetPlayerStunlock'],
  hauntable: ['Panic'],
};
/**
 * A single, dry, fresh bee that is not held: EnableBuzz and OnWake may start the buzz, and DoChangePrefab copies a
 * stack size of one, no moisture and full freshness.
 */
const queries = {
  inventoryitem: { IsHeld: false, GetMoisture: 0, IsWet: false },
  stackable: { IsStack: false },
  perishable: { GetPercent: 1 },
};
const master = (name, prefab, seed, options = {}) => ({
  name,
  prefab,
  master: true,
  seed,
  tuning,
  componentMethods,
  queries,
  // components/pollinator.lua runs as source: FindFlower, the POLLINATE action and catchbreath read its flowers.
  sourceComponents: ['pollinator'],
  // inst.sg records GoToState for the inventory callbacks.
  stategraph: true,
  ...options,
});

/** A character KillerRetarget and SpringBeeRetarget can target. */
const player = { id: 'player', tags: ['_combat', '_health', 'character'] };

/** Six flowers, each a replay entity with the flower prefab, ten units and more from the bee. */
const flowers = [
  { id: 'flower1', prefab: 'flower', position: [10, 0, 0], tags: ['flower'] },
  { id: 'flower2', prefab: 'flower', position: [11, 0, 0], tags: ['flower'] },
  { id: 'flower3', prefab: 'flower', position: [12, 0, 0], tags: ['flower'] },
  { id: 'flower4', prefab: 'flower', position: [13, 0, 0], tags: ['flower'] },
  { id: 'flower5', prefab: 'flower', position: [14, 0, 0], tags: ['flower'] },
  { id: 'flower6', prefab: 'flower', position: [15, 0, 0], tags: ['flower'] },
];

/**
 * A MasterSim replay of SGbee and the prefab's brain at tick 90 on open ground, in daylight outside the caves, with
 * math.random() fixed at .5 unless given and no other entities. knownlocations answers "home" with the bee's spawn
 * point, as the brains' OnInitializationComplete remembers it.
 */
const replay = (
  name,
  prefab,
  seed,
  {
    random = 0.5,
    declarations,
    state,
    setup,
    spawn = [],
    freezable = { IsFrozen: false, IsThawing: false },
    ...options
  },
) =>
  master(name, prefab, seed, {
    ...(declarations ? { declarations } : {}),
    // Construction steps before the replay, such as a haunt.
    ...(setup ? { steps: setup } : {}),
    state: { isday: true, iscaveday: true, ...state },
    queries: { ...queries, freezable, sleeper: { IsAsleep: false, IsInDeepSleep: false } },
    // commonstates.lua spawn_electrocute_fx: the FX prefab is a bare entity.
    spawnStubs: ['electrocute_fx', ...spawn],
    // componentutil.lua: CanEntityBeElectrocuted (CommonHandlers.TryElectrocuteOnAttacked, OnElectrocute).
    replay: {
      world: true,
      scheduler: true,
      // combat.lua's HasTarget, InCooldown, ValidateTarget, CanTarget, BattleCry, GiveUp and TryAttack.
      combat: true,
      random,
      startTick: 90,
      requires: ['componentutil', 'physics'],
      // SGbee's death, catchbreath, land, pollinate, sleep and frozen states call these directly.
      sources: ['ocean_util.lua'],
      locations: { home: [0, 0, 0] },
      // In daylight: the worker's IsNight test (not iscaveday or not IsInLight) fails.
      inLight: true,
      entities: [],
      ...options,
    },
  });

/**
 * prefabs/bee.lua: commonfn shared by workerbee ("bee") and killerbee. The clients return at the pristine boundary.
 * The MasterSim scenarios run the buzz toggle, entity sleep and wake, the allergy bonus, the net's work callback
 * without a catching inventory, the haunt callbacks, the worker's spring build and the killer's spawnedfromhaunt.
 */
const profile = {
  file: 'prefabs/bee.lua',
  scenes: standardScenes('bee', {
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: ['prefabs/bee.lua', 'prefabs/honey.lua', 'prefabs/stinger.lua'],
    animations: { bee: ['bee.zip'], honey: ['honey.zip'], stinger: ['stinger.zip'] },
    extraModules: [
      'components/lootdropper',
      'behaviours/chaseandattack',
      'behaviours/runaway',
      'behaviours/wander',
      'behaviours/doaction',
      'behaviours/findflower',
      'behaviours/panic',
      'behaviours/leash',
      'behaviours/avoidelectricfence',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'ocean_util'],
  // The chase, dodge, wander and share distances and times of each brain and of beecommon.lua.
  brainConstants: {
    'brains/beebrain.lua': [
      'MAX_CHASE_DIST',
      'MAX_CHASE_TIME',
      'RUN_AWAY_DIST',
      'STOP_RUN_AWAY_DIST',
      'MAX_WANDER_DIST_BEE_BEACON',
    ],
    'brains/killerbeebrain.lua': ['MAX_CHASE_DIST', 'MAX_CHASE_TIME', 'RUN_AWAY_DIST', 'STOP_RUN_AWAY_DIST'],
    'brains/beecommon.lua': ['MAX_WANDER_DIST', 'SHARE_TARGET_DIST', 'MAX_TARGET_SHARES'],
  },
  scenarios: [
    { name: 'bee-client', prefab: 'bee', master: false, seed: 42 },
    { name: 'killerbee-client', prefab: 'killerbee', master: false, seed: 42 },
    master('bee-master', 'bee', 42, {
      // DoChangePrefab's puff: a bare entity.
      spawnStubs: ['small_puff'],
      steps: [
        // EnableBuzz: off kills the buzz loop; on, unheld and awake, plays it again.
        { call: ['EnableBuzz', false] },
        { call: ['EnableBuzz', true] },
        // OnEntitySleep kills the buzz; OnEntityWake restarts it while buzzing.
        { call: ['OnEntitySleep'] },
        { call: ['OnEntityWake'] },
        // combat.bonusdamagefn: BEE_ALLERGY_EXTRADAMAGE against an allergic target, 0 otherwise.
        { field: ['combat', 'bonusdamagefn', 'self', 'tagged:allergictobees', 10] },
        { field: ['combat', 'bonusdamagefn', 'self', 'tagged:player', 10] },
        // A net's finishing work on a worker without an inventory: only detachchild.
        { work: ['SetOnFinishCallback'] },
        // A catching worker: the sounds stop and its inventory takes the bee at the bee's position.
        { work: ['SetOnFinishCallback'], worker: 'catcher' },
        // MakeSmallPerishableCreature's inventory callbacks: picked up, it starts perishing and OnPickedUp idles and
        // silences it; dropped, it stops perishing and OnDropped restarts the buzz, catches its breath and resets the
        // net work.
        { run: ['inventoryitem', 'SetOnPutInInventoryFn', 'self', 'tagged:player'] },
        { run: ['inventoryitem', 'SetOnDroppedFn', 'self'] },
        // MakeHauntableChangePrefab: math.random() above HAUNT_CHANCE_HALF fails the haunt.
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'], random: 0.9 },
        // Below HAUNT_CHANCE_HALF, DoChangePrefab replaces the bee with a killerbee.
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'], random: 0.1 },
      ],
    }),
    // Spring at construction: worker_OnIsSpring(true) takes the angry build and the killerbee image; the watcher back
    // to false restores bee_build and the default image.
    master('bee-master-spring', 'bee', 43, {
      state: { isspring: true },
      steps: [{ watch: ['isspring', false] }],
    }),
    master('killerbee-master', 'killerbee', 42, {
      steps: [
        // MakeHauntablePanic: a haunt wakes the sleeper and panics for HAUNT_PANIC_TIME_SMALL.
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] },
        // OnSpawnedFromHaunt: a bee haunted into a killerbee panics.
        { event: ['spawnedfromhaunt', {}] },
      ],
    }),
    // Animation completion follows the bee bank's frame counts (walk_pre 6, walk_loop 30, land 31, land_idle 23,
    // take_off 24, atk 27, hit 24, death 26, sleep_pre 34, sleep_loop 54, sleep_pst 37). An animover pushed at tick T
    // reaches the graph at T + 1, as SGManager queues events.
    //
    // No flower, target or home: Wander walks from home (walk_pre, then the looping walk_loop); moving times out after
    // 2.5 + math.random() seconds into catchbreath, which lands at frame 20, stops the buzz and plays the tired loop;
    // its GetRandomWithVariance(4, 2) timeout takes off (take_off, takeoff sound), and the animover idles with the buzz
    // back before Wander walks again.
    replay('replay-bee-wander', 'bee', 60, {
      declarations: true,
      steps: [
        { advance: 84 },
        { animationDone: 'animover' },
        { advance: 213 },
        { advance: 24 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A flower three units away: FindFlower targets it and pushes POLLINATE; the action handler lands (land), whose
    // animover enters pollinate; its GetRandomWithVariance(3, 1) timeout performs the action, which pollinates the
    // flower, and takes off.
    replay('replay-bee-pollinate', 'bee', 61, {
      actions: ['POLLINATE'],
      entities: [{ id: 'flower', position: [3, 0, 0], tags: ['flower'] }],
      steps: [
        { advance: 32 },
        { animationDone: 'animover' },
        { advance: 91 },
        { advance: 24 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A character half a unit away, inside BEE_ATTACK_RANGE: combat's retarget task runs KillerRetarget after
    // 2 * math.random() seconds, which finds it.
    replay('replay-killerbee-attack', 'killerbee', 70, {
      declarations: true,
      entities: [{ ...player, position: [0.5, 0, 0] }],
      steps: [
        { advance: 35 },
        { animationDone: 'animover' },
        { advance: 31 },
        { animationDone: 'animover' },
        { advance: 45 },
      ],
    }),
    // A character six units away, inside KillerRetarget's 8 but outside the attack range: ChaseAndAttack walks to it
    // (actor positions stay fixed) and, MAX_CHASE_TIME (10) seconds after its first failed TryAttack, gives up; the
    // retarget task then finds it again.
    replay('replay-killerbee-giveup', 'killerbee', 71, {
      entities: [{ ...player, position: [6, 0, 0] }],
      steps: [
        { advance: 35 },
        { animationDone: 'animover' },
        { advance: 6 },
        { animationDone: 'animover' },
        { advance: 340 },
      ],
    }),
    // A ghost's haunt (MakeHauntablePanic's callback) sets hauntable.panic: PanicTrigger runs Panic, which walks in a
    // random direction. The hauntable panic timer is the component's and is not run here.
    replay('replay-killerbee-haunt-panic', 'killerbee', 72, {
      setup: [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }],
      steps: [{ advance: 7 }, { animationDone: 'animover' }, { advance: 30 }],
    }),
    // Spring: SpringBeeRetarget finds a character within 4 units, and the worker taunts and attacks like a killer;
    // in the attack cooldown beebrain's Dodge runs from the combat target (GetRunAwayTarget).
    replay('replay-bee-spring-retarget', 'bee', 62, {
      state: { isspring: true },
      entities: [{ ...player, position: [0.5, 0, 0] }],
      steps: [
        { advance: 35 },
        { animationDone: 'animover' },
        { advance: 31 },
        { animationDone: 'animover' },
        { advance: 45 },
      ],
    }),
    // Out of spring the same character is not a target: SpringBeeRetarget returns false without a search.
    replay('replay-bee-no-spring-retarget', 'bee', 63, {
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [{ advance: 40 }],
    }),
    // Night outside the caves with a hive home: IsNight's DoAction pushes GOHOME, the action handler enters action,
    // which performs it, and the hive's childspawner takes the bee in.
    replay('replay-bee-gohome', 'bee', 64, {
      state: { isday: false, isnight: true, iscaveday: false },
      inLight: false,
      actions: ['GOHOME'],
      home: 'hive',
      entities: [{ id: 'hive', position: [2, 0, 0], tags: ['hive'], childspawner: { inside: 3 }, burning: false }],
      steps: [{ advance: 5 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // The hive burns: HomeOnFire panics, and GoHomeAction refuses a burning home.
    replay('replay-bee-home-on-fire', 'bee', 65, {
      home: 'hive',
      entities: [{ id: 'hive', position: [2, 0, 0], tags: ['hive'], childspawner: { inside: 3 }, burning: true }],
      steps: [{ advance: 7 }, { animationDone: 'animover' }, { advance: 30 }],
    }),
    // A killerbee with a hive home goes home when it has no target (killerbeebrain's DoAction).
    replay('replay-killerbee-gohome', 'killerbee', 73, {
      actions: ['GOHOME'],
      home: 'hive',
      entities: [{ id: 'hive', position: [2, 0, 0], tags: ['hive'], childspawner: { inside: 3 }, burning: false }],
      steps: [{ advance: 5 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // attacked: beecommon.OnAttacked targets the attacker, releases the hive's killerbees and shares the target; the
    // graph enters hit (hurt sound), whose animover idles angry.
    replay('replay-bee-attacked', 'bee', 66, {
      home: 'hive',
      entities: [
        { ...player, position: [3, 0, 0] },
        { id: 'hive', position: [2, 0, 0], tags: ['hive'], childspawner: { inside: 3 }, burning: false },
      ],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 24 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // death: the buzz stops, the death sound and clip play, the colliders go and the loot drops; frame 12 lands it.
    // With is_corpsing nil the animover keeps death.
    replay('replay-bee-death', 'bee', 67, {
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 26 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // gotosleep: sleep_pre lands at frame 10 and stops the buzz at 23; sleeping lands again; onwakeup wakes
    // (sleep_pst), restarting the buzz at frame 1 and rising at 20, and idles at frame 24.
    replay('replay-bee-sleep', 'bee', 68, {
      steps: [
        { event: 'gotosleep' },
        { advance: 34 },
        { animationDone: 'animover' },
        { advance: 54 },
        { animationDone: 'animover' },
        { advance: 5 },
        { event: 'onwakeup' },
        { advance: 26 },
      ],
    }),
    // Frozen by freezable: freeze lands and stops the buzz; onthaw enters thaw; unfreeze rises, buzzes and hits.
    replay('replay-bee-freeze', 'bee', 69, {
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 24 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // electrocute plays shock_loop with the hurt sound; its timeout plays shock_pst, whose animover idles.
    replay('replay-bee-electrocute', 'bee', 74, {
      steps: [{ event: 'electrocute', data: {} }, { advance: 34 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // Six flowers pollinated earlier (more than collectcount 5, ten units away and more): with a hive, IsFullOfPollen
    // goes home by day.
    replay('replay-bee-full-of-pollen', 'bee', 75, {
      actions: ['GOHOME'],
      home: 'hive',
      entities: [
        { id: 'hive', position: [2, 0, 0], tags: ['hive'], childspawner: { inside: 3 }, burning: false },
        ...flowers,
      ],
      steps: [
        { componentCall: ['pollinator', 'Pollinate', 'flower1'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower2'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower3'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower4'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower5'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower6'] },
        { advance: 5 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // Without a home the same bee wanders, and catchbreath's timeout, finding fewer than maxdensity entities within
    // distance 5, plants a copy of one of its flowers at its feet (pollinator:CreateFlower) and empties its flowers
    // before taking off; FindFlower would then target flower1 again.
    replay('replay-bee-plant-flower', 'bee', 76, {
      spawn: ['flower'],
      entities: flowers,
      steps: [
        { componentCall: ['pollinator', 'Pollinate', 'flower1'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower2'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower3'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower4'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower5'] },
        { componentCall: ['pollinator', 'Pollinate', 'flower6'] },
        { advance: 84 },
        { animationDone: 'animover' },
        { advance: 213 },
        { advance: 5 },
      ],
    }),
    // In winter, by day, IsWinter sends the worker home.
    replay('replay-bee-winter', 'bee', 77, {
      state: { iswinter: true },
      actions: ['GOHOME'],
      home: 'hive',
      entities: [{ id: 'hive', position: [2, 0, 0], tags: ['hive'], childspawner: { inside: 3 }, burning: false }],
      steps: [{ advance: 5 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // A bee beacon within 30 (found at tick 32): the worker wanders around it instead of home. Removed before Wander
    // next asks for its position (tick 62, inside the 2 + math.random() seconds before another search), FindBeeBeacon
    // drops the cached beacon and Wander, given no position, picks no new point.
    replay('replay-bee-beacon', 'bee', 78, {
      entities: [{ id: 'beacon', position: [8, 0, 0], tags: ['beebeacon'] }],
      steps: [{ advance: 50 }, { removeTarget: 'beacon' }, { advance: 40 }],
    }),
    // attacked interrupts the landed states: catchbreath after its frame-20 landing, land_idle (land's animover
    // without a POLLINATE action) and pollinate. Each onexit restores the buzz before hit.
    replay('replay-bee-interrupted', 'bee', 79, {
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { goToState: 'catchbreath' },
        { advance: 25 },
        { event: 'attacked', data: { attacker: 'player', damage: 1 }, dataTargets: ['attacker'] },
        { advance: 2 },
        { goToState: 'land' },
        { advance: 31 },
        { animationDone: 'animover' },
        { advance: 2 },
        { event: 'attacked', data: { attacker: 'player', damage: 1 }, dataTargets: ['attacker'] },
        { advance: 2 },
        { goToState: 'pollinate' },
        { advance: 2 },
        { event: 'attacked', data: { attacker: 'player', damage: 1 }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
    // An electric attack: attacked goes to electrocute (TryElectrocuteOnAttacked) instead of hit.
    replay('replay-bee-electric-attack', 'bee', 80, {
      entities: [{ ...player, position: [3, 0, 0], electricattacks: true }],
      steps: [
        { advance: 1 },
        {
          event: 'attacked',
          data: { attacker: 'player', damage: 1, stimuli: 'electric' },
          dataTargets: ['attacker'],
        },
        { advance: 2 },
      ],
    }),
  ],
  typeImports: [
    [instance, '../bee'],
    [entity, '../prefabInstance'],
  ],
};

/** The recordings by scenario name. */
const byName = snapshot =>
  Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));

/** A replay's operations of `kind` on `target` (the graph's transitions, timeouts and timelines; actions). */
const replayOps = (recording, target, kind, name) =>
  recording.replay.operations.filter(
    op => op.entity === 1 && op.target === target && op.kind === kind && (name === undefined || op.name === name),
  );

/** The states a replay entered, in order. */
const entered = recording => replayOps(recording, 'sg', 'transition').map(op => op.name);

/** Whether `states` follow one another in `sequence`, not necessarily adjacent. */
const follows = (sequence, states) => {
  let index = 0;
  for (const state of sequence) {
    if (state === states[index]) {
      index++;
    }
  }
  return index === states.length;
};

/** The worker's and the killer's construction: the master build and what each variant sets after commonfn. */
function variant(client, master) {
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [period, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  return {
    build: `${build}.zip`,
    tags: tags(client, 'prefabs/bee.lua'),
    brainModule: args(master, 'inst', 'SetBrain')[0],
    health: args(master, 'components.health', 'SetMaxHealth')[0],
    damage: args(master, 'components.combat', 'SetDefaultDamage')[0],
    attackPeriod: args(master, 'components.combat', 'SetAttackPeriod')[0],
    retarget: { period, fn: retarget.name },
    sounds: written(master, 'inst', 'sounds'),
    incineratesound: written(master, 'inst', 'incineratesound'),
  };
}

function config(snapshot) {
  const recordings = byName(snapshot);
  const client = recordings['bee-client'];
  const master = recordings['bee-master'];
  const spring = recordings['bee-master-spring'];
  const killer = recordings['killerbee-master'];
  const { tuning: values } = master;
  const bee = variant(client, master);
  const killerbee = variant(recordings['killerbee-client'], killer);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const constants = snapshot.declarations.brainConstants;
  const state = name => graph.states.find(candidate => candidate.name === name);
  const frames = name => state(name).timeline.map(event => event.frame);
  const timeout = (recording, name) => replayOps(recordings[recording], 'sg', 'setTimeout', name)[0]?.args[0];
  const loot = ops(master, 'components.lootdropper', 'AddRandomLoot').map(({ args: [prefab, weight] }) => ({
    prefab,
    weight,
  }));
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const [range] = args(master, 'components.combat', 'SetRange');
  const bonus = ops(master, 'components.combat', 'bonusdamagefn', { kind: 'return' }).map(op => op.args[0]);
  const springBuilds = firstArgs(ops(spring, 'AnimState', 'SetBuild'));
  const springImages = ops(spring, 'components.inventoryitem', 'ChangeImageName').map(op => op.args);
  // The replays' results: each path ends where its comment says.
  const wander = recordings['replay-bee-wander'];
  const pollinate = recordings['replay-bee-pollinate'];
  const attack = recordings['replay-killerbee-attack'];
  const commits = name => replayOps(recordings[name], 'inst', 'actionCommit').map(op => `${op.name} ${op.args[0]}`);
  const hiveCalls = name =>
    recordings[name].replay.operations.filter(op => op.target === 'target.hive.childspawner').map(op => op.name);
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const plantFlower = recordings['replay-bee-plant-flower'];
  const electric = entered(recordings['replay-bee-electric-attack']);
  const checks = {
    'bee bank in bee.zip, idle looping, four-faced': [
      archiveName(animation) === 'bee.zip',
      bank === 'bee',
      initialClip === 'idle',
      initialLoop === true,
      facings(client) === 4,
    ],
    'SGbee from init': [args(master, 'inst', 'SetStateGraph')[0] === 'SGbee', graph.initialState === 'init'],
    'worker and killer builds': [bee.build === 'bee_build.zip', killerbee.build === 'bee_angry_build.zip'],
    'retarget functions': [bee.retarget.fn === 'SpringBeeRetarget', killerbee.retarget.fn === 'KillerRetarget'],
    'BEE_* stats': [
      bee.health === values.BEE_HEALTH,
      killerbee.damage === values.BEE_DAMAGE,
      range === values.BEE_ATTACK_RANGE,
    ],
    'NET workable': [workAction?.name === 'ACTIONS.NET'],
    'allergy bonus only against allergictobees': [
      JSON.stringify(bonus) === JSON.stringify([values.BEE_ALLERGY_EXTRADAMAGE, 0]),
    ],
    // worker_OnIsSpring(true) at construction, then the watcher's false (after commonfn's own SetBuild).
    'spring build and image': [
      JSON.stringify(springBuilds) === '["bee_build","bee_angry_build","bee_build"]',
      JSON.stringify(springImages) === '[["killerbee"],[]]',
    ],
    'perish time two days': [args(master, 'components.perishable', 'SetPerishTime')[0] === values.TOTAL_DAY_TIME * 2],
    'haunt presets': [
      written(master, 'components.hauntable', 'panicable') === true,
      written(killer, 'components.hauntable', 'cooldown') === values.HAUNT_COOLDOWN_MEDIUM,
      // DoChangePrefab at math.random() .1 (below HAUNT_CHANCE_HALF) only.
      ops(master, 'inst', 'PushEvent').filter(op => op.args[0] === 'despawnedfromhaunt').length === 1,
      ops(killer, 'components.hauntable', 'Panic').length === 1,
    ],
    // At math.random() .5: 2.5 + random, GetRandomWithVariance(4, 2) and (3, 1).
    'SG timeouts': [
      timeout('replay-bee-wander', 'moving') === 3,
      timeout('replay-bee-wander', 'catchbreath') === 4,
      timeout('replay-bee-pollinate', 'pollinate') === 3,
    ],
    'wander, catch breath and take off': [
      follows(entered(wander), ['idle', 'premoving', 'moving', 'catchbreath', 'takeoff', 'idle']),
    ],
    'pollinate a flower': [
      follows(entered(pollinate), ['land', 'pollinate', 'takeoff', 'idle']),
      commits('replay-bee-pollinate').join() === 'ACTIONS.POLLINATE flower',
    ],
    'taunt, attack and hit at frame 15': [
      follows(entered(attack), ['taunt', 'idle', 'attack', 'idle']),
      replayOps(attack, 'components.combat', 'call', 'DoAttack').length === 1,
    ],
    'go home into the hive': [
      'replay-bee-gohome',
      'replay-bee-full-of-pollen',
      'replay-bee-winter',
      'replay-killerbee-gohome',
    ].map(name => commits(name).join() === 'ACTIONS.GOHOME hive' && hiveCalls(name).join() === 'GoHome'),
    'attacked releases the hive': [hiveCalls('replay-bee-attacked').join() === 'ReleaseAllChildren'],
    'give up the chase': [
      replayOps(recordings['replay-killerbee-giveup'], 'components.combat', 'call', 'DropTarget').length === 1,
    ],
    'plant a flower': [
      firstArgs(
        ops({ ...plantFlower, operations: plantFlower.replay.operations }, 'global', 'SpawnPrefab', { entity: 0 }),
      ).join() === 'flower',
    ],
    'electric attack electrocutes': [electric.includes('electrocute'), !electric.includes('hit')],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported bee configuration: ${failed.join('; ')}`);
  }
  const clips = bankClips(animation, bank);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    initialClip,
    facings: 4,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: 4 }),
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client).filter(tag => !bee.tags.includes(tag)),
    variants: { bee, killerbee },
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    floaterSize: args(client, 'components.floater', 'SetSize')[0],
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    loot: { random: loot, count: written(master, 'components.lootdropper', 'numrandomloot') },
    workable: { action: 'NET', workLeft: args(master, 'components.workable', 'SetWorkLeft', { line: 203 })[0] },
    combat: {
      range,
      hitSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
      playerStunlock: args(master, 'components.combat', 'SetPlayerStunlock')[0],
      allergyExtraDamage: values.BEE_ALLERGY_EXTRADAMAGE,
    },
    inventoryitem: Object.fromEntries(
      ['nobounce', 'canbepickedup', 'canbepickedupalive', 'pushlandedevents'].map(name => [
        name,
        written(master, 'components.inventoryitem', name),
      ]),
    ),
    sleeper: { watchlight: written(master, 'components.sleeper', 'watchlight') },
    perishTime: args(master, 'components.perishable', 'SetPerishTime')[0],
    propagator: propagator([master, spring], 'small'),
    burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    // The worker in spring: the angry build (after commonfn's bee_build) and the killerbee inventory image.
    spring: { build: `${springBuilds[1]}.zip`, image: springImages[0][0] },
    hauntable: {
      changeChance: values.HAUNT_CHANCE_HALF,
      changeValue: values.HAUNT_SMALL,
      panicTime: values.HAUNT_PANIC_TIME_SMALL,
      killerCooldown: written(killer, 'components.hauntable', 'cooldown'),
    },
    brains: {
      bee: constants['brains/beebrain.lua'],
      killerbee: constants['brains/killerbeebrain.lua'],
      common: constants['brains/beecommon.lua'],
    },
    // SGbee timeouts: moving 2.5 + math.random(); catchbreath GetRandomWithVariance(4, 2); pollinate (3, 1).
    timeouts: {
      moving: { base: 2.5, random: 1 },
      catchbreath: { base: 4, variance: 2 },
      pollinate: { base: 3, variance: 1 },
    },
    timelineFrames: {
      death: frames('death'),
      catchbreath: frames('catchbreath'),
      attack: frames('attack'),
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      { target: 'inst', name: 'OnEntitySleep', kind: 'write', parameters: [instance], returnType: 'void' },
      { target: 'inst', name: 'OnEntityWake', kind: 'write', parameters: [instance], returnType: 'void' },
      { target: 'inst', name: 'EnableBuzz', kind: 'write', parameters: [instance, 'boolean'], returnType: 'void' },
    ],
    localContracts: {
      // workable.lua WorkedBy: onfinish(inst, worker).
      OnWorked: { parameters: [instance, entity], returnType: 'void' },
      // combat.lua CalcDamage: bonusdamagefn(attacker, target, damage, weapon).
      bonus_damage_via_allergy: {
        parameters: [instance, entity, 'number', `${entity} | undefined`],
        returnType: 'number',
      },
      // MakeSmallPerishableCreature's inventory callbacks call these with the bee.
      OnDropped: { parameters: [instance], returnType: 'void' },
      OnPickedUp: { parameters: [instance], returnType: 'void' },
      // commonfn(build, tags): the shared construction of both variants.
      commonfn: { parameters: ['string', 'string[]'], returnType: instance },
      // combat.lua TryRetarget: targetfn(inst) returns the new target or nil.
      KillerRetarget: { parameters: [instance], returnType: `${entity} | undefined` },
      SpringBeeRetarget: { parameters: [instance], returnType: `${entity} | false | undefined` },
      worker_OnIsSpring: { parameters: [instance, 'boolean'], returnType: 'void' },
      OnSpawnedFromHaunt: { parameters: [instance], returnType: 'void' },
      workerbee: { parameters: [], returnType: instance },
      killerbee: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'bee', profile, config, signatures };
