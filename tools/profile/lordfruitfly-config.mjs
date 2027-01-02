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
import { assertChecks, player, reader } from './hound-profile.mjs';
import { entered } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'LordFruitFlyInstance';
const minion = 'FruitFlyInstance';
const clips = () => bankClips('anim/fruitfly.zip', 'fruitfly');
const LORD = 'lordfruitfly';
const MINION = 'fruitfly';
const tuning = [
  'LORDFRUITFLY_DEAGGRO_DIST',
  'LORDFRUITFLY_TARGETRANGE',
  'LORDFRUITFLY_ATTACK_PERIOD',
  'LORDFRUITFLY_DAMAGE',
  'LORDFRUITFLY_ATTACK_DIST',
  'LORDFRUITFLY_HEALTH',
  'LORDFRUITFLY_SUMMONPERIOD',
  'LORDFRUITFLY_INITIALSPAWN_TIME',
  'LORDFRUITFLY_RESPAWN_TIME',
  'LORDFRUITFLY_CROP_ROTTED_ADVANCE_TIME',
  'LORDFRUITFLY_SPAWNERRADIUS',
  'LORDFRUITFLY_SPAWNERCOUNT',
  'LORDFRUITFLY_FRUITFLY_AMOUNT',
  'LORDFRUITFLY_WALKSPEED',
  'FRUITFLY_DEAGGRO_DIST',
  'FRUITFLY_HEALTH',
  'FRUITFLY_DAMAGE',
  'FRUITFLY_ATTACK_DIST',
  'FRUITFLY_ATTACK_PERIOD',
  'FRUITFLY_TARGETRANGE',
  'FRUITFLY_WALKSPEED',
  'SANITYAURA_SMALL',
  'SANITYAURA_TINY',
  'SEED_WEIGHT_SEASON_MOD',
  'PLANTMOB_FIRE_DAMAGE_SCALE',
];
const master = (name, prefab, seed, options = {}) => ({
  name,
  prefab,
  master: true,
  seed,
  stategraph: true,
  tuning,
  sortedChoices: true,
  ...options,
  state: { season: 'autumn', isday: true, ...options.state },
});
/**
 * A MasterSim replay on open ground at tick 90 with math.random() fixed at .5 unless given. It starts in taunt,
 * SGfruitfly's initial state. `flies` prepares SpawnFruitFly, the lord's followers and PLANTWEED.
 */
const replay = (name, prefab, seed, { declarations, freezable, queries, ...options }) =>
  master(name, prefab, seed, {
    ...(declarations ? { declarations } : {}),
    uiStrings: true, // componentutil.lua reads UI labels.
    queries: {
      freezable: { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      ...queries,
    },
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      oldTarget: true,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil', 'physics', 'mathutil', 'simutil', 'components/combat_replica'],
      sources: ['ocean_util.lua'],
      entities: [],
      flies: {},
      ...options,
    },
  });
/** The lord, 1000 seconds old, whose home is where the scenario puts it: RememberKnownLocation keeps y at 20. */
const lord = (name, seed, { home = [10, 20, 0], ...options } = {}) =>
  replay(name, LORD, seed, { scale: 2, timeAlive: 1000, hounded: true, locations: { home }, ...options });
const mini = (name, seed, options) => replay(name, MINION, seed, { scale: 0.5, ...options });

const done = (event = 'animover') => ({ animationDone: event });
/** taunt's plant_dance_pre 16, plant_dance_loop 33 and plant_dance_pst 11 frames, then idle a tick later. */
const taunt = [{ advance: 60 }, done('animqueueover'), { advance: 2 }];
const playerAt = (...position) => ({ ...player, position });
/** A content crop in a tendable stage, which ATTACKPLANT makes unhappy. */
const crop = (id, position, farmplant = { happiness: false, tendable: true }) => ({
  id,
  position,
  tags: ['farmplantstress', 'farm_plant'],
  farmplant,
});
const soil = (id, position, extra = []) => ({ id, position, tags: ['soil', ...extra], soil: true });
/** The lord as a minion's leader: IsTargetedByOther answers whether another fly heads for that entity. */
const leader = (position, targeting = []) => ({ id: 'lord', position, tags: ['lordfruitfly'], targeting });
const run = (component, setter, ...rest) => ({ run: [component, setter, 'self', ...rest] });

