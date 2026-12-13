import { playerInstance } from './player';
import type { SavedPlayer } from './save/types';

export { WILSON_HEALTH, WILSON_HUNGER, WILSON_SANITY } from '@dontstarve-web/prefab/player_common';
export const playerStats = playerInstance.stats;

/** player_classified isghostmode: set by OnMakePlayerGhost, read by playervision and the save. */
export const playerGhostMode = playerInstance.ghostMode;

/** Persist numerical stats rather than runtime signals and subscriptions. */
export function getPlayerStats(): NonNullable<SavedPlayer['stats']> {
  const sanity = playerStats.sanity.OnSave();
  const debuffable = playerInstance.components.debuffable?.OnSave();
  return {
    health: playerStats.health.currenthealth,
    hunger: playerStats.hunger.current,
    sanity: sanity.current,
    ...(playerStats.health.penalty > 0 ? { penalty: playerStats.health.penalty } : {}),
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
