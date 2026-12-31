import { caveinBoulderScenes } from './cavein-boulder-scenes.mjs';
import { standardScenes } from './standard-scenes.mjs';

/**
 * prefabs/cavein_boulder.lua: what falls in a cave-in, and the scenes of components/quaker.lua that let it and other
 * debris fall. The profile has no `config`, as firesuppressor-config.mjs: the TypeScript boulder was ported without one.
 */
const profile = {
  file: 'prefabs/cavein_boulder.lua',
  scenes: [
    ...caveinBoulderScenes,
    ...standardScenes('cavein_boulder', {
      chains: ['blast', 'sinking'],
      extraModules: ['components/lootdropper'],
      prefabFiles: [
        'prefabs/cavein_boulder.lua',
        'prefabs/inv_rocks.lua',
        'prefabs/flint.lua',
        'prefabs/veggies.lua',
        'prefabs/rock_break_fx.lua',
        'prefabs/underwater_salvageable.lua',
      ],
      animations: {
        cavein_boulder: ['cavein_boulder.zip'],
        rocks: ['rocks.zip'],
        flint: ['flint.zip'],
        farm_plant_seeds: ['farm_plant_seeds.zip'],
      },
    }),
  ],
  scenarios: [],
};

export default { prefab: 'cavein_boulder', profile };
