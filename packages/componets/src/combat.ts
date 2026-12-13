import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { LuaFn } from './luaFn';
import type { Health, HealthAfflicter } from './health';
import type { Weapon } from './weapon';
import type { DamageReflect } from './damagereflect';
import { SourceModifierList } from './sourcemodifierlist';
import { hasSoundEvent } from '../../prefab/src/sound';
import { peekWorldContent, WorldContentKey } from '../../signals/src';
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
  /**
   * inst.sg: the stategraph whose state tags gate attacks. BattleCry asks it for a taunt state (sg.sg.states.taunt)
   * and goes there.
   */
  readonly sg?: {
    hasStateTag(tag: string): boolean;
    hasState?(name: string): boolean;
    goToStateIfPresent?(name: string): void;
  };
  /** target.IsValid for SetLastTarget; an inst without it is valid while not removed. */
  isValid?(): boolean;
  /** TheSim:FindEntities around the inst, as ShareTarget asks it for the allies to share a target with. */
  readonly TheSim?: {
    FindEntities(position: import('three').Vector3, radius: number, mustTags?: readonly string[]): readonly object[];
  };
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
    /** talker:Say, for a battle cry the combat's GetBattleCryString words. */
    talker?: { Say(script: string, time?: number): void };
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
/** combat.lua onkilledbyother(inst, attacker): the attacker's blow killed the inst. */
export type CombatOnKilledByOtherFn = LuaFn<[inst: CombatActor, attacker: CombatActor]>;
/** ShareTarget's fn(helper, inst): whether a found ally takes the target. */
export type CombatShareTargetFn = LuaFn<[helper: CombatInst, inst: CombatActor], boolean>;
/** combat.lua targetfn(inst): the next target to consider, with forcechange. */
export type CombatRetargetFn = LuaFn<
  [inst: CombatActor],
  [target: CombatInst | undefined, forcechange?: boolean] | CombatInst | undefined
>;

const DEFAULT_SHARE_TARGET_MUST_TAGS = ['_combat'];

/**
 * The supported branches of components/combat.lua: default/weapon damage,
 * attack cooldown, range checks and GetAttacked → health:DoDelta → onhitfn.
 */
export class Combat {
  defaultdamage = 0;
  hiteffectsymbol?: string;
  ignoredamagereflect = false;
  min_attack_period = 4;
  /** combat.lua: 3 DST units each, in world units like the positions CalcAttackRangeSq compares. */
  attackrange = dstUnitsToWorld(3);
  hitrange = dstUnitsToWorld(3);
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
  private _laststartattacktime?: number;
  /** combat.laststartattacktime: when StartAttack last ran; read by keep-target tests such as shadowcreature.lua's. */
  get laststartattacktime(): number | undefined {
    return this._laststartattacktime;
  }
  /** combat.lastwasattackedtime: when GetAttacked last ran. */
  lastwasattackedtime = 0;
  /**
   * combat.lastwasattackedbytargettime: when the current target last hit the inst, or (TryRetarget) when it became the
   * target; 0 once the target is dropped.
   */
  lastwasattackedbytargettime = 0;
  /** combat.onkilledbyother: GetAttacked calls it when the blow kills the inst. */
  onkilledbyother?: CombatOnKilledByOtherFn;
  /** combat.lasttargetGUID, as the inst itself: the target DropTarget last dropped while it was valid. */
  private lasttarget?: CombatInst;
  /** combat.nextbattlecrytime: BattleCry stays quiet until then. */
  nextbattlecrytime?: number;
  battlecryenabled = true;
  /** combat.battlecryinterval: ResetBattleCryCooldown's base interval, 5 when unset. */
  battlecryinterval?: number;
  private readonly inst: CombatActor;
  private readonly now: () => number;
  private readonly getWeapon: () => Weapon | undefined;

  constructor(inst: CombatActor, now: () => number, getWeapon: () => Weapon | undefined = () => undefined) {
    this.inst = inst;
    this.now = now;
    this.getWeapon = getWeapon;
  }

  target?: CombatInst;

  /** combat.lua SetLastTarget: lasttargetGUID, when the target is valid. The replica's copy is not ported. */
  SetLastTarget(target: CombatInst | undefined): void {
    this.lasttarget = target !== undefined && isValidInst(target) ? target : undefined;
  }

