import { nightmareLightScenes } from './nightmare-scenes.mjs';

/**
 * prefabs/nightmarelight.lua: the nightmare light through the nightmare cycle, with what comes out of it. The profile has no `config`, as
 * firesuppressor-config.mjs: the TypeScript prefab was ported without one.
 */
const profile = {
  file: 'prefabs/nightmarelight.lua',
  scenes: nightmareLightScenes,
  scenarios: [],
};

export default { prefab: 'nightmarelight', profile };
