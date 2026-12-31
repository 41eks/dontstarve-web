import { pumpkinBombScenes } from './pumpkin-bomb-scenes.mjs';

/**
 * prefabs/pumpkin_bomb.lua: the thrown pumpkin that explodes where it lands. The profile has no `config`, so
 * only its snapshot is written: the scenes that packages/prefab/tests/pumpkinBombScenes.test.ts compares the port with.
 * They run the constructor over the original components, so there are no scenarios.
 */
const profile = {
  file: 'prefabs/pumpkin_bomb.lua',
  scenes: pumpkinBombScenes,
  scenarios: [],
};

export default { prefab: 'pumpkin_bomb', profile };
