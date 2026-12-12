import type { LuaFn } from './luaFn';
import type { Health, HealthAfflicter } from './health';
import type { Weapon } from './weapon';
import type { DamageReflect } from './damagereflect';
import { SourceModifierList } from './sourcemodifierlist';
import { hasSoundEvent } from '../../prefab/src/sound';
import { GetArmorImpactSound, GetCreatureImpactSound, GetObjectImpactSound, GetWallImpactSound } from './componentutil';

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
  /** inst.sg: the stategraph whose state tags gate attacks. */
  readonly sg?: { hasStateTag(tag: string): boolean };
  /** inst:IsAsleep() gates the retarget task. */
  IsAsleep?(): boolean;
  /** EntityScript:IsNear(other, distance), in world units, for a keep-target test. */
  IsNear?(other: unknown, distance: number): boolean;
  /** target.entity:IsVisible() for the keep-target test. */
  readonly entity?: { IsVisible(): boolean };
  /** inst:DoPeriodicTask registers the retarget task; absent where the inst cannot schedule. */
  DoPeriodicTask?(period: number, fn: () => void, initialDelay?: number): { Cancel(): void };
  /** inst.override_combat_impact_sound: GetCreatureImpactSound's creature type when no tag names one. */
  readonly override_combat_impact_sound?: string;
  /** EntityScript:GetIsWet, for the impact sound; without it the wet tag counts. */
  GetIsWet?(): boolean;
  readonly components: {
    combat?: Combat;
    damagereflect?: DamageReflect;
    /** health.minhealth: ShouldAggro skips what cannot be killed. */
    health?: HealthComponent & { readonly minhealth?: number };
    /** sleeper:IsInDeepSleep stops TryRetarget. */
    sleeper?: { IsInDeepSleep(): boolean };
    /** follower:GetLeader, whose player ShouldAggro still aggroes on through an unkillable follower. */
    follower?: { GetLeader(): object | undefined };
    sanity?: { DoDelta(delta: number): void };
    /** inventory:ApplyDamage: equipped armor absorbs its share before health; creature inventories wear none. */
    inventory?: {
      ApplyDamage?(damage: number, attacker?: CombatActor, weapon?: Weapon): number;
      /** inventory:GiveItem, as the work an attacker does gives it what it works loose. */
      GiveItem?(entity: unknown, source?: { x: number; y: number; z: number }): boolean;
      /** inventory:IsWearingArmor / ArmorHasTag, for the armor impact sound. */
      IsWearingArmor?(): boolean;
      ArmorHasTag?(tag: string): boolean;
    };
  };
}

/** Combat needs only these operations from the actor's health component. */
export type CombatActor = CombatInst<Pick<Health, 'IsDead' | 'DoDelta'>>;

export type CombatOnHitFn = LuaFn<[inst: CombatActor, attacker: CombatActor, damage: number]>;
/** combat.lua keeptargetfn(inst, target). */
export type CombatKeepTargetFn = LuaFn<[inst: CombatActor, target: CombatInst], boolean>;
/** combat.lua cansuggesttargetfn / shouldaggrofn (inst, target) and a target's shouldavoidaggrofn (attacker, target). */
export type CombatTargetTestFn = LuaFn<[inst: CombatActor, target: CombatInst], boolean>;
/** combat.lua targetfn(inst): the next target to consider, with forcechange. */
export type CombatRetargetFn = LuaFn<
  [inst: CombatActor],
  [target: CombatInst | undefined, forcechange?: boolean] | CombatInst | undefined
>;

/**
 * The supported branches of components/combat.lua: default/weapon damage,
 * attack cooldown, range checks and GetAttacked → health:DoDelta → onhitfn.
 */
