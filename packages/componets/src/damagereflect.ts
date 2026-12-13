import type { CombatActor } from './combat';
import type { CombatWeapon } from './combat';

export type DamageReflectFn = (
  inst: CombatActor,
  attacker: CombatActor,
  damage: number,
  weapon?: CombatWeapon,
  stimuli?: string,
) => number | undefined;

/** components/damagereflect.lua, for ordinary damage. */
export class DamageReflect {
  defaultdamage = 10;
  reflectdamagefn?: DamageReflectFn;

  private readonly inst: CombatActor;

  constructor(inst: CombatActor) {
    this.inst = inst;
  }

  SetReflectDamageFn(fn: DamageReflectFn): void {
    this.reflectdamagefn = fn;
  }

  SetDefaultDamage(value: number): void {
    this.defaultdamage = value;
  }

  GetReflectedDamage(attacker: CombatActor, damage: number, weapon?: CombatWeapon, stimuli?: string): number {
    return this.reflectdamagefn?.(this.inst, attacker, damage, weapon, stimuli) ?? this.defaultdamage;
  }
}
