import { pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** prefabs/pighouse.lua in the standard scenes, at night: its pigman is at home. It has no `config`: no schema yet. */
const profile = {
  file: 'prefabs/pighouse.lua',
  scenes: standardScenes('pighouse', {
    chains: ['blast', 'fire', 'sinking'],
    clock: { phase: 'night' },
    settle: 60,
    extraModules: ['worldsettingsutil'],
    prefabFiles: ['prefabs/pighouse.lua', 'prefabs/pigman.lua', 'prefabs/pigskin.lua'],
    animations: { ...pigmanAnimations, pig_house: ['pig_house.zip'], pigskin: ['pigskin.zip'] },
    calls: { spawner: ['GoHome', 'ReleaseChild'] },
  }),
  scenarios: [],
};

export default { prefab: 'pighouse', profile };
