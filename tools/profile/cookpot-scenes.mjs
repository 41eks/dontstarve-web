import { defineScene } from './scene-definition.mjs';

/** A scene around a crock pot: with the dwarf star that lights it, the fire, and the loot of a pot blown up. */
export const defineBuildingScene = (
  name,
  seed,
  { prefabFiles = [], animations = {}, calls = {}, extraModules = [], quiet = [], ...rest },
) =>
  defineScene(name, seed, {
    ...rest,
    // cooking.lua reads the tiles that fish live in; the loot of a building is that of its recipe.
    extraModules: ['tiledefs', 'recipes', 'ocean_util', ...extraModules],
    prefabFiles: [
      'prefabs/cookpot.lua',
      'prefabs/container_classified.lua',
      'prefabs/stafflight.lua',
      'prefabs/fire.lua',
      'prefabs/firefx_light.lua',
      'prefabs/smoke_plant.lua',
      'prefabs/structure_collapse_fx.lua',
      'prefabs/cutstone.lua',
      'prefabs/charcoal.lua',
      'prefabs/twigs.lua',
      ...prefabFiles,
    ],
    animations: {
      cook_pot: ['cook_pot.zip'],
      star_hot: ['star_hot.zip'],
      cutstone: ['cutstone.zip'],
      charcoal: ['charcoal.zip'],
      twigs: ['twigs.zip'],
      ...animations,
    },
    calls: {
      workable: ['WorkedBy'],
      burnable: ['StartWildfire', 'Ignite', 'Extinguish'],
      propagator: ['AddHeat'],
      container: ['DropEverything'],
      stewer: ['StopCooking'],
      lootdropper: ['DropLoot'],
      ...calls,
    },
    quiet: ['perishchange', 'percentusedchange', ...quiet],
  });

export const pot = (id, x) => ({ id, prefab: 'cookpot', position: [x, 0, 0] });
export const star = x => ({ id: 'star', prefab: 'stafflight', position: [x, 0, 0] });
const icebox = (id, x) => ({ id, prefab: 'icebox', position: [x, 0, 0] });
const bomb = x => ({ id: 'bomb', prefab: 'pumpkin_bomb', position: [x, 0, 0] });
const meat = { id: 'meat', prefab: 'meat' };
const carrot = { id: 'carrot', prefab: 'carrot' };
const store = (item, container) => ({ store: [item, container] });
/** ExplodeOnChew: explodes at once, without an attacker. Its 4 work brings down any building of up to 4 at once. */
const explode = { call: ['bomb', 'ExplodeOnChew'] };

export const cookpotScenes = [
  // The bomb is the worker. The second icebox stands 4 away, outside the 3.5 of the blast.
  defineBuildingScene('bomb-buildings', 42, {
    entities: [pot('pot', 0), meat, carrot, icebox('near', 2), icebox('far', 5), bomb(1)],
    steps: [store('meat', 'pot'), store('carrot', 'pot'), explode, { advance: 60 }],
    prefabFiles: [
      'prefabs/icebox.lua',
      'prefabs/meats.lua',
      'prefabs/veggies.lua',
      'prefabs/gears.lua',
      'prefabs/goldnugget.lua',
      'prefabs/pumpkin_bomb.lua',
    ],
    animations: {
      icebox: ['ice_box.zip'],
      meat: ['meat.zip'],
      carrot: ['carrot.zip'],
      gears: ['gears.zip'],
      goldnugget: ['gold_nugget.zip'],
      pumpkin_bomb: ['pumpkin_bomb.zip'],
    },
  }),
  // The star heats what is within 3: `a`, whose fire then lights `b`. `c` is out of reach of all three. The bomb waits
  // far away and brings down both burnt pots.
  defineBuildingScene('star-burns', 42, {
    entities: [star(0), pot('a', 2), pot('b', 4), pot('c', 14), meat, bomb(40)],
    steps: [store('meat', 'a'), { advance: 1500 }, { moveTo: ['bomb', 3, 0, 0] }, explode, { advance: 60 }],
    prefabFiles: ['prefabs/meats.lua', 'prefabs/pumpkin_bomb.lua'],
    animations: { meat: ['meat.zip'], pumpkin_bomb: ['pumpkin_bomb.zip'] },
  }),
];
