import type { LuaFn } from './luaFn';
import type { Health, HealthAfflicter } from './health';
import type { Weapon } from './weapon';

export interface CombatInst<HealthComponent extends Pick<Health, 'IsDead' | 'DoDelta'> = Health>
  extends HealthAfflicter {
  readonly isRemoved?: boolean;
  /** Ground contact. */
  getPosition(): import('three').Vector3;
  getPhysicsRadius(): number;
  hasTag(tag: string): boolean;
  PushEvent?(name: string, data: unknown): void;
  /** inst.SoundEmitter, which GetAttacked plays the hurt sound on. */
  readonly SoundEmitter?: { PlaySound(sound: string): void };
  readonly inlimbo?: boolean;
  readonly components: {
    combat?: Combat;
    health?: HealthComponent;
    sanity?: { DoDelta(delta: number): void };
    /** inventory:ApplyDamage: equipped armor absorbs its share before health; creature inventories wear none. */
    inventory?: {
      ApplyDamage?(damage: number, attacker?: CombatActor, weapon?: Weapon): number;
      /** inventory:GiveItem, as the work an attacker does gives it what it works loose. */
      GiveItem?(entity: unknown, source?: { x: number; y: number; z: number }): boolean;
    };
  };
}

/** Combat needs only these operations from the actor's health component. */
export type CombatActor = CombatInst<Pick<Health, 'IsDead' | 'DoDelta'>>;

export type CombatOnHitFn = LuaFn<[inst: CombatActor, attacker: CombatActor, damage: number]>;
/** combat.lua keeptargetfn(inst, target). */
export type CombatKeepTargetFn = LuaFn<[inst: CombatActor, target: CombatInst], boolean>;

/**
 * The supported branches of components/combat.lua: default/weapon damage,
 * attack cooldown, range checks and GetAttacked → health:DoDelta → onhitfn.
 */
export class Combat {
  defaultdamage = 0;
  min_attack_period = 4;
  attackrange = 3;
  hitrange = 3;
  damagemultiplier = 1;
  onhitfn?: CombatOnHitFn;
  /** combat.hurtsound: SetHurtSound. */
  hurtsound?: string;
  keeptargetfn?: CombatKeepTargetFn;
  /** Projectiles hit from wherever they are: the weapon's range was checked at launch. */
  ignorehitrange = false;
  private laststartattacktime?: number;
  private readonly inst: CombatActor;
  private readonly now: () => number;
  private readonly getWeapon: () => Weapon | undefined;

  constructor(inst: CombatActor, now: () => number, getWeapon: () => Weapon | undefined = () => undefined) {
    this.inst = inst;
    this.now = now;
    this.getWeapon = getWeapon;
  }

  target?: CombatInst;
  DropTarget(): void {
    this.target = undefined;
  }
  /** combat.lua SuggestTarget: take the target when there is none; cansuggesttargetfn and SetTarget's events are not ported. */
  SuggestTarget(target: CombatInst | undefined): boolean {
    if (this.target !== undefined || target === undefined) {
      return false;
    }
    this.target = target;
    return true;
  }

  /** Combat:SetHurtSound(sound). */
  SetHurtSound(sound: string | undefined): void {
    this.hurtsound = sound;
  }

  SetOnHit(fn: CombatOnHitFn): void {
    this.onhitfn = fn;
  }

  SetDefaultDamage(damage: number): void {
    this.defaultdamage = damage;
  }
  SetAttackPeriod(period: number): void {
    this.min_attack_period = period;
  }
  SetRange(attack: number, hit = attack): void {
    this.attackrange = attack;
    this.hitrange = hit;
  }
  SetKeepTargetFunction(fn: CombatKeepTargetFn | undefined): void {
    this.keeptargetfn = fn;
  }
  GetWeapon(): Weapon | undefined {
    return this.getWeapon();
  }

  InCooldown(): boolean {
    return this.laststartattacktime !== undefined && this.laststartattacktime + this.min_attack_period > this.now();
  }
  StartAttack(): void {
    this.laststartattacktime = this.now();
  }
  /** Combat.CancelAttack = ResetCooldown. */
  CancelAttack(): void {
    this.laststartattacktime = undefined;
  }

  GetAttackRange(): number {
    const weapon = this.getWeapon();
    return weapon?.attackrange !== undefined ? Math.max(0, this.attackrange + weapon.attackrange) : this.attackrange;
  }
  GetHitRange(): number {
    const weapon = this.getWeapon();
    return weapon?.hitrange !== undefined ? this.hitrange + weapon.hitrange : this.hitrange;
  }
  CalcAttackRangeSq(target: CombatInst): number {
    return (target.getPhysicsRadius() + this.GetAttackRange()) ** 2;
  }
  CalcHitRangeSq(target: CombatInst): number {
    return (target.getPhysicsRadius() + this.GetHitRange()) ** 2;
  }

