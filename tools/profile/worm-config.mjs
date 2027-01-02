import { clipCatalog } from './clip-scan.mjs';
import {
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
import { byName, player } from './spider-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'WormInstance';
const wormClips = () => bankClips('anim/worm.zip', 'worm');

const componentMethods = {
  acidinfusible: ['SetFXLevel', 'SetMultipliers'],
  combat: ['ShareTarget', 'SetKeepTargetFunction', 'SetRetargetFunction', 'SetRange'],
  eater: ['SetDiet', 'CanEat', 'TimeSinceLastEating'],
  inventory: ['FindItem', 'IsFull', 'IsInsulated'],
  locomotor: ['SetSlowMultiplier'],
  playerprox: ['SetDist', 'SetOnPlayerNear', 'SetOnPlayerFar'],
};

const master = (name, seed, options = {}) => ({
  name,
  prefab: 'worm',
  master: true,
  seed,
  stategraph: true,
  componentMethods,
  taskHandles: true, // HomeTask, _lighttask and attacktask are cancelled by their callbacks.
  uiStrings: true, // componentutil.lua reads UI labels
  ...options,
});

/** A MasterSim replay of SGworm and wormbrain on open ground, 40 seconds in, math.random() fixed at .5 unless given. */
const replay = (name, seed, { declarations, sourceComponents, ...options } = {}) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    ...(sourceComponents ? { sourceComponents } : {}),
    queries: {
      health: { IsDead: false },
      inventory: { IsFull: false, IsInsulated: false },
      drownable: { GetFallingReason: 'nil' },
    },
    spawnStubs: ['electrocute_fx'],
    animationFrames: Object.fromEntries([...wormClips()].map(([clip, { entries }]) => [clip, entries[0].frames])),
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      random: 0.5,
      startTick: 1200,
      requires: ['componentutil', 'physics', 'components/combat_replica'],
      entities: [],
      ...options,
    },
  });

const attacked = () => ({ event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] });
const done = event => ({ animationDone: event });
const near = { ...player, position: [2, 0, 0], timeAlive: 100 };
const meat = {
  id: 'meat',
  prefab: 'meat',
  position: [1, 0, 0],
  tags: ['edible_MEAT', '_inventoryitem'],
  pickableItem: true,
  food: true,
  noncombat: true,
  timeAlive: 10,
};
const plant = {
  id: 'plant',
  prefab: 'cave_banana_tree',
  position: [1, 0, 0],
  tags: ['pickable'],
  noncombat: true,
  timeAlive: 10,
  pickable: true,
};
const plants = [
  [-4, 0, -4],
  [-5, 0, -3],
  [-3, 0, -5],
].map((position, i) => ({ id: `plant${i}`, prefab: 'flower_cave', position, tags: ['pickable'], noncombat: true }));
const feeding = { actions: ['PICKUP', 'PICK', 'HARVEST', 'EAT'], actionResults: true };

/**
 * prefabs/worm.lua default_fn: the depths worm. It roams underground until LookForHome finds a lush spot, and lies there
 * as a glowing plant that bites whoever comes near or picks it.
 */
