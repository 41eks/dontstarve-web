import * as THREE from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { FindWalkableOffset } from '../packages/behaviours/src/simutil';
import type { LocoMotorPoint } from '../packages/componets/src/locomotor';
import type { WorldMigrator, WorldMigratorInst } from '../packages/componets/src/worldmigrator';
import { IsPointNearHole } from '../packages/prefab/src/mapEntities';
import { PrefabInstance } from '../packages/prefab/src/prefabInstance';
import type { PlayerMigration } from './save/migration';

export { readMigration, withMigration, type PlayerMigration } from './save/migration';

/**
 * shardnetworking.lua:7 `ShardPortals = {}`: this shard's migration portals. playerspawner.lua's
 * ms_registermigrationportal appends each portal and OnUnregisterMigrationPortal removes it when it is removed.
 */
export const ShardPortals: WorldMigratorInst[] = [];

/** A ShardPortals entry that the arrival can stand beside. */
type Portal = PrefabInstance & { readonly components: { readonly worldmigrator: WorldMigrator } };

function isPortal(portal: unknown): portal is Portal {
  return portal instanceof PrefabInstance && portal.components.worldmigrator !== undefined;
}

/** The entity that migrates: only its `player` tag is read. */
interface MigrationEnt {
  hasTag(tag: string): boolean;
  readonly TheSim: Portal['TheSim'];
  readonly worldServices?: Portal['worldServices'];
}

/** componentutil.lua 1054-1056 NoHoles, asking the portal's world. */
function NoHoles(portal: Pick<Portal, 'TheSim'>): (pt: LocoMotorPoint) => boolean {
  // Lua 1055: return not TheWorld.Map:IsPointNearHole(pt), with the Vector3(x, y, z) FindWalkableOffset builds.
  return pt => !IsPointNearHole(portal.TheSim, new THREE.Vector3(pt.x, pt.y, pt.z));
}

/** componentutil.lua 1057-1068 GetMigrationPortalFromMigrationData. */
export function GetMigrationPortalFromMigrationData(migrationdata: PlayerMigration): Portal | undefined {
  // Lua 1058
  if (migrationdata.worldid !== undefined && migrationdata.portalid !== undefined) {
    // Lua 1059
    for (const v of ShardPortals) {
      // Lua 1060: local worldmigrator = v.components.worldmigrator
      const worldmigrator = isPortal(v) ? v.components.worldmigrator : undefined;
      // Lua 1061
      if (
        worldmigrator !== undefined &&
        worldmigrator.IsDestinationForPortal(migrationdata.worldid, migrationdata.portalid)
      ) {
        // Lua 1062
        return v as Portal;
      }
    }
  }
  // Lua 1067
  return undefined;
}

/**
 * componentutil.lua 1069-1101 GetMigrationPortalLocation: Lua's three returned coordinates as a tuple. The branches
 * without a portal are not ported, so then the result is undefined and the player keeps its saved position.
 */
export function GetMigrationPortalLocation(
  ent: MigrationEnt,
  migrationdata: PlayerMigration,
  portaloverride?: Portal,
): [number, number, number] | undefined {
  // Lua 1070
  const isplayer = ent.hasTag('player');
  // Lua 1071
  const portal = portaloverride ?? GetMigrationPortalFromMigrationData(migrationdata);

  // Lua 1073
  if (portal !== undefined) {
    // Lua 1074
    if (isplayer) {
      // Not ported (Lua 1075): print("Migrating prefab ... will spawn close to portal ID: ...") is a server log line.
    }
    // Lua 1077: local x, y, z = portal.Transform:GetWorldPosition()
    const { x, z } = portal.position;
    // Lua 1078: FindWalkableOffset(Vector3(x, 0, z), math.random() * TWOPI, portal:GetPhysicsRadius(0) + .5, 8, false,
    // true, NoHoles). check_los is false and ignore_walls true, so the ground and NoHoles are what is tested.
    const offset = FindWalkableOffset(
      {
        // TheWorld.Map:IsAboveGroundAtPoint without allow_water: a land tile. A portal in a world without a map stands
        // on ground, as PrefabInstance.IsOnValidGround assumes.
        isAboveGroundAtPoint: (px, _py, pz) =>
          portal.worldServices?.groundMap?.isLandTileAtPoint({ x: px, z: pz }) ?? true,
      },
      new THREE.Vector3(x, 0, z),
      Math.random() * 2 * Math.PI,
      portal.getPhysicsRadius(0) + dstUnitsToWorld(0.5),
      8,
      NoHoles(portal),
    );

    // Lua 1080-1082: V2C: Do this after caching physical values, since it might remove itself and spawn in a new
    // "opened" version, making "portal" invalid.
    portal.components.worldmigrator.ActivatedByOther();

    // Lua 1084
    if (offset !== undefined) {
      // Lua 1085
      return [x + offset.offset.x, 0, z + offset.offset.z];
    }
    // Lua 1087
    return [x, 0, z];
  }
  // Lua 1088
  const { dest_x, dest_y, dest_z } = migrationdata;
  if (dest_x !== undefined && dest_y !== undefined && dest_z !== undefined) {
    // Lua 1090
    const pt = new THREE.Vector3(dest_x, dest_y, dest_z);
    // Lua 1092
    const offset = FindWalkableOffset(
      {
        isAboveGroundAtPoint: (px, _py, pz) =>
          ent.worldServices?.groundMap?.isLandTileAtPoint({ x: px, z: pz }) ?? true,
      },
      pt,
      Math.random() * 2 * Math.PI,
      dstUnitsToWorld(2),
      8,
      NoHoles(ent),
    );
    // Lua 1093
    return [dest_x + (offset?.offset.x ?? 0), dest_y, dest_z + (offset?.offset.z ?? 0)];
  }
  // Not ported (Lua 1095-1100): playerspawner:GetAnySpawnPoint() is not ported; the caller keeps the saved position.
  //   else
  //       return TheWorld.components.playerspawner:GetAnySpawnPoint()
  return undefined;
}