  /** replica combat:CanTarget for the ported cases: live, attackable, not in limbo. */
  CanTarget(target: CombatInst): boolean {
    return (
      target !== this.inst &&
      !target.isRemoved &&
      !target.hasTag('INLIMBO') &&
      !target.hasTag('notarget') &&
      !target.hasTag('noattack') &&
      target.components.combat !== undefined &&
      target.components.health !== undefined &&
      !target.components.health.IsDead()
    );
  }

  CanBeAttacked(): boolean {
    return !this.inst.isRemoved && !(this.inst.components.health?.IsDead() ?? false);
  }

  /** combat.lua CanExtinguishTarget: a smouldering or burning burnable, and an extinguisher weapon or attacker. */
  CanExtinguishTarget(target: CombatInst, weapon = this.getWeapon()): boolean {
    const burnable = (target.components as { burnable?: { IsSmoldering(): boolean; IsBurning(): boolean } }).burnable;
    return (
      !!burnable &&
      (burnable.IsSmoldering() || burnable.IsBurning()) &&
      (!!weapon?.hasTag('extinguisher') || this.inst.hasTag('extinguisher'))
    );
  }

  /** combat.lua CanLightTarget: a rangedlighter weapon and a burnable that can light and is not already alight. */
  CanLightTarget(target: CombatInst, weapon = this.getWeapon()): boolean {
    const burnable = (target.components as { burnable?: { canlight: boolean; IsBurning(): boolean } }).burnable;
    return (
      !!weapon?.hasTag('rangedlighter') &&
      !!burnable &&
      burnable.canlight &&
      !burnable.IsBurning() &&
      !target.hasTag('burnt')
    );
  }

  CanHitTarget(target: CombatInst, weapon = this.getWeapon()): boolean {
    if (this.inst.isRemoved || target.isRemoved || target.hasTag('INLIMBO')) {
      return false;
    }
    if (
      !this.CanLightTarget(target, weapon) &&
      !this.CanExtinguishTarget(target, weapon) &&
      !target.components.combat?.CanBeAttacked()
    ) {
      return false;
    }
    if (this.ignorehitrange) {
      return true;
    }
    return distanceSq(this.inst.getPosition(), target.getPosition()) <= this.CalcHitRangeSq(target);
  }

  CalcDamage(target: CombatInst, weapon = this.getWeapon()): number {
    if (target.hasTag('alwaysblock')) {
      return 0;
    }
    // No player damage multiplier applies to weapons or to non-player targets.
    return (weapon ? weapon.GetDamage(target) : this.defaultdamage) * this.damagemultiplier;
  }

  /** A ranged weapon launches its projectile; the projectile's hit re-enters with `projectile` set. */
  DoAttack(target: CombatInst, weapon = this.getWeapon(), projectile?: object): boolean {
    if (!this.CanHitTarget(target, weapon)) {
      this.inst.PushEvent?.('onmissother', { target, weapon });
      return false;
    }
    if (weapon && projectile === undefined && weapon.CanRangedAttack()) {
      weapon.LaunchProjectile(this.inst, target);
      return true;
    }
    // Only combat targets take damage; a lit burnable is handled by the weapon's onattack.
    const damage = target.components.combat ? this.CalcDamage(target, weapon) : 0;
    target.components.combat?.GetAttacked(this.inst, damage, weapon);
    weapon?.OnAttack(this.inst, target);
    this.inst.PushEvent?.('onhitother', { target, damage, weapon });
    return true;
  }

  /** GetAttacked's sounds, before its attacked or blocked event; the weapon impact sound (GetImpactSound) is not ported. */
  private PlayHurtSound(): void {
    if (this.inst.SoundEmitter && !this.inst.inlimbo && this.hurtsound !== undefined) {
      this.inst.SoundEmitter.PlaySound(this.hurtsound);
    }
  }

  /** combat.lua GetAttacked: armor first, then health; fully absorbed damage is "blocked" instead of "attacked". */
  GetAttacked(attacker: CombatActor, damage: number, weapon?: Weapon, stimuli?: string): boolean {
    const health = this.inst.components.health;
    if (!health || health.IsDead()) {
      return true;
    }
    const original_damage = damage;
    const inventory = this.inst.components.inventory;
    if (inventory?.ApplyDamage) {
      damage = inventory.ApplyDamage(damage, attacker, weapon);
    }
    if (damage <= 0 && original_damage > 0) {
      this.PlayHurtSound();
      this.inst.PushEvent?.('blocked', { attacker, damage, original_damage });
      return false;
    }
    // Only positive damage reaches health; it fires ondelta before onhitfn.
    if (damage > 0) {
      health.DoDelta(-damage, false, attacker.hasTag('player') ? 'player' : undefined, false, attacker);
    }
    this.PlayHurtSound();
    this.inst.PushEvent?.('attacked', { attacker, damage, original_damage, weapon, ...(stimuli ? { stimuli } : {}) });
    this.onhitfn?.(this.inst, attacker, damage);
    return true;
  }
}

function distanceSq(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}
