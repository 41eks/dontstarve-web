import { lunarFlameScenes } from './willow-ember-scenes.mjs';

/**
 * prefabs/willow_ember.lua, for the lunar flame of the skill `willow_allegiance_lunar_fire` (prefabs/flamethrower_fx.lua and
 * the breath of prefabs/warg_mutated_fx.lua). The profile has no `config`, so only its snapshot is written: the
 * scenes that packages/prefab/tests/willowEmberScenes.test.ts compares the port with.
 */
const profile = {
  file: 'prefabs/willow_ember.lua',
  scenes: lunarFlameScenes,
  scenarios: [],
};

export default { prefab: 'willow_ember', profile };
