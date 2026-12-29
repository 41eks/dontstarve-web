import { dstUnitsToWorld } from '../../animation/src/units';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { NetBool } from './netbool';
import { COLLISION } from './physicsState';
import type { WalkablePlatformPlayer } from './walkableplatformplayer';
import { TheSim } from '../../prefab/src/TheSim';

/** walkableplatform.lua OnSave. */
export interface WalkablePlatformSaveData {
  uid: number;
}

/** The platform's inst, with the components SetEntitiesOnPlatform reaches. */
export type WalkablePlatformInst = PrefabInstance & {
  readonly components: {
    readonly walkableplatform?: WalkablePlatform;
    readonly boatphysics?: { SetHalting(halt: boolean): void };
    readonly health?: { IsDead(): boolean; Kill(): void };
  };
};
type Platform = WalkablePlatformInst;

/** One of AllPlayers, as the manager tests it. */
type PlatformPlayer = PrefabInstance & {
  readonly components: { readonly walkableplatformplayer?: WalkablePlatformPlayer };
};

/** TheWorld.Map, as SetEntitiesOnPlatform reads it. */
export interface WalkablePlatformMap {
  /** Map:IsVisualGroundAtPoint(x, 0, z): land and its overhang. */
  IsVisualGroundAtPoint(x: number, y: number, z: number): boolean;
}

/**
 * components/walkableplatformmanager.lua, the world's: platform UIDs, never recycled, and who stands on which platform.
 * Its saved `lastuid` is not imported, so a loaded world starts at -1 and RegisterPlatform's legacy branch moves past
 * every loaded UID.
 */
export class WalkablePlatformManager {
  /** TheWorld.Map. */
  readonly map: WalkablePlatformMap;
  /** The global AllPlayers. */
  private readonly AllPlayers: () => readonly PlatformPlayer[];
  lastuid = -1;
  private readonly walkable_platforms = new Set<Platform>();
  private readonly platforms = new Map<number, Platform>();

  constructor(map: WalkablePlatformMap, AllPlayers: () => readonly PlatformPlayer[]) {
    this.map = map;
    this.AllPlayers = AllPlayers;
  }

  GetNewUID(): number {
    this.lastuid += 1;
    return this.lastuid;
  }

  RegisterPlatform(platform: Platform): void {
    const component = platform.components.walkableplatform;
    if (!component) {
      throw new Error('RegisterPlatform needs a walkableplatform');
    }
    let uid = component.uid;
    if (uid === undefined) {
      uid = this.GetNewUID();
      component.uid = uid;
    } else if (uid > this.lastuid) {
      this.lastuid = uid + 10000;
    }
    // A duplicate keeps the first platform, as the source's warning does.
    if (!this.platforms.has(uid)) {
      this.platforms.set(uid, platform);
    }
  }

  UnregisterPlatform(platform: Platform): void {
    const uid = platform.components.walkableplatform?.uid;
    if (uid !== undefined && this.platforms.get(uid) === platform) {
      this.platforms.delete(uid);
    }
  }

  GetPlatformWithUID(uid: number): Platform | undefined {
    return this.platforms.get(uid);
  }

  AddPlatform(platform: Platform): void {
    // Lua 48
    this.walkable_platforms.add(platform);
  }

  RemovePlatform(platform: Platform): void {
    // Lua 52
    this.walkable_platforms.delete(platform);
  }

  /** update.lua PostPhysicsWallUpdate calls it every frame, after physics, paused or not. */
  PostUpdate(): void {
    // Lua 58
    for (const k of this.walkable_platforms) {
      // Lua 59
      if (k.isValid()) {
        // Lua 60
        k.components.walkableplatform?.SetEntitiesOnPlatform();
      } else {
        // Lua 62 clears self.walkableplatform[k], a misspelling of walkable_platforms.
        this.walkable_platforms.delete(k);
      }
    }
    // Lua 66
    for (const v of this.AllPlayers()) {
      // Lua 67-68
      v.components.walkableplatformplayer?.TestForPlatform();
    }
    // Not ported (Lua 72-74): CommitPlayersOnPlatform, for boatdrifter's drifting, which is not ported.
    // for k in pairs(self.walkable_platforms) do
    //     k.components.walkableplatform:CommitPlayersOnPlatform()
    // end
  }
}