export class Combat {
  defaultdamage = 0;
  hiteffectsymbol?: string;
  ignoredamagereflect = false;
  min_attack_period = 4;
  attackrange = 3;
  hitrange = 3;
  damagemultiplier = 1;
  readonly externaldamagemultipliers = new SourceModifierList();
  readonly externaldamagetakenmultipliers = new SourceModifierList();
  onhitfn?: CombatOnHitFn;
  /** combat.hurtsound: SetHurtSound. */
  hurtsound?: string;
  keeptargetfn?: CombatKeepTargetFn;
  /** Projectiles hit from wherever they are: the weapon's range was checked at launch. */
  ignorehitrange = false;
  /** combat.noimpactsound: GetImpactSound plays nothing. */
  noimpactsound = false;
  /** SetCanSuggestTargetFn: SuggestTarget only takes a target it allows. */
  cansuggesttargetfn?: CombatTargetTestFn;
  /** SetShouldAggroFn: whether this combat's inst should target the target. */
  shouldaggrofn?: CombatTargetTestFn;
  /** Read on a target's combat: whether an attacker should aggro on it. */
  shouldavoidaggrofn?: CombatTargetTestFn;
  /** SetShouldAvoidAggro: targets to leave alone for now, each counted by how many asked. */
  shouldavoidaggro?: Map<CombatInst, number>;
  /** AddNoAggroTag / SetNoAggroTags: tags never targeted unless ShouldAggro ignores them. */
  forbiddenaggrotags?: string[];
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
  /**
   * combat.lua DropTarget: droppedtarget unless SetTarget engages the next target at once. The last-target record, the
   * target-tracking listeners and the keep-target updates are not ported.
   */
  DropTarget(hasnexttarget = false): void {
    const oldtarget = this.target;
    if (oldtarget === undefined) {
      return;
    }
    this.target = undefined;
    if (!hasnexttarget) {
      this.inst.PushEvent?.('droppedtarget', { target: oldtarget });
    }
  }

  SetCanSuggestTargetFn(fn: CombatTargetTestFn | undefined): void {
    this.cansuggesttargetfn = fn;
  }

  /** combat.lua SuggestTarget: with no target, SetTarget the one cansuggesttargetfn allows. */
  SuggestTarget(target: CombatInst | undefined): boolean {
    if (
      this.target === undefined &&
      target !== undefined &&
      (this.cansuggesttargetfn === undefined || this.cansuggesttargetfn(this.inst, target))
    ) {
      this.SetTarget(target);
      return true;
    }
    return false;
  }

  SetShouldAggroFn(fn: CombatTargetTestFn | undefined): void {
    this.shouldaggrofn = fn;
  }

  SetShouldAvoidAggro(target: CombatInst): void {
    this.shouldavoidaggro ??= new Map();
    this.shouldavoidaggro.set(target, (this.shouldavoidaggro.get(target) ?? 0) + 1);
  }

  RemoveShouldAvoidAggro(target: CombatInst): void {
    if (this.shouldavoidaggro === undefined) {
      return;
    }
    const count = (this.shouldavoidaggro.get(target) ?? 1) - 1;
    if (count === 0) {
      this.shouldavoidaggro.delete(target);
    } else {
      this.shouldavoidaggro.set(target, count);
    }
    if (this.shouldavoidaggro.size === 0) {
      this.shouldavoidaggro = undefined;
    }
  }

  /**
   * combat.lua ShouldAggro: the inst's and the target's own tests, the avoided targets and forbidden tags; never a
   * stealthy target, nor one that cannot be killed (minhealth) unless it is hostile or a player leads it.
   */
  ShouldAggro(target: CombatInst | undefined, ignore_forbidden = false): boolean {
    if (
      target === undefined ||
      (this.shouldaggrofn !== undefined && !this.shouldaggrofn(this.inst, target)) ||
      this.shouldavoidaggro?.has(target) ||
      (target.components.combat?.shouldavoidaggrofn !== undefined &&
        !target.components.combat.shouldavoidaggrofn(this.inst, target))
    ) {
      return false;
    }
    if (!ignore_forbidden && this.forbiddenaggrotags?.some(tag => target.hasTag(tag))) {
      return false;
    }
    if (target.hasTag('stealth')) {
      return false;
    }
    const health = target.components.health;
    if (health !== undefined && (health.minhealth ?? 0) > 0 && !target.hasTag('hostile')) {
      // inst.isplayer: player_common.lua's players, which carry the player tag.
      const leader: { hasTag?(tag: string): boolean } = target.components.follower?.GetLeader() ?? target;
      if (leader.hasTag?.('player') !== true) {
        // An npc should not aggro on things that cannot be killed (unless hostile).
        return false;
      }
    }
    return true;
  }

  AddNoAggroTag(tag: string): void {
    (this.forbiddenaggrotags ??= []).push(tag);
  }

