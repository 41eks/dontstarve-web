import type { LuaFn } from './luaFn';
import type { CombatActor, CombatInst } from './combat';
import type { DamageTypeBonus } from './damagetypebonus';
import { ApplyMult, CollectSpDamage, type SpDamage, type SpDamageEntity } from './spdamageutil';
/** The finite uses a weapon wears on attack. */
export interface WeaponUses {
  use(amount: number): boolean;
}

export type WeaponOnAttackFn<Inst> = LuaFn<[inst: Inst, attacker: CombatActor, target: CombatInst]>;
export type WeaponOverrideStimuliFn<Inst> = LuaFn<
  [inst: Inst, attacker: CombatActor | undefined, target: CombatInst | undefined],
  string | undefined
>;
export type WeaponOnProjectileLaunchedFn<Inst> = LuaFn<
  [inst: Inst, attacker: CombatActor, target: CombatInst, projectile: unknown]
>;

/** components/weapon.lua damage and combat durability loss. */
export class Weapon<Inst extends object = object> {
  damage = 10;
  attackwear = 1;
  attackrange?: number;
  hitrange?: number;
  onattack?: WeaponOnAttackFn<Inst>;
  /** What its hits are made of, which combat and the electrocute state read. */
  stimuli?: 'electric';
  electric_damage_mult?: number;
  electric_wet_damage_mult?: number;
  /** What a hit by this attacker on this target is made of, before `stimuli`. */
  overridestimulifn?: WeaponOverrideStimuliFn<Inst>;
  /** weapon.lua SetProjectile: the prefab a ranged attack launches instead of hitting at once. */
  projectile?: string;
  onprojectilelaunched?: WeaponOnProjectileLaunchedFn<Inst>;
  /** SpawnPrefab(self.projectile) + projectile:Throw, supplied by the prefab that owns the projectile art. */
  launchProjectile?: LuaFn<[inst: Inst, attacker: CombatActor, target: CombatInst], unknown>;
  private readonly inst: Inst;
  private readonly uses?: LuaFn<[inst: Inst], WeaponUses | undefined>;

  constructor(inst: Inst, uses?: LuaFn<[inst: Inst], WeaponUses | undefined>) {
    this.inst = inst;
    this.uses = uses;
    if ('addTag' in inst && typeof inst.addTag === 'function') {
      inst.addTag('weapon');
    }
  }

  OnRemoveFromEntity(): void {
    if ('removeTag' in this.inst && typeof this.inst.removeTag === 'function') {
      this.inst.removeTag('weapon');
    }
  }

  SetDamage(damage: number): void {
    if (!Number.isFinite(damage) || damage < 0) {
      throw new RangeError('Invalid weapon damage');
    }
    this.damage = damage;
  }
  SetRange(attack: number, hit = attack): void {
    this.attackrange = attack;
    this.hitrange = hit;
  }
  SetOnAttack(fn: WeaponOnAttackFn<Inst> | undefined): void {
    this.onattack = fn;
  }
  SetProjectile(projectile: string, launch: NonNullable<Weapon<Inst>['launchProjectile']>): void {
    this.projectile = projectile;
    this.launchProjectile = launch;
  }
  SetOnProjectileLaunched(fn: WeaponOnProjectileLaunchedFn<Inst> | undefined): void {
    this.onprojectilelaunched = fn;
  }
  /** Lua 73-78. Without multipliers combat uses TUNING's. */
  SetElectric(damage_mult?: number, wet_damage_mult?: number): void {
    this.stimuli = 'electric';
    this.electric_damage_mult = damage_mult;
    this.electric_wet_damage_mult = wet_damage_mult;
  }
  /** Lua 80-82. */
  SetOverrideStimuliFn(fn: WeaponOverrideStimuliFn<Inst> | undefined): void {
    this.overridestimulifn = fn;
  }
  CanRangedAttack(): boolean {
    return this.projectile !== undefined;
  }
  /** LaunchProjectile: spawn and throw the projectile, then run onprojectilelaunched. */
  LaunchProjectile(attacker: CombatActor, target: CombatInst): void {
    if (this.projectile === undefined) {
      return;
    }
    const projectile = this.launchProjectile?.(this.inst, attacker, target);
    this.onprojectilelaunched?.(this.inst, attacker, target, projectile);
  }
  /** weapon.lua GetDamage(attacker, target): damage times the weapon's damagetypebonus against the target. */
  GetDamage(attacker: CombatActor | undefined, target: CombatInst | undefined): number {
    void attacker;
    const owner = this.inst as { components?: { damagetypebonus?: DamageTypeBonus } };
    return this.damage * (owner.components?.damagetypebonus?.GetBonus(target) ?? 1);
  }

  /** The special damage weapon.lua GetDamage returns second: the weapon's own, under the same damage type multiplier. */
  GetSpDamage(target: CombatInst | undefined): SpDamage | undefined {
    const owner = this.inst as { components?: SpDamageEntity['components'] & { damagetypebonus?: DamageTypeBonus } };
    const spdmg = owner.components && CollectSpDamage({ components: owner.components });
    return ApplyMult(spdmg, owner.components?.damagetypebonus?.GetBonus(target) ?? 1);
  }

  /** OnAttack(attacker, target, projectile): callbacks, then finiteuses:Use(attackwear) when the item has uses. */
  OnAttack(attacker: CombatActor, target: CombatInst, projectile?: object): void {
    void projectile;
    this.onattack?.(this.inst, attacker, target);
    // Lua 114-119
    this.uses?.(this.inst)?.use(this.attackwear * (attacker.components.efficientuser?.GetMultiplier('ATTACK') ?? 1));
  }
}
