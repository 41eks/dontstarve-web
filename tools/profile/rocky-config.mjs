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
import { byName, entered, player, plays, replayOps, returned } from './spider-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'RockyInstance';
/** rocky.lua assets: the rocky bank and build, and the parasite death clip of the same bank. */
const archives = ['rocky'];
/** The build OnAcidLevelDelta puts on while nitre grows on it; it has no clips. */
const acidBuild = 'rocky_acid_build';
const rockyClips = () => new Map(archives.flatMap(archive => [...bankClips(`anim/${archive}.zip`, 'rocky')]));

const componentMethods = {
  acidinfusible: ['SetFXLevel', 'SetOnInfuseFn', 'SetOnUninfuseFn'],
  combat: ['SetRange', 'ShareTarget', 'TargetIs'],
  eater: ['SetDiet', 'CanEat'],
  follower: ['AddLoyaltyTime', 'GetLeader', 'GetLoyaltyPercent', 'SetLeader'],
  health: ['GetPercent', 'SetPercent', 'SetAbsorptionAmount', 'StartRegen', 'StopRegen'],
  inventory: ['FindItem', 'IsInsulated'],
  locomotor: ['SetSlowMultiplier'],
  sleeper: ['GetTimeAwake', 'GetTimeAsleep', 'WakeUp'],
  spawnfader: [],
  trader: ['SetAcceptTest'],
};

const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  stategraph: true,
  componentMethods,
  // The sizeupdatetask handle the callbacks test and cancel.
  taskHandles: true,
  // scaler.lua runs from source: SetScale applies the scale and calls the prefab's OnApplyScale.
  // timer.lua runs from source too: the bouldercd timer decides when it turns into a boulder.
  sourceComponents: ['scaler', 'timer'],
  uiStrings: true, // componentutil.lua reads UI labels
  state: { isacidraining: false },
  ...options,
  queries: {
    health: { IsDead: false, GetPercent: 1 },
    follower: { GetLeader: 'nil', GetLoyaltyPercent: 0 },
    combat: { TargetIs: false },
    sleeper: { IsAsleep: false, IsInDeepSleep: false, GetTimeAwake: 0, GetTimeAsleep: 0 },
    ...options.queries,
  },
});

/** A MasterSim replay of SGrocky and rockybrain on open ground, math.random() fixed at .5 unless given. */
const replay = (name, seed, { declarations, asleep = false, players = [], loyalty = 0, ...options } = {}) =>
  master(name, seed, {
    players,
    ...(declarations ? { declarations } : {}),
    queries: {
      sleeper: { IsAsleep: asleep, IsInDeepSleep: false, GetTimeAwake: 0, GetTimeAsleep: 0 },
      drownable: { GetFallingReason: 'nil' },
      inventory: { IsInsulated: false },
      follower: { GetLeader: 'nil', GetLoyaltyPercent: loyalty },
    },
    animationFrames: Object.fromEntries([...rockyClips()].map(([clip, { entries }]) => [clip, entries[0].frames])),
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      random: 0.5,
      startTick: 300,
      requires: ['componentutil', 'physics', 'components/combat_replica'],
      // rockybrain.lua asks TheWorld.net for a quaker: there is no earthquake.
      netComponents: true,
      entities: [],
      ...options,
    },
  });

const attacked = (damage, attacker = 'player') => ({
  event: 'attacked',
  data: { attacker, damage },
  dataTargets: ['attacker'],
});
const done = event => ({ animationDone: event });
/** An attacker out of the way, who only deals the damage. */
const attacker = { ...player, position: [20, 0, 0] };
/** A loose rock: rockybrain's EATFOOD tags, eight seconds old on valid ground. */
const rock = {
  id: 'rocks',
  prefab: 'rocks',
  position: [1, 0, 0],
  tags: ['edible_ELEMENTAL', '_inventoryitem'],
  pickableItem: true,
  noncombat: true,
  timeAlive: 10,
};

/**
 * prefabs/rocky.lua: the rock lobster. Its size (scaler) grows by itself and shrinks in acid rain; it hides in its shell
 * through rockybrain's UseShield, and an ELEMENTAL gift makes it follow the giver.
 */
