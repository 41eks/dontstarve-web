import type { Vector3 } from 'three';
import type { Burnable } from './burnable';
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

/**
 * components/wateryprotection.lua. Not ported: Extinguish's heatpct for the propagator (Burnable.Extinguish resets no
 * heat), DoDeltaMoistureToEntity (no moisture component; items keep only a wet flag), inventoryitem:AddTemperature on
 * items without a temperature, and farming_manager's AddSoilMoistureAtPoint (no farming_manager).
 */
export class WateryProtection<Inst = unknown> {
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
        burnable.Extinguish();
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
    this.onspreadprotectionfn?.(this.inst, point.x, point.y, point.z);
  }

  SpreadProtection(target: { getPosition(): Vector3 }, dist?: number, noextinguish = false): void {
    this.SpreadProtectionAtPoint(target.getPosition(), dist, noextinguish);
  }
}