/**
 * prefabs/fruitfly.lua fn (lordfruitfly) and minifn (fruitfly, which he summons), with common and common_server.
 * friendlyfruitfly has its own profile and fruitflyfruit is out of scope.
 */
const profile = {
  file: 'prefabs/fruitfly.lua',
  scenes: standardScenes('lordfruitfly', {
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: ['prefabs/fruitfly.lua', 'prefabs/veggies.lua', 'prefabs/meats.lua'],
    animations: {
      fruitfly: ['fruitfly.zip'],
      plant_meat: ['plant_meat.zip'],
      fruitflyfruit: ['fruitflyfruit.zip'],
      seeds: ['seeds.zip'],
    },
    extraModules: [
      'components/lootdropper',
      'behaviours/follow',
      'behaviours/minperiod',
      'behaviours/wander',
      'behaviours/faceentity',
      'behaviours/findfarmplant',
      'behaviours/chaseandattack',
      'behaviours/runaway',
      'behaviours/doaction',
      'behaviours/leash',
      'behaviours/panic',
      'behaviours/standstill',
    ],
  }),
  requires: [
    'class',
    'brain',
    'behaviourtree',
    'util',
    'mathutil',
    'simutil',
    'ocean_util',
    'behaviours/runaway',
    'behaviours/doaction',
    'behaviours/findfarmplant',
    'behaviours/minperiod',
  ],
  replayAnimationSeconds: () => clipSeconds(clips(), LORD),
  brainConstants: ['MAX_WANDER_DIST', 'GO_HOME_DIST', 'SEE_DIST', 'RUN_AWAY_DIST', 'STOP_RUN_AWAY_DIST'],
  scenarios: [
    { name: 'client', prefab: LORD, master: false, seed: 42 },
    { name: 'client-minion', prefab: MINION, master: false, seed: 42 },
    // Without a friendly fruit fly in the world he drops the fruit. OnSave writes no hascausedhavoc.
    master('master', LORD, 42, {
      steps: [
        { task: true },
        { save: true },
        { call: ['OnLoad', { hascausedhavoc: true }] },
        { save: true },
        run('sleeper', 'SetSleepTest'),
        run('sleeper', 'SetWakeTest'),
        { event: ['attacked', { attacker: 'tagged:player' }] },
        { event: ['attacked', {}] },
        { event: ['death', {}] },
      ],
    }),
    // With one he drops seeds, drawn by season.
    master('master-seeds', LORD, 43, { worldTags: ['friendlyfruitfly'] }),
    master('master-seeds-winter', LORD, 44, { worldTags: ['friendlyfruitfly'], state: { season: 'winter' } }),
    master('minion', MINION, 45, {
      steps: [
        { save: true },
        { call: ['OnLoad', { hascausedhavoc: true }] },
        { save: true },
        run('sleeper', 'SetSleepTest'),
        run('sleeper', 'SetWakeTest'),
      ],
    }),
    // Home is 20 up, which Wander measures too, so the lord always goes home; walk times out into itself.
    lord('replay-idle', 60, { declarations: true, steps: [...taunt, { advance: 6 }, done(), { advance: 60 }] }),
    // Content, tendable: ATTACKPLANT at frame 37.
    lord('replay-attackplant', 61, {
      actions: ['ATTACKPLANT'],
      actionResults: true,
      entities: [crop('crop', [0.05, 0, 0])],
      steps: [{ advance: 45 }, { advance: 11 }, done(), { advance: 6 }],
    }),
    // A follower heads for the near crop, so he takes the other one.
    lord('replay-crop-taken', 62, {
      actions: ['ATTACKPLANT'],
      actionResults: true,
      flies: { followers: ['mini'] },
      entities: [
        crop('crop', [0.05, 0, 0]),
        crop('other', [0.1, 0, 0]),
        { id: 'mini', position: [3, 0, 0], tags: ['fruitfly'], planttarget: 'crop' },
      ],
      steps: [{ advance: 45 }],
    }),
    // Tilled soil: PLANTWEED replaces it. Soil under a plant (NOCLICK) and soil out of sight are left.
    lord('replay-sow', 63, {
      actions: ['PLANTWEED'],
      actionResults: true,
      flies: { weed: 'weed_forgetmelots' },
      entities: [soil('covered', [0.02, 0, 0], ['NOCLICK']), soil('soil', [0.05, 0, 0]), soil('far', [21, 0, 0])],
      steps: [{ advance: 45 }, { advance: 11 }, done(), { advance: 6 }],
    }),
    // The retarget takes the player; he chases, bites, then dodges while the attack cools down.
    lord('replay-chase', 64, {
      home: [0, 20, 0],
      entities: [playerAt(8, 0, 0)],
      steps: [
        ...taunt,
        { advance: 6 },
        done(),
        { moveTarget: ['player', 1.5, 0, 0] },
        { advance: 20 },
        done(),
        { advance: 30 },
      ],
    }),
    // Attacked on his way to a crop he drops it for the attacker.
    lord('replay-attacked', 65, {
      home: [0, 20, 0],
      entities: [playerAt(6, 0, 0)],
      steps: [
        ...taunt,
        { event: 'attacked', data: { attacker: 'player' }, dataTargets: ['attacker'] },
        { advance: 16 },
        done(),
        { advance: 12 },
      ],
    }),
    // Farther than 30 from home with nobody to fight.
    lord('replay-gohome', 66, {
      home: [31, 20, 0],
      walkTo: true,
      steps: [...taunt, { advance: 6 }, done(), { advance: 10 }],
    }),
    // LORDFRUITFLY_SUMMONPERIOD after the brain starts, with a player to fight: buzz summons at frame 32.
    lord('replay-summon', 67, {
      home: [0, 20, 0],
      entities: [playerAt(40, 0, 0)],
      steps: [
        { advance: 60 },
        done('animqueueover'),
        { advance: 780 },
        { moveTarget: ['player', 10, 0, 0] },
        { advance: 90 },
        { advance: 40 },
      ],
    }),
    // SpawnFruitFly with one follower already, then with the four it made up to.
    lord('replay-buzz', 68, {
      stategraphOnly: true,
      flies: { followers: ['mini'] },
      entities: [{ id: 'mini', position: [3, 0, 0], tags: ['fruitfly'] }],
      steps: [
        { goToState: 'buzz' },
        { advance: 60 },
        done('animqueueover'),
        { advance: 2 },
        { goToState: 'buzz' },
        { advance: 40 },
      ],
    }),
    // farming_manager.lua puts him 20 up and enters land.
    lord('replay-land', 69, {
      stategraphOnly: true,
      flies: { height: 20 },
      steps: [{ goToState: 'land' }, { advance: 5 }, { height: 0.1 }, { advance: 3 }],
    }),
    lord('replay-land-asleep', 70, {
      stategraphOnly: true,
      flies: { height: 20 },
      steps: [{ goToState: 'land' }, { advance: 5 }, { asleep: true }, { advance: 3 }],
    }),
    lord('replay-death', 71, {
      stategraphOnly: true,
      steps: [...taunt, { event: 'death', data: { cause: 'unknown' } }, { advance: 25 }, done(), { advance: 2 }],
    }),
    // A minion attacks crops like the lord, for longer, and may then fight without a leader.
    mini('replay-minion-attackplant', 72, {
      declarations: true,
      actions: ['ATTACKPLANT'],
      actionResults: true,
      leader: 'lord',
      entities: [leader([3, 0, 0], ['crop']), crop('crop', [0.05, 0, 0]), crop('other', [0.1, 0, 0])],
      steps: [{ advance: 70 }, { advance: 11 }, done(), { advance: 6 }],
    }),
    mini('replay-minion-sow', 73, {
      actions: ['PLANTWEED'],
      actionResults: true,
      flies: { weed: 'weed_forgetmelots' },
      leader: 'lord',
      entities: [leader([3, 0, 0]), soil('soil', [0.05, 0, 0])],
      steps: [{ advance: 70 }],
    }),
    // Following the lord it ignores the player next to it, even one who hits it.
    mini('replay-minion-follow', 74, {
      leader: 'lord',
      entities: [leader([16, 0, 0]), playerAt(3, 0, 0)],
      steps: [
        ...taunt,
        { event: 'attacked', data: { attacker: 'player' }, dataTargets: ['attacker'] },
        { advance: 16 },
        done(),
        { advance: 40 },
      ],
    }),
    // Without a leader it fights only once it has caused havoc.
    mini('replay-minion-lone', 75, {
      entities: [playerAt(0.8, 0, 0)],
      steps: [
        ...taunt,
        { advance: 60 },
        { instanceField: ['hascausedhavoc', true] },
        { event: 'attacked', data: { attacker: 'player' }, dataTargets: ['attacker'] },
        { advance: 16 },
        done(),
        { advance: 40 },
      ],
    }),
    mini('replay-minion-retarget', 76, {
      entities: [playerAt(8, 0, 0)],
      steps: [{ instanceField: ['hascausedhavoc', true] }, ...taunt, { advance: 40 }],
    }),
  ],
  typeImports: [
    [instance, '../lordfruitfly'],
    [minion, '../lordfruitfly'],
    ['FruitFlySaveData', '../lordfruitfly'],
    ['CombatInst', '../../../componets/src/combat'],
    ['LootDropper', '../../../componets/src/lootdropper'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

/** The chance loot LootSetupFn left, as [prefab, chance]. */
const chanceLoot = recording => {
  const calls = ops(recording, 'components.lootdropper', 'AddChanceLoot').map(op => op.args);
  return calls;
};

function config(snapshot) {
  const read = reader(snapshot);
  const { client, master, minion: mini } = read;
  const small = read['client-minion'];
  const { tuning } = master;
  const constants = snapshot.declarations.brainConstants;
  const seasons = ['master-seeds', 'master-seeds-winter'].map(name => chanceLoot(read[name]));
  const saves = recording =>
    recording.operations.filter(op => op.kind === 'return' && op.name === 'OnSave').map(op => op.args[0]);
  const results = name => read.replay(name).replay.operations.filter(op => op.kind === 'actionResult');
  assertChecks(LORD, {
    'one bank': [client, small].map(r => args(r, 'AnimState', 'SetBank')[0] === MINION && facings(r) === 4),
    'the fruit, or eight seeds': [
      JSON.stringify(chanceLoot(master)) === '[["fruitflyfruit",1]]',
      ...seasons.map(loot => loot.length === 8 && loot.every(([seed]) => seed.endsWith('_seeds'))),
    ],
    'attacks a crop': [results('attackplant')[0].args[0] === true, results('minion-attackplant')[0].args[0] === true],
    'sows a weed': [
      read.spawned('sow').join() === 'weed_forgetmelots',
      read.spawned('minion-sow').join() === 'weed_forgetmelots',
    ],
    summons: [entered(read.replay('summon')).includes('buzz'), read.spawned('summon').length > 0],
    'lands, then idles': ['land', 'land-asleep'].map(name => entered(read.replay(name)).join().endsWith('land,idle')),
    // OnSave(inst) returns its table, which EntityScript:GetPersistData reads as references: nothing is saved.
    'saves nothing': [master, mini].map(r => JSON.stringify(saves(r)) === '[{},{}]'),
  });
  const table = clips();
  const fly = (pristine, server) => {
    const [damage] = args(server, 'components.combat', 'SetDefaultDamage');
    return {
      archives: animAssets(pristine).map(archiveName),
      build: args(pristine, 'AnimState', 'SetBuild')[0],
      scale: args(pristine, 'Transform', 'SetScale')[0],
      tags: tags(pristine),
      shadow: args(pristine, 'DynamicShadow', 'SetSize'),
      sounds: written(pristine, 'inst', 'sounds'),
      components: firstArgs(ops(server, 'inst', 'AddComponent')),
      health: args(server, 'components.health', 'SetMaxHealth')[0],
      combat: {
        damage,
        attackPeriod: args(server, 'components.combat', 'SetAttackPeriod')[0],
        range: args(server, 'components.combat', 'SetRange')[0],
        retargetPeriod: args(server, 'components.combat', 'SetRetargetFunction')[0],
      },
      sanityAura: written(server, 'components.sanityaura', 'aura'),
      walkspeed: ops(server, 'components.locomotor', 'walkspeed', { kind: 'write' }).at(-1).args[0],
    };
  };
  const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === LORD).args[1];
  return {
    prefab: snapshot.prefab,
    minionPrefab: MINION,
    bank: MINION,
    facings: 4,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: table, facings: 4 }),
    clipSeconds: clipSeconds(new Map([...table].sort(([a], [b]) => a.localeCompare(b))), LORD),
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetCapsule')[0] },
    lord: { ...fly(client, master), lootTable: { name: LORD, entries: loot } },
    minion: {
      ...fly(small, mini),
      battlecry: written(mini, 'components.combat', 'battlecryenabled'),
      loot: chanceLoot(mini)[0],
    },
    fruit: chanceLoot(master)[0],
    seedChances: seasons[0].map(([, chance]) => chance),
    seedSeasonMod: tuning.SEED_WEIGHT_SEASON_MOD,
    hitSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    shatterSymbol: args(master, 'components.freezable', 'AddShatterFX')[2],
    fireDamageScale: tuning.PLANTMOB_FIRE_DAMAGE_SCALE,
    burnTime: args(master, 'components.burnable', 'SetBurnTime', { line: 91 })[0],
    sleepResistance: args(master, 'components.sleeper', 'SetResistance')[0],
    pathcaps: written(master, 'components.locomotor', 'pathcaps'),
    homeHeight: 20,
    targetRange: { lord: tuning.LORDFRUITFLY_TARGETRANGE, minion: tuning.FRUITFLY_TARGETRANGE },
    deaggroDistance: { lord: tuning.LORDFRUITFLY_DEAGGRO_DIST, minion: tuning.FRUITFLY_DEAGGRO_DIST },
    fruitFlyAmount: tuning.LORDFRUITFLY_FRUITFLY_AMOUNT,
    // farming_manager.lua's timer and spawner.
    spawner: {
      initialTime: tuning.LORDFRUITFLY_INITIALSPAWN_TIME,
      respawnTime: tuning.LORDFRUITFLY_RESPAWN_TIME,
      cropRottedAdvance: tuning.LORDFRUITFLY_CROP_ROTTED_ADVANCE_TIME,
      radius: tuning.LORDFRUITFLY_SPAWNERRADIUS,
      count: tuning.LORDFRUITFLY_SPAWNERCOUNT,
    },
    brain: {
      period: 0.25,
      summonPeriod: tuning.LORDFRUITFLY_SUMMONPERIOD,
      wanderDistance: constants.MAX_WANDER_DIST,
      goHomeDistance: constants.GO_HOME_DIST,
      seeDistance: constants.SEE_DIST,
      runAwayDistance: constants.RUN_AWAY_DIST,
      stopRunAwayDistance: constants.STOP_RUN_AWAY_DIST,
    },
  };
}

