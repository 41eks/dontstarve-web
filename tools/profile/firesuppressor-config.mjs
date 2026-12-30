import { firesuppressorScenes } from './firesuppressor-scenes.mjs';

/**
 * prefabs/firesuppressor.lua: the Ice Flingomatic. There is no TypeScript port yet, so the profile has no `config` and
 * only its snapshot is written: the scenes a port is compared with. They run the constructor over the original
 * components and SGfiresuppressor, so there are no scenarios.
 */
const profile = {
  file: 'prefabs/firesuppressor.lua',
  scenes: firesuppressorScenes,
  scenarios: [],
};

export default { prefab: 'firesuppressor', profile };
