import { pumpkinBombScenes } from './pumpkin-bomb-scenes.mjs';

/**
 * prefabs/pumpkin_bomb.lua: the thrown pumpkin that explodes where it lands. There is no TypeScript port yet, so the
 * profile has no `config` and only its snapshot is written: the scenes a port is compared with. They run the constructor
 * over the original components, so there are no scenarios.
 */
const profile = {
  file: 'prefabs/pumpkin_bomb.lua',
  scenes: pumpkinBombScenes,
  scenarios: [],
};

export default { prefab: 'pumpkin_bomb', profile };