const profile = {
  file: 'prefabs/rocky.lua',
  scenes: standardScenes('rocky', {
    chains: ['combat', 'hiredCombat'],
    gift: 'rocks',
    // Two blows, the first after its walk there.
    fight: 360,
    prefabFiles: [
      'prefabs/rocky.lua',
      'prefabs/rockyherd.lua',
      'prefabs/meats.lua',
      'prefabs/inv_rocks.lua',
      'prefabs/flint.lua',
    ],
    animations: { rocky: ['rocky.zip'], meat: ['meat.zip'], rocks: ['rocks.zip'], flint: ['flint.zip'] },
    // Its brain uses behaviours that other brains load.
    extraModules: ['behaviours/faceentity', 'behaviours/follow'],
  }),
  requires: [
    'class',
    'componentutil',
    'brain',
    'behaviourtree',
    'util',
    'simutil',
    'behaviours/follow',
    'behaviours/faceentity',
    // StandardSleepChecks and StandardWakeChecks, which ShouldSleep and ShouldWake call.
    'components/sleeper',
    'mathutil',
  ],
  brainConstants: {
    'brains/rockybrain.lua': [
      'START_FACE_DIST',
      'KEEP_FACE_DIST',
      'MAX_CHASE_TIME',
      'MAX_CHASE_DIST',
      'WANDER_DIST',
      'MIN_FOLLOW_DIST',
      'TARGET_FOLLOW_DIST',
      'MAX_FOLLOW_DIST',
      'MIN_FOLLOW_CONTENDER_DIST',
      'TARGET_FOLLOW_CONTENDER_DIST',
      'MAX_FOLLOW_CONTENDER_DIST',
      'DAMAGE_UNTIL_SHIELD',
      'SHIELD_TIME',
      'LOSE_LOYALTY_CHANCE',
    ],
  },
  typeImports: [
    [instance, '../rocky'],
    ['RockySaveData', './saveData'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['PrefabInstance', '../prefabInstance'],
    ['CombatInst', '../../../componets/src/combat'],
    ['Worker', '../../../componets/src/workable'],
  ],
  replayAnimationSeconds: () => clipSeconds(rockyClips(), 'rocky'),
  scenarios: [
    { name: 'client', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      tuning: [
        'TOTAL_DAY_TIME',
        'ROCKY_DAMAGE',
        'ROCKY_HEALTH',
        'ROCKY_WALK_SPEED',
        'ROCKY_ATTACK_RANGE',
        'ROCKY_HIT_RANGE',
        'ROCKY_STAGGER_TIME',
        'ROCKY_SHIELD_TIME',
        'ROCKY_SHIELD_TIME_VARIANCE',
        'ROCKY_SHIELD_COOLDOWN',
        'ROCKY_SHIELD_COOLDOWN_VARIANCE',
        'ROCKY_MAX_SCALE',
        'ROCKY_MIN_SCALE',
        'ROCKY_GROW_RATE',
        'ROCKY_ACIDRAIN_SHRINK_RATE',
        'ROCKY_LOYALTY',
        'ROCKY_POLITENESS_LOYALTY_BONUS',
        'ROCKY_ABSORB',
        'ROCKY_REGEN_AMOUNT',
        'ROCKY_REGEN_PERIOD',
        'PIG_LOYALTY_MAXTIME',
        'HAUNT_CHANCE_OCCASIONAL',
        'HAUNT_MEDIUM',
        'ROCKYHERD_RANGE',
        'ROCKYHERD_MAX_IN_RANGE',
        'ROCKYHERD_SPAWNER_RANGE',
        'ROCKYHERD_SPAWNER_DENSITY',
        'ROCKY_SPAWN_DELAY',
        'ROCKY_SPAWN_VAR',
      ],
      steps: [
        { save: true },
        { event: ['attacked', { attacker: 'tagged:player' }] },
        // ShouldSleep and ShouldWake: awake or asleep for no time yet.
        { run: ['sleeper', 'SetSleepTest', 'self'] },
        { run: ['sleeper', 'SetWakeTest', 'self'] },
        // The haunt that grows it, and the roll that fails.
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'], random: 0 },
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'], random: 0.99 },
        // on_size_update out of acid rain: grow by 500 seconds.
        { periodic: true },
        { field: ['trader', 'onrefuse', 'self', 'tagged:player'] },
        { call: ['OnLoad', { colour: 2 }] },
        { save: true },
      ],
    }),
    // colour_idx = math.random(3): the seeds that give each colour.
    master('colour-a', 4, { steps: [{ save: true }] }),
    master('colour-b', 5, { steps: [{ save: true }] }),
    // on_size_update in acid rain at the least scale: nothing to shrink, so the task ends.
    master('acid-min', 43, { state: { isacidraining: true }, steps: [{ periodic: true }] }),
    // From a grown one: it shrinks.
    master('acid-shrink', 44, {
      state: { isacidraining: true },
      steps: [{ component: ['scaler', 'SetScale', 1.2] }, { periodic: true }],
    }),
    // At the greatest scale it does not grow, and the task ends.
    master('grown', 45, { steps: [{ component: ['scaler', 'SetScale', 1.2] }, { periodic: true }] }),
    // ShouldAcceptItem and trader.onaccept of a rock the rocky now holds: the giver befriends it, polite or not.
    ...[
      ['befriend', 47, ['player']],
      ['befriend-polite', 48, ['player', 'polite']],
    ].map(([name, seed, own]) =>
      master(name, seed, {
        doer: { tags: own, leader: true },
        itemsHeld: true,
        steps: [
          { run: ['trader', 'SetAcceptTest', 'self', 'item:rocks:ELEMENTAL'] },
          { run: ['trader', 'SetAcceptTest', 'self', 'item:carrot:VEGGIE'] },
          { field: ['trader', 'onaccept', 'self', 'doer', 'item:rocks:ELEMENTAL'] },
        ],
      }),
    ),
    // The giver it fights is forgiven, and befriends nothing.
    master('forgive', 49, {
      doer: { tags: ['player'], leader: true },
      itemsHeld: true,
      queries: { combat: { TargetIs: true } },
      steps: [{ field: ['trader', 'onaccept', 'self', 'doer', 'item:rocks:ELEMENTAL'] }],
    }),
    // Asleep: a refusal wakes it. Long asleep or awake, the tests answer true.
    master('sleeping', 46, {
      queries: { sleeper: { IsAsleep: true, GetTimeAwake: 961, GetTimeAsleep: 241 } },
      steps: [
        { field: ['trader', 'onrefuse', 'self', 'tagged:player'] },
        { run: ['sleeper', 'SetSleepTest', 'self'] },
        // StandardWakeChecks: a target wakes it, once it has slept long enough.
        { set: ['combat', 'target', 'player'] },
        { run: ['sleeper', 'SetWakeTest', 'self'] },
      ],
    }),
    // idle_loop, the 25% idle_tendril and a wander to its herd.
    replay('replay-wander', 60, {
      declarations: true,
      locations: { herd: [0, 0, 0] },
      steps: [
        { advance: 60 },
        done('animover'),
        { advance: 21 },
        done('animover'),
        { advance: 45 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    // An attacker in reach (2 units at the least scale's 0.75): ChaseAndAttack and the atk whose claws hit.
    replay('replay-melee', 61, {
      entities: [{ ...player, position: [1.4, 0, 0] }],
      steps: [
        // The brain asks for the attack while hit still runs, which starts it at frame 8.
        { advance: 3 },
        attacked(10),
        { target: 'player' },
        { advance: 57 },
        done('animover'),
        { advance: 92 },
        done('animover'),
        { advance: 3 },
      ],
    }),
    replay('replay-attacked', 62, {
      stategraphOnly: true,
      entities: [attacker],
      steps: [{ advance: 1 }, attacked(10), { advance: 14 }, done('animover'), { advance: 2 }],
    }),
    // Over 200 damage: hide, the three-second shield loops with its regeneration, hit_shield, and out five seconds after.
    replay('replay-shield', 63, {
      entities: [attacker],
      steps: [
        { advance: 3 },
        attacked(201),
        { advance: 31 },
        done('animover'),
        { advance: 40 },
        attacked(20),
        { advance: 188 },
        done('animqueueover'),
        { advance: 33 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    // A hostile projectile hides it (AVOID_PROJECTILE_ATTACKS).
    replay('replay-projectile', 64, {
      steps: [
        { advance: 1 },
        { event: 'hostileprojectile', data: {} },
        { advance: 33 },
        done('animover'),
        { advance: 3 },
      ],
    }),
    // epicscare: UseShield is first, so it hides, and ScaredLoseLoyalty rolls every three seconds.
    replay('replay-scared', 65, {
      leader: 'player',
      loyalty: 0.5,
      random: 0.1,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        { event: 'epicscare', data: { duration: 6 } },
        { advance: 33 },
        done('animover'),
        { advance: 110 },
      ],
    }),
    // A rock on the ground: PICKUP through rocklick at frame 25.
    replay('replay-pickup', 66, {
      actions: ['PICKUP', 'EAT'],
      actionResults: true,
      entities: [rock],
      steps: [{ advance: 57 }, done('animqueueover'), { advance: 3 }],
    }),
    // EAT through the eat state at frame 1 of its eat_pst (rockybrain sends it for a rock its inventory holds).
    replay('replay-eat', 71, {
      stategraphOnly: true,
      actions: ['PICKUP', 'EAT'],
      actionResults: true,
      entities: [{ ...rock, food: true }],
      steps: [
        { advance: 1 },
        { bufferedAction: { name: 'EAT', target: 'rocks' } },
        { advance: 56 },
        done('animover'),
        { advance: 43 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    // Walking, then stopping: walk_stop.
    replay('replay-walk-stop', 74, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 5 },
        done('animover'),
        { advance: 10 },
        { locomotor: ['Stop'] },
        { advance: 11 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    // The rock goes before frame 25.
    replay('replay-pickup-gone', 67, {
      actions: ['PICKUP', 'EAT'],
      actionResults: true,
      entities: [rock],
      steps: [{ advance: 12 }, { removeTarget: 'rocks' }, { advance: 45 }, done('animqueueover'), { advance: 3 }],
    }),
    // Following: a leader 12 away.
    replay('replay-follow', 68, {
      leader: 'player',
      entities: [{ ...player, position: [12, 0, 0] }],
      steps: [{ advance: 6 }, done('animover'), { advance: 30 }],
    }),
    // A character within START_FACE_DIST.
    replay('replay-face', 69, {
      players: ['player'],
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [{ advance: 20 }],
    }),
    replay('replay-sleep', 70, {
      stategraphOnly: true,
      asleep: true,
      steps: [
        { advance: 1 },
        { event: 'gotosleep' },
        { advance: 19 },
        done('animover'),
        { advance: 52 },
        { event: 'onwakeup' },
        { advance: 43 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    // The taunt, eat and idle_tendril states, by name: taunt has no caller in the prefab.
    replay('replay-states', 72, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { goToState: 'taunt' },
        { advance: 62 },
        done('animover'),
        { advance: 1 },
        { goToState: 'eat' },
        { advance: 56 },
        done('animover'),
        { advance: 1 },
        { goToState: 'idle_tendril' },
        { advance: 56 },
        done('animover'),
        { advance: 1 },
        { goToState: 'idle_tendril', data: 'hit' },
        { advance: 2 },
      ],
    }),
    replay('replay-death', 73, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 41 },
        done('animover'),
        { advance: 1 },
      ],
    }),
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning: values } = master;
  const replay = name => recordings[`replay-${name}`];
  const states = name => entered(replay(name)).join();
  // applyscale and OnLoad call the same setters again after the constructor's.
  const first = (recording, target, name) => ops(recording, target, name)[0].args;
  const last = (target, name) => ops(master, target, name).at(-1).args;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const clips = rockyClips();
  const files = animAssets(client).map(archiveName);
  const colour = recording => ({
    index: ops(recording, 'inst', 'colour_idx', { kind: 'write' })[0].args[0],
    multColour: first(recording, 'AnimState', 'SetMultColour'),
  });
  const seen = ['master', 'colour-a', 'colour-b'].map(name => colour(recordings[name]));
  const colours = [1, 2, 3].map(index => seen.find(entry => entry.index === index)?.multColour);
  const absorptions = name =>
    replayOps(replay(name), 'components.health', 'call', 'SetAbsorptionAmount').map(op => op.args[0]);
  const scales = name => ops(recordings[name], 'components.scaler', 'scale', { kind: 'write' }).map(op => op.args[0]);
  const checks = {
    'rocky bank and build, four-faced, idle_loop': [
      files.join() === [...archives, acidBuild].map(archive => `${archive}.zip`).join(),
      bank === 'rocky' && build === 'rocky' && facings(client) === 4,
      initialClip === 'idle_loop' && initialLoop === true,
    ],
    'SGrocky and rockybrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGrocky',
      args(master, 'inst', 'SetBrain')[0] === 'brains/rockybrain.lua',
    ],
    'the three colours': [colours.every(Boolean)],
    'the sleep and wake tests': [
      returned(master, 'components.sleeper', 'SetSleepTest')[0] === false,
      returned(recordings.sleeping, 'components.sleeper', 'SetSleepTest')[0] === true,
      returned(master, 'components.sleeper', 'SetWakeTest')[0] === false,
      returned(recordings.sleeping, 'components.sleeper', 'SetWakeTest')[0] === true,
    ],
    'attacks it, hides, comes out': [
      states('melee').includes('attack'),
      states('attacked') === 'idle,hit,idle',
      states('shield').startsWith('idle,hit,shield_start,shield') && states('shield').includes('shield_end'),
      plays(replay('shield')).includes('Play hit_shield'),
      absorptions('shield')[0] === values.ROCKY_ABSORB && absorptions('shield').at(-1) === 0,
      states('projectile').includes('shield_start,shield'),
    ],
    'scared it hides': [states('scared').includes('shield_start')],
    'picks a rock up through rocklick': [
      states('pickup').includes('rocklick'),
      states('pickup-gone').includes('rocklick'),
    ],
    'a rock befriends it, for longer when polite': [
      returned(recordings.befriend, 'components.trader', 'SetAcceptTest').join() === 'true,false',
      args(recordings.befriend, 'components.follower', 'AddLoyaltyTime')[0] === values.ROCKY_LOYALTY,
      args(recordings['befriend-polite'], 'components.follower', 'AddLoyaltyTime')[0] ===
        values.ROCKY_LOYALTY + values.ROCKY_POLITENESS_LOYALTY_BONUS,
      ops(recordings.forgive, 'components.follower', 'AddLoyaltyTime').length === 0,
    ],
    'eats what it holds': [states('eat').includes('eat')],
    'sleeps, dies': [states('sleep').startsWith('idle,sleep,sleeping'), states('death') === 'idle,death,corpse'],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported rocky configuration: ${failed.join('; ')}`);
  }
  return {
    prefab: snapshot.prefab,
    animationArchives: archives.map(archive => `${archive}.zip`),
    buildArchive: `${build}.zip`,
    bank,
    build,
    facings: facings(client),
    initialClip,
    initialLoop,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) }),
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
    },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    colours,
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    acidFxLevel: first(master, 'components.acidinfusible', 'SetFXLevel')[0],
    combat: {
      attackPeriod: args(master, 'components.combat', 'SetAttackPeriod')[0],
      range: first(master, 'components.combat', 'SetRange')[0],
      damage: first(master, 'components.combat', 'SetDefaultDamage')[0],
    },
    diet: args(master, 'components.eater', 'SetDiet'),
    maxfollowtime: written(master, 'components.follower', 'maxfollowtime'),
    health: first(master, 'components.health', 'SetMaxHealth')[0],
    herdprefab: written(master, 'components.herdmember', 'herdprefab'),
    slowMultiplier: args(master, 'components.locomotor', 'SetSlowMultiplier')[0],
    walkspeed: ops(master, 'components.locomotor', 'walkspeed', { kind: 'write' })[0].args[0],
    loot: args(master, 'components.lootdropper', 'SetLoot')[0],
    sleeperResistance: last('components.sleeper', 'SetResistance')[0],
    tuning: values,
    brain: Object.values(snapshot.declarations.brainConstants)[0],
  };
}

function signatures(snapshot) {
  const inst = instance;
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      ShouldSleep: { parameters: [inst], returnType: 'boolean' },
      ShouldWake: { parameters: [inst], returnType: 'boolean' },
      OnAttacked: { parameters: [inst, '{ readonly attacker?: CombatInst }'], returnType: 'void' },
      grow: { parameters: [inst, 'number'], returnType: 'boolean' },
      on_size_update: { parameters: [inst, 'number'], returnType: 'void' },
      applyscale: { parameters: [inst, 'number'], returnType: 'void' },
      OnGrowthStateDirty: { parameters: [inst], returnType: 'void' },
      ShouldAcceptItem: { parameters: [inst, 'ItemEntity'], returnType: 'boolean' },
      OnGetItemFromPlayer: { parameters: [inst, 'PrefabInstance', 'ItemEntity'], returnType: 'void' },
      // trader.lua 160 calls onrefuse(inst, giver, item): the parameter named `item` is the giver.
      OnRefuseItem: { parameters: [inst, 'PrefabInstance'], returnType: 'void' },
      onsave: { parameters: [inst, 'RockySaveData'], returnType: 'void' },
      onload: { parameters: [inst, 'Partial<RockySaveData> | undefined'], returnType: 'void' },
      OnWork: { parameters: [inst, 'Worker', 'number', 'number'], returnType: 'void' },
      OnWorkFinished: { parameters: [inst, 'Worker'], returnType: 'void' },
      SetBoulderState: { parameters: [inst, 'boolean'], returnType: 'void' },
      IsTargetFightingBoss: { parameters: [inst], returnType: 'boolean | undefined' },
      GetStatus: { parameters: [inst], returnType: 'string | undefined' },
      OnEntityWake: { parameters: [inst], returnType: 'void' },
      OnEntitySleep: { parameters: [inst], returnType: 'void' },
      DisplayNameFn: { parameters: [inst], returnType: 'string | undefined' },
      OnInfuse: { parameters: [inst], returnType: 'void' },
      OnUninfuse: { parameters: [inst], returnType: 'void' },
      CustomOnHaunt: { parameters: [inst, 'PrefabInstance | undefined'], returnType: 'boolean' },
    },
  });
}

export default { prefab: 'rocky', profile, config, signatures };
