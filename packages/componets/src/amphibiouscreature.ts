import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { UpdatingComponent } from '../../prefab/src/update';
import { IsEntityDead } from './componentutil';

/** TheWorld.Map as amphibiouscreature.lua reads it. */
export interface AmphibiousCreatureMap {
  /** Map:IsPassableAtPoint(x, y, z): land and the land's overhang. */
  IsPassableAtPoint(point: Vector3): boolean;
  /** Map:IsVisualGroundAtPoint(x, 0, z). */
  IsVisualGroundAtPoint(point: Vector3): boolean;
}

/** What amphibiouscreature.lua reaches on its inst. */
export interface AmphibiousCreatureInst {
  readonly sg?: { hasStateTag(tag: string): boolean };
  readonly components: {
    readonly health?: { IsDead(): boolean };
    readonly amphibiouscreature?: AmphibiousCreature;
  };
  readonly AnimState: { SetBank(bank: string): void };
  getPosition(): Vector3;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEventImmediate(event: 'ms_enterwater' | 'ms_exitwater'): unknown;
  IsAsleep(): boolean;
  StartUpdatingComponent(cmp: UpdatingComponent): void;
  StopUpdatingComponent(cmp: UpdatingComponent): void;
  ListenForEvent(event: 'death', fn: (inst: AmphibiousCreatureInst) => void): unknown;
  RemoveEventCallback(event: 'death', fn: (inst: AmphibiousCreatureInst) => void): void;
}

type WaterFn = (inst: AmphibiousCreatureInst) => void;

/** Lua 1-3. */
function OnDeath(inst: AmphibiousCreatureInst): void {
  // Lua 2: inst:StopUpdatingComponent(inst.components.amphibiouscreature)
  inst.StopUpdatingComponent(inst.components.amphibiouscreature!);
}

/**
 * Lua 5-23: components/amphibiouscreature.lua `AmphibiousCreature`. `map` is TheWorld.Map. Lengths are world units.
 */
export class AmphibiousCreature implements UpdatingComponent {
  readonly inst: AmphibiousCreatureInst;
  private readonly map: AmphibiousCreatureMap;
  // Not ported (Lua 7-9, 11): tile, tileinfo, ontilechangefn and onwaterchangefn, which nothing in the file reads.
  in_water: boolean;
  land_bank?: string;
  ocean_bank?: string;
  transitiondistance: number;
  enterwaterfn?: WaterFn;
  exitwaterfn?: WaterFn;

  constructor(inst: AmphibiousCreatureInst, map: AmphibiousCreatureMap) {
    // Lua 6: self.inst = inst
    this.inst = inst;
    this.map = map;
    // Lua 10: self.in_water = false
    this.in_water = false;
    // Lua 13: self.land_bank = nil
    this.land_bank = undefined;
    // Lua 14: self.ocean_bank = nil
    this.ocean_bank = undefined;
    // Lua 16: self.transitiondistance = 2.5
    this.transitiondistance = dstUnitsToWorld(2.5);
    if (
      // Lua 18: not self.inst:IsAsleep() and not IsEntityDead(self.inst)
      !this.inst.IsAsleep() &&
      !IsEntityDead(this.inst)
    ) {
      // Lua 19: self.inst:StartUpdatingComponent(self)
      this.inst.StartUpdatingComponent(this);
    }
    // Lua 22: self.inst:ListenForEvent("death", OnDeath)
    this.inst.ListenForEvent('death', OnDeath);
  }

  /** Lua 25-27. */
  OnRemoveFromEntity(): void {
    // Lua 26: self.inst:RemoveEventCallback("death", OnDeath)
    this.inst.RemoveEventCallback('death', OnDeath);
  }

  /** Lua 29-31. */
  OnEntitySleep(): void {
    // Lua 30: self.inst:StopUpdatingComponent(self)
    this.inst.StopUpdatingComponent(this);
  }

  /** Lua 33-37. */
  OnEntityWake(): void {
    if (
      // Lua 34: not IsEntityDead(self.inst)
      !IsEntityDead(this.inst)
    ) {
      // Lua 35: self.inst:StartUpdatingComponent(self)
      this.inst.StartUpdatingComponent(this);
    }
  }

  /** Lua 39-42. */
  SetBanks(land: string, ocean: string): void {
    // Lua 40: self.land_bank = land
    this.land_bank = land;
    // Lua 41: self.ocean_bank = ocean
    this.ocean_bank = ocean;
  }

