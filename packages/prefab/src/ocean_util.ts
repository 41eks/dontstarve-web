import { Vector3 } from 'three';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { COLLISION } from '../../componets/src/physicsState';
import { CanFlyingCrossBarriers } from './standardcomponents';
import { TheWorld } from './TheWorld';
import { TILE_SIZE, WORLD_SCALE } from './tile';
import { isLandTile, isShallowOceanTile, isTemporaryTile, WORLD_TILES } from './turfMap';
import { shuffleArray } from './util';
import type { PrefabWorldContext } from './worldContext';

/** The entity ShouldEntitySink and SinkEntity read. */
export interface SinkingEntity {
  readonly position: ReadonlyVector3;
  readonly isRemoved: boolean;
  readonly inlimbo: boolean;
  readonly components: {
    readonly inventoryitem?: { IsHeld(): boolean };
    readonly inventory?: { DropEverything(): void };
    readonly container?: { DropEverything(position: { x: number; y: number; z: number }): void };
  };
  HasOneOfTags(tags: readonly string[]): boolean;
  remove(): unknown;
}

/**
 * ocean_util.lua ShouldEntitySink: an entity in the scene and not held is off the map's passable ground — the ocean
 * counts as passable unless it sinks in water.
 */
export function ShouldEntitySink(entity: SinkingEntity, entity_sinks_in_water: boolean): boolean {
  if (entity.inlimbo || entity.components.inventoryitem?.IsHeld()) {
    return false;
  }
  const { x, y, z } = entity.position;
  return !TheWorld.Map.IsPassableAtPoint(x, y, z, !entity_sinks_in_water);
}

/**
 * ocean_util.lua SinkEntity: whatever the entity carries is dropped where it sank, then the entity is removed. The
 * splash_sink / fallingswish FX are not ported. An irreplaceable or shoreonsink entity is meant to wash up on
 * the shore FindRandomPointOnShoreFromOcean finds, which is not done here either; it stays where it is instead of being
 * lost.
 */
export function SinkEntity(entity: SinkingEntity): void {
  if (entity.isRemoved) {
    return;
  }
  const { x, y, z } = entity.position;
  const position = { x, y, z };
  entity.components.inventory?.DropEverything();
  entity.components.container?.DropEverything(position);
  if (entity.HasOneOfTags(['irreplaceable', 'shoreonsink'])) {
    return;
  }
  entity.remove();
}

/** The creature LandFlyingCreature and RaiseFlyingCreature change: its tags, events and physics mask. */
export interface FlyingCreature {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent(event: 'on_landed' | 'on_no_longer_landed'): void;
  readonly physics?: { ClearCollidesWith(group: number): void; CollidesWith(group: number): void };
  readonly worldServices?: Partial<PrefabWorldContext>;
}

/**
 * ocean_util.lua LandFlyingCreature (Lua 156-165): the creature is no longer flying, stops colliding with flyers and,
 * where flyers cross barriers, collides with the world limits again.
 */
export function LandFlyingCreature(creature: FlyingCreature): void {
  creature.removeTag('flying');
  creature.PushEvent('on_landed');
  if (creature.physics !== undefined) {
    if (CanFlyingCrossBarriers()) {
      creature.physics.CollidesWith(COLLISION.LIMITS);
    }
    creature.physics.ClearCollidesWith(COLLISION.FLYERS);
  }
}

/** ocean_util.lua RaiseFlyingCreature (Lua 167-176): the reverse of LandFlyingCreature. */
export function RaiseFlyingCreature(creature: FlyingCreature): void {
  creature.addTag('flying');
  creature.PushEvent('on_no_longer_landed');
  if (creature.physics !== undefined) {
    if (CanFlyingCrossBarriers()) {
      creature.physics.ClearCollidesWith(COLLISION.LIMITS);
    }
    creature.physics.CollidesWith(COLLISION.FLYERS);
  }
}

/** constants.lua NODE_TYPE, as FindRandomPointOnShoreFromOcean reads it. */
const NODE_TYPE = { Blank: 1, Blocker: 4, SeparatedRoom: 7 };

/** ocean_util.lua 78-105: the centre of the first lasting land tile on the way from p0 to p1. */
export function FindLandBetweenPoints(p0x: number, p0z: number, p1x: number, p1z: number): Vector3 | undefined {
  const map = TheWorld.Map;
  // Lua 81-85
  const dx = Math.abs(p1x - p0x);
  const dz = Math.abs(p1z - p0z);
  const ix = p0x < p1x ? TILE_SIZE : -TILE_SIZE;
  const iz = p0z < p1z ? TILE_SIZE : -TILE_SIZE;
  // Lua 87-102. The Lua takes one step per DST unit of the way, although each is a tile long: it may go past p1.
  let e = 0;
  for (let i = 0; i <= (dx + dz) / WORLD_SCALE - 1; i++) {
    const tile_at_point = map.GetTileAtPoint(p0x, 0, p0z);
    if (!(isTemporaryTile(tile_at_point) && tile_at_point !== WORLD_TILES.FARMING_SOIL) && isLandTile(tile_at_point)) {
      return new Vector3(...map.GetTileCenterPoint(p0x, 0, p0z));
    }
    const e1 = e + dz;
    const e2 = e - dx;
    if (Math.abs(e1) < Math.abs(e2)) {
      p0x += ix;
      e = e1;
    } else {
      p0z += iz;
      e = e2;
    }
  }
  // Lua 104
  return undefined;
}

/**
 * ocean_util.lua 107-157. Not ported: IsPointInWalledOffVRS, as no virtual room is walled off here. The nodes' polygons
 * are not imported: a point is in a node's when its tile has the node's id.
 */
export function FindRandomPointOnShoreFromOcean(
  x: number,
  y: number,
  z: number,
  excludeclosest?: boolean,
): Vector3 | undefined {
  // Lua 108-117
  const { topology } = TheWorld;
  const nodes = topology.nodes
    .map((n, index) => ({ n, id: index + 1, distsq: (x - n.x) ** 2 + (z - n.z) ** 2 }))
    .filter(({ n }) => n.type !== NODE_TYPE.Blank && n.type !== NODE_TYPE.Blocker && n.type !== NODE_TYPE.SeparatedRoom)
    .sort((a, b) => a.distsq - b.distsq);
  // Lua 119-125
  const num_rooms_to_pick = 4;
  const i_offset = excludeclosest ? 1 : 0;
  const closest = nodes.slice(i_offset, num_rooms_to_pick + i_offset);
  // Lua 127-130
  if (excludeclosest || !isShallowOceanTile(TheWorld.Map.GetTileAtPoint(x, y, z))) {
    shuffleArray(closest);
  }
  // Lua 132-148
  for (const c of [...closest, ...nodes.slice(num_rooms_to_pick)]) {
    const dest = FindLandBetweenPoints(x, z, c.n.x, c.n.z);
    if (dest !== undefined && topology.GetNodeIdAtPoint(dest) === c.id) {
      return dest;
    }
  }
  // Lua 150-152
  if (TheWorld.components.playerspawner !== undefined) {
    return new Vector3(...TheWorld.components.playerspawner.GetAnySpawnPoint());
  }
  // Lua 154
  return undefined;
}
