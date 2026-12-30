import { caveinBoulderScenes } from './cavein-boulder-scenes.mjs';

/**
 * prefabs/cavein_boulder.lua: what falls in a cave-in, and the scenes of components/quaker.lua that let it and other
 * debris fall. The profile has no `config`, as firesuppressor-config.mjs: the TypeScript boulder was ported without one.
 */
const profile = {
  file: 'prefabs/cavein_boulder.lua',
  scenes: caveinBoulderScenes,
  scenarios: [],
};

export default { prefab: 'cavein_boulder', profile };
