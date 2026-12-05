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
}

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
