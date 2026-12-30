import { pot } from './cookpot-scenes.mjs';
import { defineScene, pigmanAnimations } from './scene-definition.mjs';

/** Not the engine\x27s own, which no source tells: quaker.lua wants what falls from 35 on the ground within 1.5 s. */
const GRAVITY = 40;

const defineCaveScene = (name, seed, { prefabFiles = [], animations = {}, ...rest }) =>
  defineScene(name, seed, {
    cave: true,
    gravity: GRAVITY,
    ...rest,
    extraModules: ['tiledefs', 'recipes', 'ocean_util', 'prefabutil', 'components/lootdropper'],
    prefabFiles: [
      'prefabs/inv_rocks.lua',
      'prefabs/flint.lua',
      'prefabs/warningshadow.lua',
      'prefabs/ground_chunks_breaking.lua',
      ...prefabFiles,
    ],
    animations: {
      rocks: ['rocks.zip'],
      flint: ['flint.zip'],
      warning_shadow: ['warning_shadow.zip'],
      ...animations,
    },
    calls: {
      health: ['DoDelta'],
      workable: ['Destroy'],
      container: ['DropEverything'],
      lootdropper: ['DropLoot'],
      inventoryitem: ['SetLanded'],
      constructionsite: ['RemoveMaterial'],
    },
    quiet: ['perishchange', 'percentusedchange'],
  });

const pigman = { id: 'pigman', prefab: 'pigman', position: [0, 0, 0] };
const potFiles = [
  'prefabs/cookpot.lua',
  'prefabs/container_classified.lua',
  'prefabs/structure_collapse_fx.lua',
  'prefabs/cutstone.lua',
  'prefabs/charcoal.lua',
  'prefabs/twigs.lua',
];
const potAnimations = {
  cook_pot: ['cook_pot.zip'],
  cutstone: ['cutstone.zip'],
  charcoal: ['charcoal.zip'],
  twigs: ['twigs.zip'],
};
const creatures = ['prefabs/pigman.lua', 'prefabs/meats.lua'];

export const caveinBoulderScenes = [
  // A rock on the pigman, and one on a pot. A density of 0 keeps both. The third breaks
  // the rock it lands on and, as three in four do without a density, itself.
  defineCaveScene('quake-rocks', 42, {
    entities: [pigman, pot('pot', 20)],
    steps: [
      { caveIn: ['rocks', 0, 0, 0] },
      { caveIn: ['rocks', 20, 0, 0] },
      { advance: 90 },
      { caveIn: ['rocks', 20, 0] },
      { advance: 90 },
    ],
    prefabFiles: [...potFiles, ...creatures],
    animations: { ...potAnimations, ...pigmanAnimations },
  }),
  // The boulder reaches 2: the pot beside it, the meat and the pigman, and not the second pot.
  defineCaveScene('quake-boulder', 42, {
    entities: [
      pigman,
      pot('pot', 1.5),
      { id: 'carrot', prefab: 'carrot' },
      { id: 'meat', prefab: 'meat', position: [0, 0, 1.5] },
      pot('far', 5),
    ],
    steps: [{ store: ['carrot', 'pot'] }, { caveIn: ['cavein_boulder', 0, 0, 0] }, { advance: 120 }],
    prefabFiles: [...potFiles, ...creatures, 'prefabs/veggies.lua', 'prefabs/cavein_boulder.lua'],
    animations: {
      ...potAnimations,
      ...pigmanAnimations,
      meat: ['meat.zip'],
      carrot: ['carrot.zip'],
      cavein_boulder: ['cavein_boulder.zip'],
      cavein_dust_fx: ['cavein_dust_fx.zip'],
    },
  }),
  // Two whole quakes around the player, up to 60 away: nothing falls within 40 of the pillar, which is then moved off.
  defineCaveScene('quake-pillar', 42, {
    engineCalls: { Physics: ['Teleport'] },
    entities: [
      { id: 'player', health: 150, damage: 10, radius: 0.5, player: true },
      { id: 'pillar', prefab: 'support_pillar', position: [10, 0, 0] },
    ],
    steps: [
      { call: ['pillar', 'MakeReinforced'] },
      { advance: 5 },
      { quake: [3, 2] },
      { advance: 150 },
      { moveTo: ['pillar', 100, 0, 0] },
      { quake: [3, 2] },
      { advance: 150 },
    ],
    prefabFiles: [
      'prefabs/support_pillar.lua',
      'prefabs/constructionsite_classified.lua',
      'prefabs/goldnugget.lua',
      'prefabs/nitre.lua',
    ],
    animations: {
      support_pillar: ['support_pillar.zip'],
      goldnugget: ['gold_nugget.zip'],
      nitre: ['nitre.zip'],
    },
  }),
];
