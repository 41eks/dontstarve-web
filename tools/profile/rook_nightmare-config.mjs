import { HEALTH_REGEN, nightmareClockworkProfile } from './nightmare-clockwork-profile.mjs';
import rook from './rook-config.mjs';

/** Without the largecreature tag of the normal rook. */
export default nightmareClockworkProfile({
  base: rook,
  replays: ['idle', 'ram', 'attacked', 'electrocute', 'death', 'sleep'],
  voiced: ['soundpath', 'effortsound'],
  normal: { client: ['SetBuild', 'AddTag'], master: ['SetBuild', 'AddTag', 'SetChanceLootTable', ...HEALTH_REGEN] },
  scene: { animations: { rook: ['rook.zip', 'rook_attacks.zip'] } },
});
