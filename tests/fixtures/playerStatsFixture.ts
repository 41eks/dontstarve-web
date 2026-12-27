import { SpriteState } from '@dontstarve-web/display';
import { testEnts } from './entsFixture';
import { PlayerInstance, createPlayerStats, type PlayerStatsSave } from '../../packages/prefab/src/player_common';

/** Logic-only player for stats tests, without loading the application world or art. */
export function playerStatsFixture(saved: PlayerStatsSave) {
  // Tracked in a world of its own: sanity searches TheSim for auras.
  const instance = testEnts().track(new PlayerInstance('wortox', new SpriteState({ name: '' })));
  createPlayerStats(instance, saved);
  return instance;
}
