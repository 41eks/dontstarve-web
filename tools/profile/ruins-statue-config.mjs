import { ruinsStatueScenes } from './nightmare-scenes.mjs';

/**
 * prefabs/statueruins.lua: the ancient statue through the nightmare cycle, and mined in it. The profile has no `config`, as
 * firesuppressor-config.mjs: the TypeScript prefab was ported without one.
 */
const profile = {
  file: 'prefabs/statueruins.lua',
  scenes: ruinsStatueScenes,
  scenarios: [],
};

export default { prefab: 'ruins_statue_mage', profile };
