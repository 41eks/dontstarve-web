import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { FindWalkableOffset } from '../../behaviours/src/simutil';
import type { ItemEntity } from '../../inventory/src/entity';
import { IsPointNearHole } from '../../prefab/src/mapEntities';
import { FindRandomPointOnShoreFromOcean } from '../../prefab/src/ocean_util';
import { Launch } from '../../prefab/src/physics';
import { IsAnyPlayerInRange } from '../../prefab/src/simutil';
import { TheWorld } from '../../prefab/src/TheWorld';
import { isShallowOceanTile } from '../../prefab/src/turfMap';
import { DoDeltaMoistureToEntity } from './componentutil';

/** constants.lua FALLINGREASON. */
export type FallingReason = 'ocean' | 'void';

/** TUNING.DROWNING_SHALLOW_SCALE. */
const DROWNING_SHALLOW_SCALE = 1 / 3;
/** TUNING.DROWNING_DAMAGE.CREATURE. The other entries are the players', who do not have the component yet. */
const DROWNING_DAMAGE_CREATURE = { WETNESS: 100 };

/** What drownable.lua reaches on its inst. */
export interface DrownableInst {
  readonly components: Parameters<typeof DoDeltaMoistureToEntity>[0]['components'] & {
    readonly health?: { IsInvincible(): boolean };
    readonly sleeper?: { WakeUp(): unknown };
    readonly inventory?: {
      GetEquippedItem(eslot: 'hand'): ItemEntity | null;
      DropItem(item: ItemEntity): ItemEntity | undefined;
    };
  };
  readonly physics: { Teleport(): void };
  getPosition(): Vector3;
  setPosition(x: number, y: number, z: number): void;
  hasTag(tag: string): boolean;
  GetCurrentPlatform(): object | undefined;
  DoTaskInTime(time: number, fn: () => void): unknown;
  PushEvent(event: 'onsink' | 'onfallinvoid' | 'on_washed_ashore' | 'on_void_arrive'): void;
}

type Point = { readonly x: number; readonly y: number; readonly z: number };

/** Lua 111-113. */
function NoHoles(pt: Point): boolean {
  return !IsPointNearHole(new Vector3(pt.x, pt.y, pt.z));
}

/** Lua 115-117. */
function NoPlayersOrHoles(pt: Point): boolean {
  const at = new Vector3(pt.x, 0, pt.z);
  return !(IsAnyPlayerInRange(at, dstUnitsToWorld(2)) || IsPointNearHole(at));
}

// Not ported (Lua 166-169): _oncameraarrive, a player's.
//   inst:SnapCamera()
//   inst:ScreenFade(true, 2)

/** Lua 171-177. */
function _onarrive(inst: DrownableInst): void {
  // Not ported (Lua 172-174): no ported state sets statemem.teleportarrivestate.
  //   inst.sg:GoToState(inst.sg.statemem.teleportarrivestate)
  // Lua 176
  inst.PushEvent('on_washed_ashore');
}

/** Lua 291-297. */
function _onarrive_void(inst: DrownableInst): void {
  // Not ported (Lua 292-294), as in _onarrive.
  // Lua 296
  inst.PushEvent('on_void_arrive');
}

/**
 * components/drownable.lua, as creatures have it. Not ported, for the players do not have it yet: the camera and the
 * screen fade, the active item, DropInventory and the damage besides the wetness; and what no ported prefab uses:
 * SetOnTakeDrowningDamageFn, SetCustomTuningsFn, GetWashingAshoreTeleportSpot, shoulddropitemsfn and the teleport
 * points of PushTeleportPt.
 */
export class Drownable {
  readonly inst: DrownableInst;
  /** Unset until the inst is set up, so that a loading one is not sunk. */
  enabled?: boolean;
  /** self.src_x, src_y and src_z: where it fell. */
  src?: Vector3;
  /** self.dest_x, dest_y and dest_z: the shore it is washed to. */
  dest?: Vector3;

  constructor(inst: DrownableInst) {
    this.inst = inst;
    // Lua 8
    this.inst.DoTaskInTime(0, () => {
      if (this.enabled === undefined) {
        this.enabled = true;
      }
    });
  }

  /** Lua 22-27. */
  IsInDrownableMapBounds(x: number, y: number, z: number): boolean {
    return TheWorld.Map.IsInMapBounds(x, y, z);
  }

  /** Lua 29-44. */
  IsSafeFromFalling(): boolean {
    // Lua 30-32
    if (this.inst.GetCurrentPlatform()) {
      return true;
    }
    // Lua 34-37
    const { x, y, z } = this.inst.getPosition();
    if (!this.IsInDrownableMapBounds(x, y, z)) {
      return true;
    }
    // Lua 39-43
    return TheWorld.Map.IsVisualGroundAtPoint(x, y, z);
  }

  /** Lua 46-53. */
  IsOverVoid(): boolean {
    if (this.IsSafeFromFalling()) {
      return false;
    }
    const { x, y, z } = this.inst.getPosition();
    return TheWorld.Map.IsInvalidTileAtPoint(x, y, z);
  }

  /** Lua 55-62. */
  IsOverWater(): boolean {
    if (this.IsSafeFromFalling()) {
      return false;
    }
    const { x, y, z } = this.inst.getPosition();
    return TheWorld.Map.IsOceanTileAtPoint(x, y, z);
  }

  /** Lua 64-73. */
  ShouldX_InternalCheck(): boolean {
    if (!this.enabled) {
      return false;
    }
    if (this.inst.components.health && this.inst.components.health.IsInvincible()) {
      return false;
    }
    return true;
  }

