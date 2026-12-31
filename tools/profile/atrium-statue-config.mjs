import { atriumStatueScenes } from './nightmare-scenes.mjs';

/**
 * prefabs/atrium_statue.lua: the atrium statue through the nightmare cycle. The profile has no `config`, as
 * firesuppressor-config.mjs: the TypeScript prefab was ported without one.
 */
const profile = {
  file: 'prefabs/atrium_statue.lua',
  scenes: atriumStatueScenes,
  scenarios: [],
};

export default { prefab: 'atrium_statue', profile };
