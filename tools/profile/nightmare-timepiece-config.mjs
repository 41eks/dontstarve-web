import { nightmareTimepieceScenes } from './nightmare-scenes.mjs';

/**
 * prefabs/nightmare_timepiece.lua: the Thulecite Medallion, which reads the nightmare clock. The profile has no `config`, as
 * firesuppressor-config.mjs: the TypeScript prefab was ported without one.
 */
const profile = {
  file: 'prefabs/nightmare_timepiece.lua',
  scenes: nightmareTimepieceScenes,
  scenarios: [],
};

export default { prefab: 'nightmare_timepiece', profile };
