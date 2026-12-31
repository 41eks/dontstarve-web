import { taserScenes } from './wx78module-taser-scenes.mjs';

/**
 * prefabs/wx78_modules.lua: MakeModule over the `taser` entry of wx78_moduledefs.lua, whose callbacks answer a hit. There
 * is no TypeScript port yet, so the profile has no `config` and only its snapshot is written: the scenes a port is compared
 * with. They run the constructor over the original components, so there are no scenarios.
 */
const profile = {
  file: 'prefabs/wx78_modules.lua',
  scenes: taserScenes,
  scenarios: [],
};

export default { prefab: 'wx78module_taser', profile };