/** walkableplatform.lua IGNORE_WALKABLE_PLATFORM_TAGS. */
const IGNORE_WALKABLE_PLATFORM_TAGS = [
  'ignorewalkableplatforms',
  'activeprojectile',
  'flying',
  'FX',
  'DECOR',
  'INLIMBO',
  'herd',
] as const;

/** DestroyObjectsOnPlatform(excluding): what stands within the platform's radius is destroyed or falls. */
export type DestroyObjectsOnPlatform = (platform: WalkablePlatform) => void;

/** walkableplatform.lua GetEmbarkPosition: embark_distance_from_edge, in DST units. */
const EMBARK_DISTANCE_FROM_EDGE = 0.5;

/**
 * components/walkableplatform.lua: the platform's radius, its UID and the entities on it, which follow it as its
 * platform followers. Every unparented entity within the radius does, buildings included; none has to opt in. Not
 * ported: the player collision prefab it spawns.
 */
export class WalkablePlatform {
  private readonly inst: WalkablePlatformInst;
  private readonly manager: WalkablePlatformManager;
  /** Filled by walkableplatformplayer. */
  private readonly players_on_platform = new Set<PrefabInstance>();
  private objects_on_platform = new Set<PrefabInstance>();
  platform_radius = 4;
  player_collision_prefab?: string;
  uid?: number;
  /** Caps the hop distance onto or off this platform (locomotor.lua reads it); nil for boats. */
  max_hop_distance?: number;
  player_only?: boolean;
  no_mounts?: boolean;
  /** SetIsFull's flag, which only the unported otter den and shadow boat code sets, so no platform is full. */
  private readonly isfull?: boolean;

  private readonly destroyObjects?: DestroyObjectsOnPlatform;

  /** `destroyObjects` is the world's DestroyObjectsOnPlatform, which needs TheSim and DestroyEntity. */
  constructor(inst: WalkablePlatformInst, manager: WalkablePlatformManager, destroyObjects?: DestroyObjectsOnPlatform) {
    this.inst = inst;
    this.manager = manager;
    this.destroyObjects = destroyObjects;
    inst.addTag('walkableplatform');
    inst.onRemove(() => this.OnRemoveEntity());
    this.StartUpdating();
  }

  private StartUpdating(): void {
    // Lua 71
    this.manager.AddPlatform(this.inst);
  }

  private StopUpdating(): void {
    // Lua 75
    this.manager.RemovePlatform(this.inst);
  }

  HasPlatformCamera(): boolean {
    // Lua 21
    return (this.inst as { readonly doplatformcamerazoom?: NetBool }).doplatformcamerazoom !== undefined;
  }

  GetEntitiesOnPlatform(): ReadonlySet<PrefabInstance> {
    // Lua 103
    return this.objects_on_platform;
  }

  GetPlayersOnPlatform(): ReadonlySet<PrefabInstance> {
    // Lua 105
    return this.players_on_platform;
  }

  AddPlayerOnPlatform(player: PrefabInstance): void {
    // Lua 109
    this.players_on_platform.add(player);
  }

  RemovePlayerOnPlatform(player: PrefabInstance): void {
    // Lua 113
    this.players_on_platform.delete(player);
  }

  IsFull(): boolean {
    return this.isfull === true;
  }

  /**
   * GetEmbarkPosition(embarker_x, embarker_z, embarker_min_dist): the point half a unit inside the rim on the line from
   * the centre to the embarker. Positions are world units; `embarker_min_dist` and the radius are DST units, scaled by
   * `unitScale`.
   */
  GetEmbarkPosition(
    embarker_x: number,
    embarker_z: number,
    unitScale: number,
    embarker_min_dist?: number,
  ): { x: number; z: number } {
    const embarkable_radius = (this.platform_radius - EMBARK_DISTANCE_FROM_EDGE - (embarker_min_dist ?? 0)) * unitScale;
    const { x: embarkable_x, z: embarkable_z } = this.inst.getPosition();
    // VecUtil_Normalize
    const dx = embarker_x - embarkable_x;
    const dz = embarker_z - embarkable_z;
    const length = Math.hypot(dx, dz);
    const embark_x = length > 0 ? dx / length : 0;
    const embark_z = length > 0 ? dz / length : 0;
    return { x: embarkable_x + embark_x * embarkable_radius, z: embarkable_z + embark_z * embarkable_radius };
  }

