import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { Vector3 } from 'three';
import { WORLD_SCALE } from '../../prefab/src/tile';

/** The inst a Deployable belongs to. */
export interface DeployInst {
  readonly prefab: string;
  readonly isRemoved: boolean;
  hasTag(tag: string): boolean;
}

/** TheWorld.Map and TheWorld, as deployable.lua and the prefabs' ondeploy reach them. */
export interface DeployMap {
  /** map.lua GetTileAtPoint: the WORLD_TILES id under the point. */
  GetTileAtPoint?(point: Vector3): number;
  /** map.lua CanPlaceTurfAtPoint. */
  canPlaceTurf(point: Vector3): boolean;
  setTile(col: number, row: number, tileId: number): void;
  /**
   * map.lua CanDeployAtPoint without a mouseover: passable ground and IsDeployPointClear. The platform radius bias is not
   * ported (no boats).
   */
  canDeployAtPoint?(point: Vector3, inst: DeployInst, spacing: number): boolean;
  /** map.lua CanDeployPlantAtPoint. */
  canDeployPlant(point: Vector3, inst: DeployInst, spacing: number): boolean;
  /** Map:CanDeployBoatAtPointInWater(pt, inst, nil, data), without a mouseover; `data` is in DST units. */
  canDeployBoatAtPointInWater?(point: Vector3, inst: DeployInst, data: BoatDeployData): boolean;
  /** Map:CanDeployAtPointInWater(pt, inst, nil, data), without a mouseover; `data` is in DST units. */
  canDeployAtPointInWater?(point: Vector3, inst: DeployInst, data: WaterDeployData): boolean;
  /** Map:CanDeployWallAtPoint and placer.snap_to_meters. */
  canDeployWall?(point: Vector3, inst: DeployInst): boolean;
  snapWallPoint?(point: Vector3): Vector3;
  /** TheCamera:GetHeading, for the deploy placer's camera-aligned rotation. */
  GetCameraHeading?(): number;
  /** dock_kit.lua's CLIENT_CanDeployDockKit, reaching Map:CanDeployDockAtPoint. */
  canDeployDock(point: Vector3): boolean;
  /** farm_plow.lua can_plow_tile; `inst` is the item being deployed. */
  canDeployPlow(point: Vector3, inst: DeployInst): boolean;
  /** farm_plow.lua item_ondeploy; the item is `inst`. */
  deployPlow(point: Vector3, inst: DeployInst): boolean;
  /** Map:IsPassableAtPoint and IsOceanTileAtPoint, for actions.lua ExtraDeployDist. */
  isPassableAtPoint(point: ReadonlyVector3): boolean;
  isOceanTileAtPoint(point: Vector3): boolean;
  /** TheWorld:PushEvent("itemplanted", { doer, pos }). */
  itemPlanted(doer: unknown, pos: Vector3): void;
}

/** CanDeployBoatAtPointInWater's data table. */
export interface BoatDeployData {
  readonly boat_radius: number;
  readonly boat_extra_spacing: number;
  readonly min_distance_from_land: number;
}

/** CanDeployAtPointInWater's data table. */
export interface WaterDeployData {
  readonly land: number;
  readonly boat: number;
  readonly radius: number;
}

/** What the prefabs' ondeploy reach on the inst they spawn. */
export interface DeploySpawned {
  readonly components: { pickable?: { OnTransplant(): void } };
  PushEvent(name: string, data?: unknown): void;
  readonly SoundEmitter?: { PlaySound(path: string): void };
}

/** MakePlacer(name, bank, build, anim): the art of `${prefab}_placer`, by name; the placer's display loads it. */
export interface DeployPlacerArt {
  readonly bank: string;
  readonly build: string;
  readonly animation: string;
  readonly animationArchive?: string;
  /** Symbols the source keeps from the base build under every skin (OverrideSymbol in the skin's init_fn). */
  readonly baseSymbols?: readonly string[];
  /**
   * MakePlacer's onground (SetOrientation(OnGround)) with the layer its postinit_fn sets: the placer lies on the ground
   * at this mesh order, drawn after its foot's neighbours when `depthOffset` (a positive SetFinalOffset).
   */
  readonly ground?: { readonly meshOrder: number; readonly depthOffset: boolean };
}

export interface Deployer {
  readonly position: ReadonlyVector3;
  hasTag?(tag: string): boolean;
  /** deployer.SoundEmitter, which plantables.lua ondeploy plays the planting sound on when the deployer has one. */
  readonly SoundEmitter?: { PlaySound(path: string): void };
  PushEvent(name: string, data: unknown): void;
}

