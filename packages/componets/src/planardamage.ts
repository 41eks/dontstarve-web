import { SourceModifierList } from './sourcemodifierlist';

/**
 * components/planardamage.lua: a base planar damage with external multipliers and additive bonuses. The combat side
 * that reads GetDamage (combat.lua CalcDamage's spdamage, SpDamageUtil and planardefense) is not ported.
 */
export class PlanarDamage {
  basedamage = 0;
  readonly externalmultipliers = new SourceModifierList();
  readonly externalbonuses = new SourceModifierList(0, (a, b) => a + b);

  constructor(_inst: object) {}

  SetBaseDamage(damage: number): void {
    this.basedamage = damage;
  }
  GetBaseDamage(): number {
    return this.basedamage;
  }
  GetDamage(): number {
    return this.basedamage * this.externalmultipliers.Get() + this.externalbonuses.Get();
  }

  AddMultiplier(src: object, mult: number, key?: string): void {
    this.externalmultipliers.SetModifier(src, mult, key);
  }
  RemoveMultiplier(src: object, key?: string): void {
    this.externalmultipliers.RemoveModifier(src, key);
  }
  GetMultiplier(): number {
    return this.externalmultipliers.Get();
  }

  AddBonus(src: object, bonus: number, key?: string): void {
    this.externalbonuses.SetModifier(src, bonus, key);
  }
  RemoveBonus(src: object, key?: string): void {
    this.externalbonuses.RemoveModifier(src, key);
  }
  GetBonus(): number {
    return this.externalbonuses.Get();
  }

  dispose(): void {
    this.externalmultipliers.Reset();
    this.externalbonuses.Reset();
  }
}