  /**
   * SetEntitiesOnPlatform, each frame: what is within the radius joins the platform's followers and what has left it
   * stops following. A static obstacle across the rim is left out and halts the boat, and a boat over land breaks.
   */
  SetEntitiesOnPlatform(): void {
    // Lua 155
    const new_objects_on_platform = new Set<PrefabInstance>();
    // Lua 156
    const position = this.inst.getPosition();
    // Lua 157
    const r1 = dstUnitsToWorld(this.platform_radius);
    // Lua 158
    const entities = TheSim.FindEntities(
      position.x,
      position.y,
      position.z,
      r1,
      undefined,
      IGNORE_WALKABLE_PLATFORM_TAGS,
    );
    // Lua 159
    let shouldhalt = false;
    // Lua 160
    for (const v of entities) {
      // Lua 161
      if (v !== this.inst && v.entityParent === undefined) {
        // Lua 162
        let safetoadd = true;
        // Lua 163
        if (
          v.physics.json.value !== undefined &&
          v.physics.GetMass() === 0 &&
          (v.physics.GetCollisionMask() & COLLISION.OBSTACLES) !== 0
        ) {
          // Lua 166-168
          const dist = v.getPosition().distanceTo(position);
          // Lua 169
          const r2 = dstUnitsToWorld(v.physics.GetRadius() ?? 1);
          // Lua 170
          if (dist <= r1 + r2 && dist >= Math.abs(r1 - r2)) {
            // Lua 171
            safetoadd = false;
            // Lua 172
            shouldhalt = true;
          }
        }
        // Lua 175
        if (safetoadd) {
          // Lua 176
          new_objects_on_platform.add(v);
          // Lua 177-181
          if (!this.objects_on_platform.delete(v)) {
            this.inst.AddPlatformFollower(v);
          }
        }
      }
    }
    // Lua 185
    const shouldbreak = this.manager.map.IsVisualGroundAtPoint(position.x, position.y, position.z);
    // Lua 186-189
    const { boatphysics, health } = this.inst.components;
    boatphysics?.SetHalting(shouldhalt || shouldbreak);
    // Lua 190
    if (shouldbreak && health && !health.IsDead()) {
      // Lua 191
      health.Kill();
    }
    // Lua 194
    for (const k of this.objects_on_platform) {
      // Lua 195
      this.inst.RemovePlatformFollower(k);
    }
    // Lua 198
    this.objects_on_platform = new_objects_on_platform;
  }

  GetUID(): number {
    if (this.uid === undefined) {
      this.manager.RegisterPlatform(this.inst);
    }
    return this.uid as number;
  }

  /**
   * OnRemoveEntity: the platform sinks. What is on it gets `onsink`, then the platform; what stands within its radius
   * is destroyed and the rest stops following. The player collision is not an entity here.
   */
  OnRemoveEntity(): void {
    // Lua 26
    this.StopUpdating();
    // Not ported (Lua 27): self:DespawnPlayerCollision().
    // Lua 30
    for (const k of this.GetEntitiesOnPlatform()) {
      // Not ported (Lua 31-35): no entity has drownable, so none is given a shore_pt.
      // if k.components.drownable ~= nil then
      //     if shore_pt == nil then
      //         shore_pt = Vector3(FindRandomPointOnShoreFromOcean(self.inst.Transform:GetWorldPosition()))
      //     end
      //     k:PushEvent("onsink", {boat = self.inst, shore_pt = shore_pt})
      // Lua 37
      k.PushEvent('onsink', { boat: this.inst });
    }
    // Lua 40
    this.inst.PushEvent('onsink');
    // Lua 41
    this.destroyObjects?.(this);
    // Lua 43
    for (const k of this.objects_on_platform) {
      // Lua 44
      this.inst.RemovePlatformFollower(k);
    }
    // Lua 47
    if (this.uid !== undefined) {
      this.manager.UnregisterPlatform(this.inst);
    }
  }

  OnSave(): WalkablePlatformSaveData {
    return { uid: this.GetUID() };
  }

  OnLoad(data: Partial<WalkablePlatformSaveData>): void {
    this.uid = data.uid;
    this.manager.RegisterPlatform(this.inst);
  }
}