function signatures(snapshot) {
  const fly = `${instance} | ${minion}`;
  const test = { target: 'components.sleeper', kind: 'call', parameters: [fly], returnType: 'boolean' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      { ...test, name: 'SetSleepTest' },
      { ...test, name: 'SetWakeTest' },
    ],
    localContracts: {
      common: { parameters: [], returnType: fly },
      common_server: { parameters: [fly], returnType: fly },
      pickseed: { parameters: [], returnType: 'string' },
      OnLoad: { parameters: [fly, 'FruitFlySaveData | undefined'], returnType: 'void' },
      OnSave: { parameters: [fly], returnType: 'FruitFlySaveData' },
      LordLootSetupFunction: { parameters: ['LootDropper'], returnType: 'void' },
      LootSetupFunction: { parameters: ['LootDropper'], returnType: 'void' },
      KeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      RetargetFn: { parameters: [instance], returnType: 'CombatInst | undefined' },
      OnAttacked: { parameters: [fly, '{ attacker?: CombatInst } | undefined'], returnType: 'void' },
      OnDead: { parameters: [], returnType: 'void' },
      RememberKnownLocation: { parameters: [instance], returnType: 'void' },
      ShouldSleep: { parameters: [fly], returnType: 'boolean' },
      ShouldWake: { parameters: [fly], returnType: 'boolean' },
      NumFruitFliesToSpawn: { parameters: [instance], returnType: 'number' },
      IsTargetedByOther: { parameters: [instance, 'unknown', 'unknown'], returnType: 'boolean' },
      fn: { parameters: [], returnType: instance },
      CanTargetAndAttack: { parameters: [minion], returnType: 'boolean' },
      ShouldKeepTarget: { parameters: [minion, 'CombatInst'], returnType: 'boolean' },
      MiniRetargetFn: { parameters: [minion], returnType: 'CombatInst | undefined' },
      MiniOnAttacked: { parameters: [minion, '{ attacker?: CombatInst } | undefined'], returnType: 'void' },
      minifn: { parameters: [], returnType: minion },
    },
  });
}

export default { prefab: LORD, profile, config, signatures };
