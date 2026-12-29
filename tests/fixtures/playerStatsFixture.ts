import { SpriteState } from '@dontstarve-web/display';
import { trackInWorld } from './entsFixture';
import { PlayerInstance, createPlayerStats, type PlayerStatsSave } from '../../packages/prefab/src/player_common';

/** Logic-only player for stats tests, without loading the application world or art. */
export function playerStatsFixture(saved: PlayerStatsSave) {
  // In the world's Ents, as the scene tracks its player.
  const instance = trackInWorld(new PlayerInstance('wortox', new SpriteState({ name: '' })));
  createPlayerStats(instance, saved);
  return instance;
}
