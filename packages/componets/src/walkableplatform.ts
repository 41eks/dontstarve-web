/** walkableplatform.lua OnSave. */
export interface WalkablePlatformSaveData {
  uid: number;
}

interface Platform {
  readonly components: { readonly walkableplatform?: WalkablePlatform };
}

/**
 * components/walkableplatformmanager.lua, the world's: platform UIDs, never recycled. Its saved `lastuid` is not
 * imported, so a loaded world starts at -1 and RegisterPlatform's legacy branch moves past every loaded UID.
 * PostUpdate (who stands on which platform) is not ported.
 */
export class WalkablePlatformManager {
  lastuid = -1;
  private readonly platforms = new Map<number, Platform>();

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
}

export interface WalkablePlatformInst extends Platform {
  addTag(tag: string): void;
  onRemove(fn: () => void): void;
  /** Transform:GetWorldPosition, in world units. */
  getPosition(): { readonly x: number; readonly z: number };
}

/** walkableplatform.lua GetEmbarkPosition: embark_distance_from_edge, in DST units. */
const EMBARK_DISTANCE_FROM_EDGE = 0.5;

/**
 * components/walkableplatform.lua: the platform's radius and UID. Not ported: the player and item collision prefabs
 * it spawns, and tracking, moving and sinking what stands on it, so GetEntitiesOnPlatform and GetPlayersOnPlatform
 * are empty.
 */
export class WalkablePlatform {
  private readonly inst: WalkablePlatformInst;
  private readonly manager: WalkablePlatformManager;
  platform_radius = 4;
  player_collision_prefab?: string;
  uid?: number;
  /** Caps the hop distance onto or off this platform (locomotor.lua reads it); nil for boats. */
  max_hop_distance?: number;
  player_only?: boolean;
  no_mounts?: boolean;
  /** SetEntitiesOnPlatform's isfull; nothing stands on a platform in this port, so it is never full. */
  private readonly isfull?: boolean;

  constructor(inst: WalkablePlatformInst, manager: WalkablePlatformManager) {
    this.inst = inst;
    this.manager = manager;
    inst.addTag('walkableplatform');
    inst.onRemove(() => this.OnRemoveEntity());
  }

  GetEntitiesOnPlatform(): ReadonlySet<never> {
    return new Set();
  }

  GetPlayersOnPlatform(): ReadonlySet<never> {
    return new Set();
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

  GetUID(): number {
    if (this.uid === undefined) {
      this.manager.RegisterPlatform(this.inst);
    }
    return this.uid as number;
  }

  OnRemoveEntity(): void {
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