  /** Lua 75-81. */
  ShouldDrown(): boolean {
    if (!this.ShouldX_InternalCheck()) {
      return false;
    }
    return this.IsOverWater();
  }

  /** Lua 83-89. */
  ShouldFallInVoid(): boolean {
    if (!this.ShouldX_InternalCheck()) {
      return false;
    }
    return this.IsOverVoid();
  }

  /** Lua 91-97. */
  GetFallingReason(): FallingReason | undefined {
    if (this.ShouldDrown()) {
      return 'ocean';
    } else if (this.ShouldFallInVoid()) {
      return 'void';
    }
    return undefined;
  }

  /** Lua 99-109. */
  CheckDrownable(): boolean {
    const fallingreason = this.GetFallingReason();
    if (fallingreason === 'ocean') {
      this.inst.PushEvent('onsink');
      return true;
    } else if (fallingreason === 'void') {
      this.inst.PushEvent('onfallinvoid');
      return true;
    }
    return false;
  }

  /** Lua 119-140. */
  Teleport(): void {
    // Lua 120
    const target = this.dest!.clone();
    // Lua 121-124
    const radius = dstUnitsToWorld(2 + Math.random() * 3);
    const pt = this.dest!;
    const angle = Math.random() * 2 * Math.PI;
    // Lua 125-129
    const found =
      FindWalkableOffset(pt, angle, radius, 8, NoPlayersOrHoles) ||
      FindWalkableOffset(pt, angle, radius * 1.5, 6, NoPlayersOrHoles) ||
      FindWalkableOffset(pt, angle, radius, 8, NoHoles) ||
      FindWalkableOffset(pt, angle, radius * 1.5, 6, NoHoles);
    // Lua 130-133
    if (found !== undefined) {
      target.x += found.offset.x;
      target.z += found.offset.z;
    }
    // Lua 135-139
    this.inst.setPosition(target.x, target.y, target.z);
    this.inst.physics.Teleport();
  }

  /** Lua 179-187. */
  WashAshore(): void {
    // Lua 180
    this.Teleport();
    // Not ported (Lua 182-185): the player's screen fade and camera.
    //   if self.inst:HasTag("player") then
    //       self.inst:ScreenFade(false)
    //       self.inst:DoTaskInTime(3, _oncameraarrive)
    //   end
    // Lua 186
    this.inst.DoTaskInTime(4, () => _onarrive(this.inst));
  }

  /** Lua 189-195. */
  ShouldDropItems(): boolean {
    // Lua 190-192
    if (this.inst.hasTag('stronggrip')) {
      return false;
    }
    // Not ported (Lua 194): self.shoulddropitemsfn, which no ported prefab sets.
    return true;
  }

  /** Lua 259-289. */
  OnFallInOcean(shore?: Vector3): void {
    // Lua 260
    this.src = this.inst.getPosition().clone();
    // Lua 262-269. Not ported (Lua 263): self:GetTeleportPtOverride().
    this.dest = shore ?? FindRandomPointOnShoreFromOcean(this.src.x, this.src.y, this.src.z);
    // Lua 271-273
    if (this.inst.components.sleeper !== undefined) {
      this.inst.components.sleeper.WakeUp();
    }
    // Lua 275-276
    const inv = this.inst.components.inventory;
    if (inv !== undefined) {
      // Not ported (Lua 277-280): the active item, a player's.
      //   Launch(inv:DropActiveItem(), self.inst, 3)
      // Lua 282-287
      if (this.ShouldDropItems()) {
        const handitem = inv.GetEquippedItem('hand');
        if (handitem !== null && !handitem.hasTag('irreplaceable') && !handitem.components.inventoryitem.keepondrown) {
          Launch(inv.DropItem(handitem), this.inst, 3);
        }
      }
    }
  }

  /** Lua 299-307. */
  VoidArrive(): void {
    // Lua 300
    this.Teleport();
    // Not ported (Lua 302-305): the player's screen fade and camera.
    // Lua 306
    this.inst.DoTaskInTime(4, () => _onarrive_void(this.inst));
  }

  /** Lua 309-326. */
  OnFallInVoid(teleport?: Vector3): void {
    // Lua 310
    this.src = this.inst.getPosition().clone();
    // Lua 312-319. Not ported (Lua 313): self:GetTeleportPtOverride().
    this.dest = teleport ?? FindRandomPointOnShoreFromOcean(this.src.x, this.src.y, this.src.z);
    // Lua 321-323
    if (this.inst.components.sleeper !== undefined) {
      this.inst.components.sleeper.WakeUp();
    }
  }

  /** Lua 339-393. */
  TakeDrowningDamage(): void {
    // Lua 340
    const tunings = DROWNING_DAMAGE_CREATURE;
    // Lua 342-346
    let penalty_scale = 1;
    if (this.src) {
      const tile = TheWorld.Map.GetTileAtPoint(this.src.x, this.src.y, this.src.z);
      penalty_scale = isShallowOceanTile(tile) ? DROWNING_SHALLOW_SCALE : 1;
    }
    // Lua 348-350
    DoDeltaMoistureToEntity(this.inst, penalty_scale * tunings.WETNESS, undefined, true, true);
    // Not ported (Lua 352-392): the flotation items and the hunger, health and sanity they spare, which a creature's
    // tunings do not have; and self.ontakedrowningdamage, which no ported prefab sets.
  }
}