  /** Lua 44-46, in world units. */
  SetTransitionDistance(transitiondistance: number): void {
    // Lua 45: self.transitiondistance = transitiondistance
    this.transitiondistance = transitiondistance;
  }

  /** Lua 48-50. */
  GetTransitionDistance(): number {
    // Lua 49: return self.transitiondistance
    return this.transitiondistance;
  }

  /** Lua 55-67. */
  CheckSwimming(): void {
    // Not ported (Lua 56-58): no_ocean, of a world without has_ocean.
    // Lua 59: local is_on_land = TheWorld.Map:IsPassableAtPoint(self.inst.Transform:GetWorldPosition())
    const is_on_land = this.map.IsPassableAtPoint(this.inst.getPosition());
    if (
      // Lua 60: self.in_water == is_on_land
      this.in_water === is_on_land
    ) {
      if (
        // Lua 61: is_on_land
        is_on_land
      ) {
        // Lua 62: self:OnExitOcean()
        this.OnExitOcean();
      } else {
        // Lua 64: self:OnEnterOcean()
        this.OnEnterOcean();
      }
    }
  }

  /** Lua 69-73. */
  OnUpdate(dt: number): void {
    void dt;
    if (
      // Lua 70: not (self.inst.sg and self.inst.sg:HasStateTag("jumping"))
      !this.inst.sg?.hasStateTag('jumping')
    ) {
      // Lua 71: self:CheckSwimming()
      this.CheckSwimming();
    }
  }

  /** Lua 67-73: x and z are world units. */
  ShouldTransition(x: number, z: number): boolean {
    const point = new Vector3(x, 0, z);
    if (
      // Lua 68: self.in_water
      this.in_water
    ) {
      // Lua 69: return TheWorld.Map:IsVisualGroundAtPoint(x, 0, z)
      return this.map.IsVisualGroundAtPoint(point);
    }
    // Lua 72: return not TheWorld.Map:IsVisualGroundAtPoint(x, 0, z)
    return !this.map.IsVisualGroundAtPoint(point);
  }

  /** Lua 75-86. */
  OnEnterOcean(): void {
    if (
      // Lua 76: not self.in_water
      !this.in_water
    ) {
      if (
        // Lua 77: self.ocean_bank
        this.ocean_bank !== undefined
      ) {
        // Lua 78: self.inst.AnimState:SetBank(self.ocean_bank)
        this.inst.AnimState.SetBank(this.ocean_bank);
      }
      // Lua 80: self.in_water = true
      this.in_water = true;
      // Lua 81: self.inst:AddTag("swimming")
      this.inst.addTag('swimming');
      if (
        // Lua 82: self.enterwaterfn
        this.enterwaterfn !== undefined
      ) {
        // Lua 83: self.enterwaterfn(self.inst)
        this.enterwaterfn(this.inst);
      }
      // self.inst:PushEventImmediate("ms_enterwater")
      this.inst.PushEventImmediate('ms_enterwater');
    }
  }

  /** Lua 88-99. */
  OnExitOcean(): void {
    if (
      // Lua 89: self.in_water
      this.in_water
    ) {
      if (
        // Lua 90: self.land_bank
        this.land_bank !== undefined
      ) {
        // Lua 91: self.inst.AnimState:SetBank(self.land_bank)
        this.inst.AnimState.SetBank(this.land_bank);
      }
      // Lua 93: self.in_water = false
      this.in_water = false;
      // Lua 94: self.inst:RemoveTag("swimming")
      this.inst.removeTag('swimming');
      if (
        // Lua 95: self.exitwaterfn
        this.exitwaterfn !== undefined
      ) {
        // Lua 96: self.exitwaterfn(self.inst)
        this.exitwaterfn(this.inst);
      }
      // self.inst:PushEventImmediate("ms_exitwater")
      this.inst.PushEventImmediate('ms_exitwater');
    }
  }

  /** Lua 101-103. */
  SetEnterWaterFn(fn: WaterFn | undefined): void {
    // Lua 102: self.enterwaterfn = fn
    this.enterwaterfn = fn;
  }

  /** Lua 105-107. */
  SetExitWaterFn(fn: WaterFn | undefined): void {
    // Lua 106: self.exitwaterfn = fn
    this.exitwaterfn = fn;
  }

  /** Lua 109-111. */
  GetDebugString(): string {
    // Lua 110: return "in water: " .. tostring(self.in_water)
    return 'in water: ' + String(this.in_water);
  }
}