  /** combat.lua TargetIs. */
  TargetIs(target: CombatInst | undefined): boolean {
    return target !== undefined && this.target === target;
  }

  /** combat.lua HasTarget. */
  HasTarget(): boolean {
    return this.target !== undefined;
  }

  /** combat.lua IsRecentTarget: the current target, or the one DropTarget last recorded. */
  IsRecentTarget(target: CombatInst | undefined): boolean {
    return target !== undefined && (target === this.target || target === this.lasttarget);
  }

  /**
   * combat.lua DropTarget: records the last target, then droppedtarget unless SetTarget engages the next target at
   * once. Not ported (Lua 371-372): StopTrackingTarget's listeners and StopUpdatingComponent of the keep-target updates.
   */
  DropTarget(hasnexttarget = false): void {
    const oldtarget = this.target;
    if (oldtarget === undefined) {
      return;
    }
    this.SetLastTarget(oldtarget);
    this.target = undefined;
    if (!hasnexttarget) {
      this.inst.PushEvent?.('droppedtarget', { target: oldtarget });
    }
    this.lastwasattackedbytargettime = 0;
  }

  /**
   * combat.lua ShareTarget: up to maxnum living allies within range (world units) that pass fn and take the target
   * through SuggestTarget. The range grows in spring (SpringCombatMod). Without musttags the search finds the "_combat"
   * replica tag addComponent gives every entity with combat (DEFAULT_SHARE_TARGET_MUST_TAGS).
   */
  ShareTarget(
    target: CombatInst,
    range: number,
    fn: CombatShareTargetFn | undefined,
    maxnum: number,
    musttags?: readonly string[],
  ): void {
    // NOTE: true param ignores my own forbidden tags when sharing someone else's aggro
    if (!this.ShouldAggro(target, true) || maxnum <= 0 || this.inst.TheSim === undefined) {
      return;
    }
    const ents = this.inst.TheSim.FindEntities(
      this.inst.getPosition(),
      SpringCombatMod(range),
      musttags ?? DEFAULT_SHARE_TARGET_MUST_TAGS,
    );
    let num_helpers = 0;
    for (const found of ents) {
      // The _combat must tag guarantees the combat component.
      const v = found as CombatInst;
      if (
        v !== this.inst &&
        !(v.components.health?.IsDead() ?? false) &&
        (fn === undefined || fn(v, this.inst)) &&
        v.components.combat!.SuggestTarget(target)
      ) {
        num_helpers += 1;
        if (num_helpers >= maxnum) {
          return;
        }
      }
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
      this.lastwasattackedbytargettime = this.now();
    } else if (this.SuggestTarget(newtarget)) {
      this.lastwasattackedbytargettime = this.now();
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

  /** combat.lua ValidateTarget: keeps a target that is still valid (IsValidTarget is CanTarget here), else drops it. */
  ValidateTarget(): boolean {
    if (this.target === undefined) {
      return false;
    }
    if (this.CanTarget(this.target)) {
      return true;
    }
    this.DropTarget();
    return false;
  }

  /** combat.lua GetGiveUpString: none by default; a prefab assigns its own, as Lua prefabs do. */
  GetGiveUpString: (target: CombatInst | undefined) => string | undefined = () => undefined;

  /**
   * combat.lua GiveUp: a talker says GetGiveUpString's line, then giveuptarget and the target is dropped. Not ported
   * (Lua 523-524): talker:Chatter for a line with a string id, which the talker does not support.
   */
  GiveUp(): void {
    const talker = this.inst.components.talker;
    if (talker !== undefined) {
      const str = this.GetGiveUpString(this.target);
      if (str !== undefined) {
        talker.Say(str);
      }
    }
    this.inst.PushEvent?.('giveuptarget', { target: this.target });
    this.DropTarget();
  }

  /** combat.lua GetBattleCryString: none by default; a prefab assigns its own, as Lua prefabs do. */
  GetBattleCryString: (target: CombatInst | undefined) => string | undefined = () => undefined;

  /** combat.lua ResetBattleCryCooldown. */
  ResetBattleCryCooldown(t = this.now()): void {
    this.nextbattlecrytime = t + (this.battlecryinterval ?? 5) + Math.random() * 3;
  }

  /**
   * combat.lua BattleCry: once the cooldown passes, a talker says GetBattleCryString's cry; an inst that cannot talk
   * taunts when its stategraph has a taunt state and is not busy. Not ported (Lua 551-552): talker:Chatter for a cry
   * with a string id, which the talker does not support.
   */
  BattleCry(): void {
    if (!this.battlecryenabled) {
      return;
    }
    const t = this.now();
    if (this.nextbattlecrytime !== undefined && t <= this.nextbattlecrytime) {
      return;
    }
    this.ResetBattleCryCooldown(t);
    const talker = this.inst.components.talker;
    if (talker !== undefined) {
      const cry = this.GetBattleCryString(this.target);
      if (cry !== undefined) {
        talker.Say(cry, 2);
      }
    } else if (this.inst.sg?.hasState?.('taunt') && !this.inst.sg.hasStateTag('busy')) {
      this.inst.sg.goToStateIfPresent?.('taunt');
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
    return this._laststartattacktime !== undefined && this._laststartattacktime + this.min_attack_period > this.now();
  }
  StartAttack(): void {
    this._laststartattacktime = this.now();
  }
  /** Combat.CancelAttack = ResetCooldown. */
  CancelAttack(): void {
    this._laststartattacktime = undefined;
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

  /**
   * A ranged weapon launches its projectile; the projectile's hit re-enters with `projectile` set. `instancemult`
   * scales this one hit (Lua 1178). Not ported: `stimuli` and the rest of the Lua parameters past `instancemult`.
   */
  DoAttack(
    target: CombatInst | undefined = this.target,
    weapon = this.getWeapon(),
    projectile?: object,
    stimuli?: string,
    instancemult?: number,
  ): boolean {
    if (target === undefined) {
      throw new Error('combat.DoAttack needs a target');
    }
    if (!this.CanHitTarget(target, weapon)) {
      this.inst.PushEvent?.('onmissother', { target, weapon });
      return false;
    }
    // Lua 1141.
    this.inst.PushEvent?.('onattackother', { target, weapon, projectile, stimuli });
    if (weapon && projectile === undefined && weapon.CanRangedAttack()) {
      weapon.LaunchProjectile(this.inst, target);
      return true;
    }
    // Only combat targets take damage; a lit burnable is handled by the weapon's onattack.
    const damage = target.components.combat ? this.CalcDamage(target, weapon) * (instancemult ?? 1) : 0;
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
    this.lastwasattackedtime = this.now();
    const original_damage = damage;
    damage *= this.externaldamagetakenmultipliers.Get();
    const inventory = this.inst.components.inventory;
    if (inventory?.ApplyDamage) {
      damage = inventory.ApplyDamage(damage, attacker, weapon);
    }
    if (damage <= 0 && original_damage > 0) {
      this.PlayHitSounds(weapon);
      this.inst.PushEvent?.('blocked', { attacker, damage, original_damage });
      this.RecordAttackedByTarget(attacker);
      return false;
    }
    // Only positive damage reaches health; it fires ondelta before onhitfn.
    if (damage > 0) {
      health.DoDelta(-damage, false, attacker.hasTag('player') ? 'player' : undefined, false, attacker);
      if (health.IsDead()) {
        attacker.PushEvent?.('killed', { victim: this.inst, attacker });
        this.onkilledbyother?.(this.inst, attacker);
      }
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
    this.RecordAttackedByTarget(attacker);
    return true;
  }

  /** GetAttacked's end: a hit from the target, or from anyone while there is none, stamps lastwasattackedbytargettime. */
  private RecordAttackedByTarget(attacker: object): void {
    if (this.target === undefined || this.target === attacker) {
      this.lastwasattackedbytargettime = this.lastwasattackedtime;
    }
  }
}

/** IsValid for an inst that may not define it: one not yet removed. */
export function isValidInst(inst: CombatInst): boolean {
  return inst.isValid?.() ?? !inst.isRemoved;
}

/** TUNING.SPRING_COMBAT_MOD. */
const SPRING_COMBAT_MOD = 1.33;

/** simutil.lua SpringCombatMod: in spring, combat ranges and counts grow by TUNING.SPRING_COMBAT_MOD. */
export function SpringCombatMod(amount: number): number {
  return peekWorldContent(WorldContentKey.Season)?.season === 'spring' ? amount * SPRING_COMBAT_MOD : amount;
}

function distanceSq(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}
