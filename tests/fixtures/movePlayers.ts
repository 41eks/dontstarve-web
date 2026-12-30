import type { Vector3 } from 'three';
import { worldEnts } from './entsFixture';
import { testPlayer, type TestPlayer } from './testPlayer';

const placed = new WeakMap<object, TestPlayer[]>();

/**
 * Has one player of the current world stand at each point, and publishes the points as the world's player positions, as
 * the application does for the players it tracks. Returns the players, in the order of the points.
 */
export function movePlayers(
  playerpositions: { set(points: Vector3[]): unknown },
  ...points: Vector3[]
): readonly TestPlayer[] {
  const ents = worldEnts();
  const players = placed.get(ents) ?? [];
  placed.set(ents, players);
  players.splice(points.length).forEach(player => player.remove());
  points.forEach(({ x, y, z }, i) => {
    players[i] ??= testPlayer();
    players[i].setPosition(x, y, z);
  });
  playerpositions.set(points);
  return players;
}
