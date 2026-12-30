import { huskScenes } from './armor-lunarplant-husk-scenes.mjs';

/**
 * prefabs/armor_lunarplant.lua: huskfn, the brightshade armor of Wormwood. There is no TypeScript port yet, so the profile
 * has no `config` and only its snapshot is written: the scenes a port is compared with. They run the constructor over the
 * original components, so there are no scenarios.
 */
const profile = {
  file: 'prefabs/armor_lunarplant.lua',
  scenes: huskScenes,
  scenarios: [],
};

export default { prefab: 'armor_lunarplant_husk', profile };
