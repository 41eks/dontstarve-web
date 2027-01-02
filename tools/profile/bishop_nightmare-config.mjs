import bishop from './bishop-config.mjs';
import { HEALTH_REGEN, nightmareClockworkProfile } from './nightmare-clockwork-profile.mjs';

export default nightmareClockworkProfile({
  base: bishop,
  replays: ['idle', 'chase', 'attacked', 'electrocute', 'death', 'sleep'],
  voiced: ['soundpath', 'effortsound'],
  normal: { client: ['SetBuild'], master: ['SetBuild', 'SetChanceLootTable', ...HEALTH_REGEN] },
  scene: {
    prefabFiles: ['prefabs/bishop_charge.lua'],
    animations: {
      bishop: ['bishop.zip'],
      bishop_attack: ['bishop_attack.zip'],
      wx78_taser_blast_fx: ['wx78_taser_blast_fx.zip'],
    },
  },
});