const profile = {
  file: 'prefabs/worm.lua',
  scenes: standardScenes('worm', {
    chains: ['combat'],
    prefabFiles: ['prefabs/worm.lua', 'prefabs/meats.lua', 'prefabs/wormlight.lua'],
    animations: { worm: ['worm.zip'], monstermeat: ['meat_monster.zip'], worm_light: ['worm_light.zip'] },
    extraModules: [
      'components/lootdropper',
      'behaviours/standstill',
      'behaviours/wander',
      'behaviours/chaseandattack',
      'behaviours/leash',
      'behaviours/doaction',
    ],
  }),
  requires: ['class', 'componentutil', 'brain', 'behaviourtree', 'util', 'simutil', 'behaviours/doaction'],
  typeImports: [
    [instance, '../worm'],
    ['PrefabInstance', '../prefabInstance'],
    ['CombatInst', '../../../componets/src/combat'],
  ],
  replayAnimationSeconds: () => clipSeconds(wormClips(), 'worm'),
  scenarios: [
    { name: 'client', prefab: 'worm', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      tuning: [
        'WORM_DAMAGE',
        'WORM_ATTACK_PERIOD',
        'WORM_ATTACK_DIST',
        'WORM_HEALTH',
        'WORM_CHASE_TIME',
        'WORM_CHASE_DIST',
        'WORM_LURE_TIME',
        'WORM_LURE_VARIANCE',
        'WORM_LURE_COOLDOWN',
        'WORM_FOOD_DIST',
        'WORM_EATING_COOLDOWN',
        'WORM_WANDER_DIST',
        'WORM_TARGET_DIST',
        'SANITYAURA_SMALL',
        'HAUNT_CHANCE_ALWAYS',
        'HAUNT_PANIC_TIME_SMALL',
        'HAUNT_SMALL',
      ],
      steps: [
        // The light: on, twenty steps up to its full radius, and off again.
        { call: ['turnonlight', 'self'] },
        ...Array.from({ length: 20 }, () => ({ periodic: true })),
        { call: ['turnofflight', 'self'] },
        ...Array.from({ length: 20 }, () => ({ periodic: true })),
        { event: ['attacked', { attacker: 'tagged:player' }] },
        { field: ['inspectable', 'getstatus', 'self'] },
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] },
      ],
    }),
    // Without a target or a home: it wanders about where it is.
    replay('replay-wander', 60, {
      declarations: true,
      steps: [
        { advance: 60 },
        done('animover'),
        { advance: 40 },
        done('animover'),
        { advance: 45 },
        done('animover'),
        { advance: 20 },
      ],
    }),
    // retargetfn finds someone in WORM_TARGET_DIST by itself; the bite lands at frame 25.
    replay('replay-fight', 61, {
      entities: [near],
      steps: [{ advance: 140 }, done('animover'), { advance: 90 }],
    }),
    // Three pickable plants round the first point of its spiral: LookForHome settles there, and the next run ends the task.
    replay('replay-home', 62, {
      sourceComponents: ['knownlocations'],
      locations: 'source',
      walkTo: true,
      entities: plants,
      steps: [{ advance: 5 }, { periodic: true }, { advance: 12 }, { periodic: true }, { advance: 5 }],
    }),
    // Another worm lives there: no home.
    replay('replay-home-claimed', 73, {
      stategraphOnly: true,
      entities: [...plants, { id: 'worm', prefab: 'worm', position: [10, 0, 10], tags: ['worm'], noncombat: true }],
      steps: [{ advance: 5 }, { periodic: true }, { advance: 2 }],
    }),
    // It reaches home and lies in wait until its timeout; none follows within WORM_LURE_COOLDOWN.
    replay('replay-lure', 63, {
      walkTo: true,
      locations: { home: [0, 0, 0] },
      steps: [
        { advance: 5 },
        { arrive: true },
        { advance: 21 },
        done('animover'),
        { advance: 910 },
        done('animover'),
        { advance: 20 },
      ],
    }),
    // Someone comes near the lure: it bites 2.5 seconds later. Someone who leaves in time is spared.
    replay('replay-lure-near', 64, {
      stategraphOnly: true,
      entities: [near],
      steps: [
        { advance: 1 },
        { event: 'dolure' },
        { advance: 21 },
        done('animover'),
        { advance: 5 },
        { run: ['playerprox', 'SetOnPlayerNear', 'self', 'target:player'] },
        { advance: 10 },
        { run: ['playerprox', 'SetOnPlayerFar', 'self'] },
        { advance: 80 },
        { run: ['playerprox', 'SetOnPlayerNear', 'self', 'target:player'] },
        { advance: 80 },
        done('animover'),
        { advance: 40 },
        done('animover'),
        { advance: 5 },
      ],
    }),
    // A haunted lure gives itself up.
    replay('replay-lure-haunt', 74, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'dolure' },
        { advance: 21 },
        done('animover'),
        { advance: 5 },
        { run: ['hauntable', 'SetOnHauntFn', 'self'] },
        { advance: 20 },
        done('animover'),
        { advance: 3 },
      ],
    }),
    // Underground nothing hits it; the taunt's first frames do.
    replay('replay-attacked', 65, {
      stategraphOnly: true,
      entities: [near],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 5 },
        { goToState: 'taunt' },
        { advance: 5 },
        attacked(),
        { advance: 40 },
        done('animover'),
        { advance: 2 },
        { goToState: 'taunt' },
        { advance: 25 },
        attacked(),
        { advance: 30 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    replay('replay-pickup', 66, {
      ...feeding,
      locations: { home: [0, 0, 0] },
      startTick: 300,
      entities: [meat],
      steps: [{ advance: 45 }, done('animover'), { advance: 10 }],
    }),
    replay('replay-pick', 67, {
      ...feeding,
      locations: { home: [0, 0, 0] },
      startTick: 300,
      entities: [plant],
      steps: [{ advance: 45 }, done('animover'), { advance: 10 }],
    }),
    // It ate ten seconds ago: WORM_EATING_COOLDOWN.
    replay('replay-fed', 68, {
      ...feeding,
      locations: { home: [0, 0, 0] },
      startTick: 300,
      entities: [meat],
      steps: [{ componentField: ['eater', 'lasteattime', 'now'] }, { advance: 18 }],
    }),
    replay('replay-eat', 69, {
      ...feeding,
      stategraphOnly: true,
      entities: [meat],
      steps: [
        { advance: 1 },
        { bufferedAction: { name: 'EAT', target: 'meat' } },
        { advance: 85 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    replay('replay-walk-stop', 70, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 5 },
        done('animover'),
        { advance: 25 },
        { locomotor: ['Stop'] },
        { advance: 11 },
        done('animover'),
        { advance: 10 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    replay('replay-electrocute', 71, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { goToState: 'taunt' },
        { advance: 3 },
        { event: 'electrocute', data: {} },
        { advance: 60 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    replay('replay-death', 72, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'death', data: { cause: 'unknown' } }, { advance: 40 }],
    }),
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const clips = wormClips();
  const light = name => args(client, 'Light', name);
  return {
    prefab: snapshot.prefab,
    animationArchive: 'worm.zip',
    buildArchive: `${build}.zip`,
    bank,
    build,
    facings: facings(client),
    initialClip: 'idle_loop',
    initialLoop: true,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) }),
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetCapsule')[0] },
    light: { intensity: light('SetIntensity')[0], falloff: light('SetFalloff')[0], colour: light('SetColour') },
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: args(master, 'components.health', 'SetMaxHealth')[0],
    combat: {
      range: args(master, 'components.combat', 'SetRange')[0],
      damage: args(master, 'components.combat', 'SetDefaultDamage')[0],
      attackPeriod: args(master, 'components.combat', 'SetAttackPeriod')[0],
    },
    walkspeed: written(master, 'components.locomotor', 'walkspeed'),
    slowMultiplier: args(master, 'components.locomotor', 'SetSlowMultiplier')[0],
    diet: args(master, 'components.eater', 'SetDiet'),
    playerprox: args(master, 'components.playerprox', 'SetDist'),
    chanceLootTable: args(master, 'components.lootdropper', 'SetChanceLootTable')[0],
    acid: {
      fxLevel: args(master, 'components.acidinfusible', 'SetFXLevel')[0],
      multipliers: args(master, 'components.acidinfusible', 'SetMultipliers')[0],
    },
    tuning: master.tuning,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      OnUpdateLight: { parameters: [instance, 'number'], returnType: 'void' },
      turnonlight: { parameters: [instance], returnType: 'void' },
      turnofflight: { parameters: [instance], returnType: 'void' },
      IsAlive: { parameters: ['PrefabInstance'], returnType: 'boolean' },
      retargetfn: { parameters: [instance], returnType: 'PrefabInstance | undefined' },
      shouldKeepTarget: { parameters: [instance, 'PrefabInstance | undefined'], returnType: 'boolean' },
      onpickedfn: { parameters: [instance, 'PrefabInstance | undefined'], returnType: 'void' },
      displaynamefn: { parameters: [instance], returnType: 'string' },
      getstatus: { parameters: [instance], returnType: "'PLANT' | 'DIRT' | 'WORM'" },
      areaislush: { parameters: ['number', 'number', 'number'], returnType: 'boolean' },
      notclaimed: { parameters: ['number', 'number', 'number'], returnType: 'boolean' },
      playernear: { parameters: [instance, 'PrefabInstance'], returnType: 'void' },
      playerfar: { parameters: [instance], returnType: 'void' },
      IsWorm: { parameters: ['CombatInst'], returnType: 'boolean' },
      CustomOnHaunt: { parameters: [instance], returnType: 'boolean' },
    },
  });
}

export default { prefab: 'worm', profile, config, signatures };
