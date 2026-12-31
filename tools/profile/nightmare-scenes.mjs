import { defineScene } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** A cave whose ruins go through the nightmare cycle, from `phase` on: `calm` where a scene names none. */
const defineNightmareScene = (name, seed, { phase, prefabFiles = [], animations = {}, ...rest }) =>
  defineScene(name, seed, {
    nightmare: { phase },
    ...rest,
    extraModules: ['tiledefs', 'recipes', 'ocean_util', 'prefabutil', 'worldsettingsutil', 'components/lootdropper'],
    // queen_torch.lua defines FindClosestQueenTorch, which the brains of shadows ask for.
    prefabFiles: ['prefabs/fx.lua', 'prefabs/nightmarefuel.lua', 'prefabs/queen_torch.lua', ...prefabFiles],
    animations: { nightmarefuel: ['nightmarefuel.zip'], ...animations },
  });

const next = { nextNightmare: true };
const player = { id: 'player', health: 150, damage: 10, radius: 0.5, player: true, inventory: true };

const creatures = {
  prefabFiles: ['prefabs/nightmarecreature.lua', 'prefabs/nightmarelightfx.lua'],
  animations: {
    shadowcreature1: ['shadow_insanity1_basic.zip'],
    shadowcreature2: ['shadow_insanity2_basic.zip'],
    shadowcreature3: ['shadow_insanity3_basic.zip'],
  },
  calls: {
    childspawner: ['StartSpawning', 'StopSpawning', 'StartRegen', 'StopRegen', 'SpawnChild', 'DoRegen'],
    health: ['Kill', 'SetPercent'],
    lootdropper: ['DropLoot'],
  },
  engineCalls: { Light: ['Enable', 'SetRadius'] },
};

/** A phase shows up to 2 s after the clock's. A creature comes out as the wild one shows, and dies within 60 s of dawn. */
const spawnerScenes = (prefab, prefabFile, animations) => {
  const scene = (name, seed, options) =>
    defineNightmareScene(name, seed, {
      ...creatures,
      ...options,
      prefabFiles: [prefabFile, ...creatures.prefabFiles],
      animations: { ...animations, ...creatures.animations },
    });
  const spawner = { id: prefab, prefab, position: [0, 0, 0] };
  return [
    // The whole cycle. No player is near, so what comes out in the wild phase wanders until dawn takes it.
    scene('nightmare-cycle', 42, {
      entities: [spawner],
      steps: [next, { advance: 90 }, next, { advance: 300 }, next, { advance: 1890 }, next, { advance: 240 }],
    }),
    // Straight from wild to calm: without a dawn, the spawner itself kills what is outside, which by then fights the player.
    scene('nightmare-cut-short', 43, {
      phase: 'wild',
      entities: [spawner, { ...player, health: 1000, position: [8, 0, 0] }],
      steps: [{ advance: 300 }, { setNightmare: 'calm' }, { advance: 240 }],
    }),
    // Asleep: a change that waits is shown at once, as are the later ones, and the creature only comes out on waking.
    scene('nightmare-asleep', 44, {
      entities: [spawner],
      steps: [
        next,
        { sleep: prefab },
        next,
        { advance: 300 },
        { wake: prefab },
        { advance: 60 },
        next,
        next,
        { advance: 90 },
      ],
    }),
  ];
};

export const fissureScenes = [
  ...standardScenes('fissure', {
    chains: ['blast'],
    prefabFiles: ['prefabs/nightmarefissure.lua', 'prefabs/nightmarelightfx.lua', 'prefabs/fx.lua'],
    animations: {
      nightmare_crack_upper: ['nightmare_crack_upper.zip'],
      nightmare_crack_upper_fx: ['nightmare_crack_upper_fx.zip'],
      mutate_fx: ['mutate_fx.zip'],
    },
    nightmare: { phase: 'calm' },
    at: 20,
    // The dreadstone has grown, which is what can be mined.
    prepare: [{ call: ['subject', 'OnDreadstoneMineCooldown'] }, { advance: 30 }],
  }),
  ...spawnerScenes('fissure', 'prefabs/nightmarefissure.lua', {
    nightmare_crack_upper: ['nightmare_crack_upper.zip'],
    nightmare_crack_upper_fx: ['nightmare_crack_upper_fx.zip'],
  }),
];

export const nightmareLightScenes = spawnerScenes('nightmarelight', 'prefabs/nightmarelight.lua', {
  rock_light: ['rock_light.zip'],
  rock_light_fx: ['rock_light_fx.zip'],
});

const statuePrefabs = {
  prefabFiles: [
    'prefabs/statueruins.lua',
    'prefabs/gem.lua',
    'prefabs/thulecite.lua',
    'prefabs/structure_collapse_fx.lua',
    ...creatures.prefabFiles,
  ],
  animations: {
    statue_ruins: ['statue_ruins.zip'],
    gems: ['gems.zip'],
    thulecite: ['thulecite.zip'],
    ...creatures.animations,
  },
};

