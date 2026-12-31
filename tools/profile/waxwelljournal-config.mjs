import { shadowTrapScenes } from './waxwelljournal-scenes.mjs';
import { standardScenes } from './standard-scenes.mjs';

/**
 * prefabs/waxwelljournal.lua: the Codex Umbra, for the shadow trap its third spell sets (prefabs/shadow_trap.lua). There is
 * no TypeScript port yet, so the profile has no `config` and only its snapshot is written: the scenes a port is compared
 * with. They run the constructor over the original components, so there are no scenarios.
 */
const profile = {
  file: 'prefabs/waxwelljournal.lua',
  scenes: [
    ...shadowTrapScenes,
    ...standardScenes('waxwelljournal', {
      chains: ['fire', 'sinking'],
      prefabFiles: ['prefabs/waxwelljournal.lua', 'prefabs/ash.lua'],
      animations: { book_maxwell: ['book_maxwell.zip'], ashes: ['ash.zip'] },
    }),
  ],
  scenarios: [],
};

export default { prefab: 'waxwelljournal', profile };
