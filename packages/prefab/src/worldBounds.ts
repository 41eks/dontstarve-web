import { MathUtils, type Vector3 } from 'three';
import { TheWorld } from './TheWorld';

/** Keeps `position` at least `radius` inside the edge of the map, which the engine's world limits do. World units. */
export function ConstrainToWorld(position: Vector3, radius: number): void {
  const edge = TheWorld.Map.size / 2 - radius;
  position.x = MathUtils.clamp(position.x, -edge, edge);
  position.z = MathUtils.clamp(position.z, -edge, edge);
}