/** deployable.lua's DEFAULT, TURF, PLANT, WALL, WATER and CUSTOM branches. */
export class Deployable {
  readonly mode: 'DEFAULT' | 'TURF' | 'PLANT' | 'CUSTOM' | 'WALL' | 'WATER';
  readonly usegridplacer: boolean;
  readonly spacing: number;
  readonly placer?: DeployPlacerArt;
  /** Lua 36: only a deployer with this tag can deploy the inst. */
  restrictedtag?: string;
  private readonly inst: DeployInst;
  /** inst._custom_candeploy_fn. */
  private readonly candeploy?: (point: Vector3, map: DeployMap) => boolean;
  private readonly rotate?: (point: Vector3, map: DeployMap) => number;
  private readonly ondeploy: (point: Vector3, deployer: Deployer, map: DeployMap, rotation: number) => void | boolean;

  constructor(
    inst: DeployInst,
    ondeploy: (point: Vector3, deployer: Deployer, map: DeployMap, rotation: number) => void | boolean,
    options?:
      | {
          mode: 'PLANT' | 'DEFAULT' | 'WATER';
          spacing: number;
          /** Absent when the deploy placer draws the item from a placer spec of its own. */
          placer?: DeployPlacerArt;
        }
      | { mode: 'WALL'; rotate?(point: Vector3, map: DeployMap): number }
      | {
          mode: 'CUSTOM';
          spacing: number;
          usegridplacer: boolean;
          candeploy(point: Vector3, map: DeployMap): boolean;
          /** The `${prefab}_placer` of an item that does not use the grid placer. */
          placer?: DeployPlacerArt;
        },
  ) {
    this.inst = inst;
    this.ondeploy = ondeploy;
    this.mode = options?.mode ?? 'TURF';
    this.spacing = options && 'spacing' in options ? options.spacing : 2;
    this.usegridplacer = options?.mode === 'CUSTOM' ? options.usegridplacer : this.mode === 'TURF';
    if (options?.mode === 'CUSTOM') {
      this.candeploy = options.candeploy;
    }
    if (options?.mode === 'WALL') {
      this.rotate = options.rotate;
    } else {
      this.placer = options?.placer;
    }
  }

  GetPlacement(point: Vector3, map?: DeployMap): { point: Vector3; rotation?: number } {
    if (!map || this.mode !== 'WALL') {
      return { point };
    }
    const snapped = map.snapWallPoint?.(point) ?? point;
    return { point: snapped, rotation: this.rotate?.(snapped, map) };
  }

  /** Lua 89-103. Not ported (Lua 92-100): what a rider or a floating deployer may deploy. */
  IsDeployable(deployer: Pick<Deployer, 'hasTag'> | undefined): boolean {
    return !this.restrictedtag || deployer?.hasTag?.(this.restrictedtag) === true;
  }

  CanDeploy(point: Vector3, map: DeployMap | undefined, deployer?: Pick<Deployer, 'hasTag'>): boolean {
    if (!map || this.inst.isRemoved || !this.IsDeployable(deployer)) {
      return false;
    }
    if (this.mode === 'WALL') {
      return map.canDeployWall?.(point, this.inst) ?? false;
    }
    if (this.candeploy) {
      return this.candeploy(point, map);
    }
    if (this.mode === 'WATER') {
      // Lua 118-119: { land = 0.2, boat = 0.2, radius = self:DeploySpacingRadius() }
      const data = { land: 0.2, boat: 0.2, radius: this.spacing / WORLD_SCALE };
      return map.canDeployAtPointInWater?.(point, this.inst, data) ?? false;
    }
    if (this.mode === 'DEFAULT') {
      return map.canDeployAtPoint?.(point, this.inst, this.spacing) ?? false;
    }
    return this.mode === 'PLANT' ? map.canDeployPlant(point, this.inst, this.spacing) : map.canPlaceTurf(point);
  }

  Deploy(point: Vector3, deployer: Deployer, map: DeployMap, rotation = 0): boolean {
    if (!this.CanDeploy(point, map, deployer)) {
      return false;
    }
    const isplant = this.inst.hasTag('deployedplant');
    if (this.ondeploy(point, deployer, map, rotation) === false) {
      return false;
    }
    deployer.PushEvent('deployitem', { prefab: this.inst.prefab });
    if (isplant) {
      map.itemPlanted(deployer, point);
    }
    return true;
  }

  dispose(): void {}
}