  RemoveNoAggroTag(tag: string): void {
    if (this.forbiddenaggrotags === undefined) {
      return;
    }
    const index = this.forbiddenaggrotags.indexOf(tag);
    if (index !== -1) {
      this.forbiddenaggrotags.splice(index, 1);
    }
    if (this.forbiddenaggrotags.length === 0) {
      this.forbiddenaggrotags = undefined;
    }
  }

  /** SetNoAggroTags(tags): an array of tags, as the Lua ipairs table. */
  SetNoAggroTags(tags: string[] | undefined): void {
    this.forbiddenaggrotags = tags;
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

  /** combat.lua targetfn and retargetperiod: the periodic task that runs TryRetarget. */
  targetfn?: CombatRetargetFn;
  retargetperiod?: number;
  private retargettask?: { Cancel(): void };
  canattack = true;

  SetRetargetFunction(period: number | undefined, fn: CombatRetargetFn | undefined): void {
    this.targetfn = fn;
    this.retargetperiod = period;
    this.retargettask?.Cancel();
    this.retargettask = undefined;
    // combat.lua keeps the task only while the inst is awake, drawing its first delay from math.random.
    if (period !== undefined && fn !== undefined && this.inst.DoPeriodicTask !== undefined && !this.inst.IsAsleep?.()) {
      this.retargettask = this.inst.DoPeriodicTask(period, () => this.TryRetarget(), period * Math.random());
    }
  }

  /** combat.lua TryRetarget: the retarget function's winner replaces or fills the target, unless dead or deeply asleep. */
  TryRetarget(): void {
    if (
      this.targetfn === undefined ||
      (this.inst.components.health?.IsDead() ?? false) ||
      (this.inst.components.sleeper?.IsInDeepSleep() ?? false)
    ) {
      return;
    }
    const result = this.targetfn(this.inst);
    const [newtarget, forcechange] = Array.isArray(result) ? result : [result, undefined];
    if (newtarget === undefined || newtarget === this.target || newtarget.hasTag('notarget')) {
      return;
    }
    if (
      forcechange ||
      (this.target !== undefined && this.target.hasTag('structure') && !newtarget.hasTag('structure'))
    ) {
      this.SetTarget(newtarget);
    } else {
      this.SuggestTarget(newtarget);
    }
  }

  /** combat.lua OnEntitySleep / OnEntityWake: the retarget task stops while asleep and restarts on wake. */
  OnEntitySleep(): void {
    this.retargettask?.Cancel();
    this.retargettask = undefined;
  }
  OnEntityWake(): void {
    this.retargettask?.Cancel();
    this.retargettask = undefined;
    if (this.retargetperiod !== undefined && this.targetfn !== undefined) {
      this.retargettask = this.inst.DoPeriodicTask?.(
        this.retargetperiod,
        () => this.TryRetarget(),
        this.retargetperiod * Math.random(),
      );
    }
  }

  /**
   * combat.lua SetTarget: a valid target this inst should aggro on, and never a hiding player, replaces the old one
   * (EngageTarget pushes newcombattarget); no target drops it. IsValidTarget is CanTarget here.
   */
  SetTarget(target: CombatInst | undefined): void {
    if (target === this.target) {
      return;
    }
    if (target !== undefined && !(this.CanTarget(target) && this.ShouldAggro(target))) {
      return;
    }
    // target.isplayer and target.sg:HasStateTag("hiding").
    if (target?.hasTag('player') && target.sg?.hasStateTag('hiding')) {
      return;
    }
    const oldtarget = this.target;
    this.DropTarget(target !== undefined);
    if (target !== undefined) {
      this.target = target;
      this.inst.PushEvent?.('newcombattarget', { target, oldtarget });
    }
  }

  /** combat.lua CanAttack: a valid target, off cooldown, sg idle or hit, within attack range. */
  CanAttack(target: CombatInst | undefined): boolean {
    return (
      target !== undefined &&
      this.CanTarget(target) &&
      this.canattack &&
      !this.InCooldown() &&
      (this.inst.sg === undefined || !this.inst.sg.hasStateTag('busy') || this.inst.sg.hasStateTag('hit')) &&
      (this.ignorehitrange ||
        distanceSq(target.getPosition(), this.inst.getPosition()) <= this.CalcAttackRangeSq(target))
    );
  }

  /** combat.lua TryAttack: already attacking, or a valid attack request in range. */
  TryAttack(target: CombatInst | undefined = this.target): boolean {
    if (this.inst.sg?.hasStateTag('attack')) {
      return true;
    }
    if (this.CanAttack(target)) {
      this.inst.PushEvent?.('doattack', { target });
      return true;
    }
    return false;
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
    return (
      (weapon ? weapon.GetDamage(target) : this.defaultdamage) *
      this.damagemultiplier *
      this.externaldamagemultipliers.Get()
    );
  }

  /** A ranged weapon launches its projectile; the projectile's hit re-enters with `projectile` set. */
  DoAttack(target: CombatInst | undefined = this.target, weapon = this.getWeapon(), projectile?: object): boolean {
    if (target === undefined) {
      throw new Error('combat.DoAttack needs a target');
    }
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
    const reflected =
      projectile === undefined && !this.ignoredamagereflect
        ? (target.components.damagereflect?.GetReflectedDamage(this.inst, damage, weapon) ?? 0)
        : 0;
    target.components.combat?.GetAttacked(this.inst, damage, weapon);
    weapon?.OnAttack(this.inst, target);
    this.inst.PushEvent?.('onhitother', { target, damage, weapon });
    if (reflected > 0 && this.inst.components.health && !this.inst.components.health.IsDead()) {
      this.GetAttacked(target, reflected);
      if (!target.isRemoved) {
        target.PushEvent?.('onreflectdamage', { inst: target, attacker: this.inst, reflected_dmg: reflected });
      }
    }
    return true;
  }

  /**
   * combat.lua GetImpactSound: the struck armor's, a wall's, an object's or a creature's sound, sharp for a sharp weapon.
   * Its name may be one the sound project lacks, which then plays nothing.
   */
  GetImpactSound(target: CombatActor | undefined, weapon?: Weapon): string | undefined {
    if (target === undefined || this.noimpactsound) {
      return undefined;
    }
    const weaponmod = weapon?.hasTag('sharp') ? 'sharp' : 'dull';
    const tgtinv = target.components.inventory;
    if (tgtinv?.ArmorHasTag && tgtinv.IsWearingArmor?.()) {
      const armor_impact_sound = GetArmorImpactSound({ ArmorHasTag: tag => tgtinv.ArmorHasTag!(tag) }, weaponmod);
      if (armor_impact_sound !== undefined) {
        return armor_impact_sound;
      }
    }
    if (target.hasTag('wall')) {
      return GetWallImpactSound(target, weaponmod);
    } else if (target.hasTag('object')) {
      return GetObjectImpactSound(target, weaponmod);
    }
    return GetCreatureImpactSound(target, weaponmod);
  }

  /** GetAttacked's sounds, before its attacked or blocked event: the weapon's impact on the inst, then its hurt sound. */
  private PlayHitSounds(weapon: Weapon | undefined): void {
    if (!this.inst.SoundEmitter || this.inst.inlimbo) {
      return;
    }
    const hitsound = this.GetImpactSound(this.inst, weapon);
    // FMOD plays nothing for an event the project lacks.
    if (hitsound !== undefined && hasSoundEvent(hitsound)) {
      this.inst.SoundEmitter.PlaySound(hitsound);
    }
    if (this.hurtsound !== undefined) {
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
    damage *= this.externaldamagetakenmultipliers.Get();
    const inventory = this.inst.components.inventory;
    if (inventory?.ApplyDamage) {
      damage = inventory.ApplyDamage(damage, attacker, weapon);
    }
    if (damage <= 0 && original_damage > 0) {
      this.PlayHitSounds(weapon);
      this.inst.PushEvent?.('blocked', { attacker, damage, original_damage });
      return false;
    }
    // Only positive damage reaches health; it fires ondelta before onhitfn.
    if (damage > 0) {
      health.DoDelta(-damage, false, attacker.hasTag('player') ? 'player' : undefined, false, attacker);
    }
    this.PlayHitSounds(weapon);
    this.inst.PushEvent?.('attacked', {
      attacker,
      damage,
      original_damage,
      weapon,
      ...(stimuli ? { stimuli } : {}),
      noimpactsound: this.noimpactsound,
    });
    this.onhitfn?.(this.inst, attacker, damage);
    return true;
  }
}

function distanceSq(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}
