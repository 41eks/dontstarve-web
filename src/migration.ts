import * as THREE from 'three';
import { FindValidPositionByFan } from '../packages/brains/src/simutil';
import type { WorldMigrator } from '../packages/componets/src/worldmigrator';
import { PrefabInstance } from '../packages/prefab/src/prefabInstance';
import { WORLD_SCALE } from '../packages/prefab/src/tile';

/** player.migration: the shard the player left and the portal it went through. */
export interface PlayerMigration {
  readonly worldid: string;
  readonly portalid: number;
}

const WORLD_PARAM = 'migrationWorld';
const PORTAL_PARAM = 'migrationPortal';

/** The reloaded page's query carries player.migration to the destination shard. */
export function withMigration(search: string, migration: PlayerMigration | undefined): string {
  const params = new URLSearchParams(search);
  params.delete(WORLD_PARAM);
  params.delete(PORTAL_PARAM);
  if (migration) {
    params.set(WORLD_PARAM, migration.worldid);
    params.set(PORTAL_PARAM, String(migration.portalid));
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function readMigration(search: string): PlayerMigration | undefined {
  const params = new URLSearchParams(search);
  const worldid = params.get(WORLD_PARAM),
    portal = params.get(PORTAL_PARAM);
  if (worldid === null || portal === null || !/^[0-9]+$/.test(portal)) {
    return undefined;
  }
  return { worldid, portalid: Number(portal) };
}

/** A registered ShardPortals entry that the arrival can stand beside. */
type Portal = PrefabInstance & { readonly components: { readonly worldmigrator: WorldMigrator } };

function isPortal(portal: unknown): portal is Portal {
  return portal instanceof PrefabInstance && portal.components.worldmigrator !== undefined;
}

/** componentutil.lua GetMigrationPortalFromMigrationData. */
export function GetMigrationPortalFromMigrationData(
  portals: Iterable<unknown>,
  migrationdata: PlayerMigration,
): Portal | undefined {
  for (const v of portals) {
    if (
      isPortal(v) &&
      v.components.worldmigrator.IsDestinationForPortal(migrationdata.worldid, migrationdata.portalid)
    ) {
      return v;
    }
  }
  return undefined;
}

/**
 * componentutil.lua GetMigrationPortalLocation for a player whose portal was found: a walkable point just outside the
 * portal's physics, after the portal hears ActivatedByOther. The NoHoles check is not ported (no map holes are).
 */
export function GetMigrationPortalLocation(
  portal: Portal,
  isPassableAtPoint: (x: number, y: number, z: number) => boolean,
  random: () => number = Math.random,
): THREE.Vector3 {
  const { x, z } = portal.position;
  // FindWalkableOffset(pt, random angle, radius, 8, false, true, NoHoles): ignore_walls, so only passability is tested.
  const offset = FindValidPositionByFan(random() * Math.PI * 2, portal.getPhysicsRadius(0) + 0.5 * WORLD_SCALE, 8, o =>
    isPassableAtPoint(x + o.x, 0, z + o.z),
  );
  // V2C: Do this after caching physical values, since it might remove itself and spawn in a new "opened" version.
  portal.components.worldmigrator.ActivatedByOther();
  return offset ? new THREE.Vector3(x + offset.offset.x, 0, z + offset.offset.z) : new THREE.Vector3(x, 0, z);
}