export const ruinsStatueScenes = [
  ...standardScenes('ruins_statue_mage', {
    chains: ['blast', 'sinking'],
    extraModules: ['components/lootdropper'],
    ...statuePrefabs,
  }),
  // One statue is whole, the other half mined: each keeps its stage while the phase changes its suffix and its light.
  defineNightmareScene('nightmare-cycle', 42, {
    ...statuePrefabs,
    calls: { workable: ['WorkedBy'] },
    engineCalls: { Light: ['Enable', 'SetRadius'], AnimState: ['SetBloomEffectHandle', 'ClearBloomEffectHandle'] },
    entities: [
      { id: 'statue', prefab: 'ruins_statue_mage', position: [0, 0, 0] },
      { id: 'mined', prefab: 'ruins_statue_mage', position: [6, 0, 0] },
      { ...player, position: [6, 0, 2] },
    ],
    steps: [{ work: ['mined', 'player', 5] }, ...[next, next, next, next].flatMap(step => [step, { advance: 120 }])],
  }),
  // Mined to the end in the wild phase, three in ten let a nightmare out; none does once it is over.
  defineNightmareScene('nightmare-mined', 42, {
    ...statuePrefabs,
    phase: 'wild',
    calls: { workable: ['WorkedBy'], lootdropper: ['DropLoot'] },
    entities: [
      ...Array.from({ length: 6 }, (_, index) => ({
        id: `wild-${index + 1}`,
        prefab: 'ruins_statue_mage',
        position: [index * 4, 0, 0],
      })),
      ...Array.from({ length: 6 }, (_, index) => ({
        id: `dawn-${index + 1}`,
        prefab: 'ruins_statue_mage',
        position: [index * 4, 0, 10],
      })),
      { ...player, position: [100, 0, 0] },
    ],
    steps: [
      ...Array.from({ length: 6 }, (_, index) => ({ work: [`wild-${index + 1}`, 'player', 10] })),
      next,
      { advance: 90 },
      ...Array.from({ length: 6 }, (_, index) => ({ work: [`dawn-${index + 1}`, 'player', 10] })),
      { advance: 30 },
    ],
  }),
];

export const atriumStatueScenes = [
  defineNightmareScene('nightmare-cycle', 42, {
    prefabFiles: ['prefabs/atrium_statue.lua'],
    animations: { atrium_statue: ['atrium_statue.zip'] },
    entities: [
      { id: 'statue', prefab: 'atrium_statue', position: [0, 0, 0] },
      { id: 'asleep', prefab: 'atrium_statue_facing', position: [6, 0, 0] },
    ],
    steps: [next, { advance: 90 }, next, { sleep: 'asleep' }, { advance: 90 }, next, { advance: 90 }],
  }),
];

const timepiece = { id: 'timepiece', prefab: 'nightmare_timepiece' };
const inspect = { inspect: ['timepiece', 'player'] };
const timepieceScene = (name, seed, options) =>
  defineNightmareScene(name, seed, {
    prefabFiles: ['prefabs/nightmare_timepiece.lua'],
    animations: { nightmare_watch: ['nightmare_timepiece.zip'] },
    calls: { inventoryitem: ['ChangeImageName'] },
    ...options,
    entities: [timepiece, player],
  });

export const nightmareTimepieceScenes = [
  ...standardScenes('nightmare_timepiece', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/nightmare_timepiece.lua'],
    animations: { nightmare_watch: ['nightmare_timepiece.zip'] },
  }),
  // The clock runs by itself: 5 of its segments and up to 3 more for the wild phase, read in each third of it.
  timepieceScene('nightmare-clock', 42, {
    phase: 'warn',
    steps: [
      inspect,
      { carry: ['timepiece', 'player'] },
      { advance: 6000 },
      inspect,
      { advance: 1800 },
      inspect,
      { advance: 1800 },
      inspect,
      { advance: 4500 },
      inspect,
    ],
  }),
  // While the gateway holds the wild phase, neither the clock nor the one who asks for the next moves it on.
  timepieceScene('nightmare-locked', 43, {
    steps: [
      { lockNightmare: 'wild' },
      { advance: 1 },
      inspect,
      next,
      { setNightmare: 'calm' },
      { advance: 7500 },
      inspect,
      { lockNightmare: false },
      { advance: 1 },
      inspect,
    ],
  }),
];

/** No player is near: a monkey turned by the nightmare would go for them. */
const monkeyScene = (name, seed, options) =>
  defineNightmareScene(name, seed, {
    prefabFiles: ['prefabs/monkey.lua', 'prefabs/poop.lua', 'prefabs/meats.lua', 'prefabs/shadowwaxwell.lua'],
    animations: { kiki: ['kiki_basic.zip'], poop: ['poop.zip'], statue_ruins_fx: ['statue_ruins_fx.zip'] },
    calls: { lootdropper: ['SetLoot', 'SetChanceLootTable'], acidinfusible: ['SetMultipliers'], timer: ['StartTimer'] },
    engineCalls: { AnimState: ['SetBuild', 'SetMultColour'] },
    positions: true,
    ...options,
  });

export const monkeyScenes = [
  // The ruins turn one monkey for the wild phase and dawn. The other changes only once it is there, and back only with
  // the calm, though it left before.
  monkeyScene('nightmare-rooms', 42, {
    entities: [
      { id: 'ruins', prefab: 'monkey', position: [0, 0, 0] },
      { id: 'cave', prefab: 'monkey', position: [100, 0, 0] },
    ],
    steps: [
      { advance: 10 },
      next,
      { advance: 30 },
      next,
      { advance: 30 },
      { moveTo: ['cave', 20, 0, 0] },
      { advance: 30 },
      next,
      { advance: 30 },
      { moveTo: ['cave', 100, 0, 0] },
      { advance: 30 },
      next,
      { advance: 60 },
    ],
  }),
  // Forced by a shadow trap: the first is let go in the calm, the second in the wild phase, which keeps it.
  monkeyScene('nightmare-forced', 43, {
    entities: [
      { id: 'short', prefab: 'monkey', position: [0, 0, 0] },
      { id: 'long', prefab: 'monkey', position: [20, 0, 0] },
    ],
    steps: [
      { advance: 10 },
      { forceNightmare: ['short', 2] },
      { forceNightmare: ['long', 6] },
      { advance: 120 },
      { setNightmare: 'wild' },
      { advance: 120 },
      next,
      next,
      { advance: 60 },
    ],
  }),
];
