import knight from './knight-config.mjs';
import { HEALTH_REGEN, nightmareClockworkProfile } from './nightmare-clockwork-profile.mjs';

/** Its postinits set the home and make it befriendable, as the normal ones do. */
export default nightmareClockworkProfile({
  base: knight,
  replays: ['idle', 'chase', 'attacked', 'electrocute', 'death', 'sleep'],
  voiced: [],
  normal: { client: ['SetBuild'], master: ['SetBuild', 'SetChanceLootTable', ...HEALTH_REGEN] },
  scene: { animations: { knight: ['knight.zip'] } },
});
