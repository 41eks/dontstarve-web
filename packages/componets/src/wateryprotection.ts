import type { Vector3 } from 'three';
import type { Burnable } from './burnable';
import type { FarmingManager } from './farming_manager';
import type { Freezable } from './freezable';
import type { Temperature } from './temperature';
import type { Witherable } from './witherable';

/** An entity SpreadProtectionAtPoint finds: the components ApplyProtectionToEntity reaches on it. */
export interface WateryProtectionTarget {
  readonly components: {
    burnable?: Pick<Burnable, 'IsBurning' | 'IsSmoldering' | 'Extinguish'>;
    witherable?: Pick<Witherable, 'Protect'>;
    freezable?: Pick<Freezable, 'AddColdness'>;
    temperature?: Pick<Temperature, 'DoDelta'>;
  };
}

/**
 * TheSim:FindEntities(x, y, z, dist, nil, ignoretags): the radius is in DST units, the point in the world's; the query
 * converts.
 */
export type WateryProtectionQuery = (
  point: Vector3,
  dist: number,
  canttags: readonly string[],
) => Iterable<WateryProtectionTarget>;

/** TheWorld as the owner reaches it. */
export interface WateryProtectionOwner {
  readonly worldServices?: { readonly farming_manager?: Pick<FarmingManager, 'AddSoilMoistureAtPoint'> };
}

/**
 * components/wateryprotection.lua. Not ported: DoDeltaMoistureToEntity (no moisture component; items keep only a wet flag), and
 * inventoryitem:AddTemperature on items without a temperature.
 */
export class WateryProtection<Inst extends WateryProtectionOwner = WateryProtectionOwner> {
  private readonly inst: Inst;
  private readonly findEntities: WateryProtectionQuery;
  witherprotectiontime = 0;
  temperaturereduction = 0;
  addcoldness = 0;
  addwetness = 0;
  extinguish = true;
  extinguishheatpercent = 0;
  protection_dist?: number;
  readonly ignoretags: string[] = ['FX', 'DECOR', 'INLIMBO', 'burnt'];
  onspreadprotectionfn?: (inst: Inst, x: number, y: number, z: number) => void;

  constructor(inst: Inst, findEntities: WateryProtectionQuery) {
    this.inst = inst;
    this.findEntities = findEntities;
  }

  AddIgnoreTag(tag: string): void {
    if (!this.ignoretags.includes(tag)) {
      this.ignoretags.push(tag);
    }
  }

  ApplyProtectionToEntity(ent: WateryProtectionTarget, noextinguish = false): void {
    const { burnable, witherable, freezable, temperature } = ent.components;
    if (burnable) {
      if (this.witherprotectiontime > 0 && witherable) {
        witherable.Protect(this.witherprotectiontime);
      }
      if (!noextinguish && this.extinguish && (burnable.IsBurning() || burnable.IsSmoldering())) {
        burnable.Extinguish(true, this.extinguishheatpercent);
      }
    }
    if (this.addcoldness > 0 && freezable) {
      freezable.AddColdness(this.addcoldness);
    }
    // DoDeltaTemperatureToEntity, for an entity with a temperature component.
    if (this.temperaturereduction > 0) {
      temperature?.DoDelta(-this.temperaturereduction);
    }
  }

  SpreadProtectionAtPoint(point: Vector3, dist?: number, noextinguish = false): void {
    for (const ent of [...this.findEntities(point, dist ?? this.protection_dist ?? 4, this.ignoretags)]) {
      this.ApplyProtectionToEntity(ent, noextinguish);
    }
    // Lua 49-51
    this.inst.worldServices?.farming_manager?.AddSoilMoistureAtPoint(point, this.addwetness);
    this.onspreadprotectionfn?.(this.inst, point.x, point.y, point.z);
  }

  SpreadProtection(target: { getPosition(): Vector3 }, dist?: number, noextinguish = false): void {
    this.SpreadProtectionAtPoint(target.getPosition(), dist, noextinguish);
  }
}
