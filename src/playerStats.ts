import { playerInstance } from './player';
import type { SavedPlayer } from './save/types';

export { WILSON_HEALTH, WILSON_HUNGER, WILSON_SANITY } from '@dontstarve-web/prefab/player_common';
export const playerStats = playerInstance.stats;

/** player_classified isghostmode: set by OnMakePlayerGhost, read by playervision and the HUD. */
export const playerGhostMode = playerInstance.ghostMode;

/** Persist numerical stats rather than runtime signals and subscriptions. */
export function getPlayerStats(data = playerInstance.GetPersistData()): NonNullable<SavedPlayer['stats']> {
  const { health, sanity, debuffable, moisture, temperature } = data;
  if (!health || !('health' in health) || !sanity) {
    throw new Error('Missing player health or sanity record');
  }
  return {
    health: health.health,
    // hunger.lua omits a full meter. Its maximum depends on the character.
    hunger: data.hunger?.hunger ?? playerStats.hunger.max,
    sanity: sanity.current,
    ...(moisture?.moisture ? { moisture: moisture.moisture } : {}),
    ...(temperature ? { temperature: temperature.current } : {}),
    ...(temperature?.bellytemperaturedelta === undefined
      ? {}
      : { belly: { delta: temperature.bellytemperaturedelta, time: temperature.bellytime! } }),
    ...(health.penalty ? { penalty: health.penalty } : {}),
    ...(sanity.sane ? {} : { sanitySane: false }),
    ...(sanity.mode === 0 ? {} : { sanityMode: sanity.mode }),
    ...(debuffable === undefined ? {} : { debuffable }),
  };
}

export function setPlayerSanityPercent(percent: number): void {
  if (!Number.isFinite(percent) || percent < 0 || percent > 1) {
    throw new Error('理智比例必须是 0 到 1 的数字');
  }
  playerStats.sanity.SetPercent(percent);
}
