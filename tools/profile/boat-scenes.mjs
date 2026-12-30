import { pot } from './cookpot-scenes.mjs';
import { defineScene } from './scene-definition.mjs';

/** A player as far as a platform goes: whom the boat tells that it sinks. SGwilson, which drowns them, is not run. */
const sailor = {
  id: 'player',
  health: 150,
  damage: 10,
  radius: 0.5,
  player: true,
  components: ['walkableplatformplayer'],
  position: [0, 0, 1.5],
};

export const boatScenes = [
  // One health is left, and the leak takes one each second. The pot is workable, the meat floats and cut stone sinks.
  defineScene('boat-breaks', 42, {
    ocean: true,
    entities: [
      { id: 'boat', prefab: 'boat' },
      pot('pot', 1.5),
      { id: 'carrot', prefab: 'carrot' },
      { id: 'meat', prefab: 'meat', position: [-1.5, 0, 0] },
      { id: 'stone', prefab: 'cutstone', position: [0, 0, -1.5] },
      sailor,
    ],
    steps: [
      { store: ['carrot', 'pot'] },
      { advance: 5 },
      { health: ['boat', 1] },
      { leak: ['boat', 'med_leak', -1, -1] },
      { advance: 240 },
    ],
    extraModules: ['tiledefs', 'recipes', 'ocean_util', 'prefabutil'],
    prefabFiles: [
      'prefabs/boat.lua',
      'prefabs/boatlip.lua',
      'prefabs/walkingplank.lua',
      'prefabs/burnable_locator_medium.lua',
      'prefabs/boat_leak.lua',
      'prefabs/boards.lua',
      'prefabs/fx.lua',
      'prefabs/cookpot.lua',
      'prefabs/container_classified.lua',
      'prefabs/structure_collapse_fx.lua',
      'prefabs/cutstone.lua',
      'prefabs/charcoal.lua',
      'prefabs/twigs.lua',
      'prefabs/meats.lua',
      'prefabs/veggies.lua',
    ],
    animations: {
      boat_01: ['boat_test.zip'],
      plank: ['boat_plank.zip'],
      boat_leak: ['boat_leak.zip'],
      cook_pot: ['cook_pot.zip'],
      boards: ['boards.zip'],
      cutstone: ['cutstone.zip'],
      charcoal: ['charcoal.zip'],
      twigs: ['twigs.zip'],
      meat: ['meat.zip'],
      carrot: ['carrot.zip'],
    },
    engineCalls: { SoundEmitter: ['PlaySoundWithParams'] },
    calls: {
      health: ['DoDelta'],
      workable: ['Destroy'],
      container: ['DropEverything'],
      lootdropper: ['DropLoot'],
      inventoryitem: ['SetLanded'],
    },
    quiet: ['perishchange', 'percentusedchange', 'stopturning'],
  }),
];
