import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { LuaFn } from './luaFn';
import type { Health, HealthAfflicter } from './health';
import type { Weapon } from './weapon';
import type { DamageReflect } from './damagereflect';
import type { DamageTypeBonus } from './damagetypebonus';
import type { PlanarDamage } from './planardamage';
import type { PlanarEntity } from './planarentity';
import { SourceModifierList } from './sourcemodifierlist';
import { ApplyMult, CalcTotalDamage, CollectSpDamage, type SpDamage } from './spdamageutil';
import { GetTime } from './gameTimeScheduler';
import { hasSoundEvent } from '../../prefab/src/sound';
import { peekWorldContent, WorldContentKey } from '../../signals/src';
import {
  IsEntityDead,
  IsEntityElectricImmune,
  GetArmorImpactSound,
  GetCreatureImpactSound,
  GetObjectImpactSound,
  GetWallImpactSound,
} from './componentutil';
import { CommonHandlers } from '../../stategraphs/src/commonstates';
import { TheSim } from '../../prefab/src/TheSim';
import { DiffAngle } from '../../prefab/src/simutil';

// Not ported (Lua 113): AREA_EXCLUDE_TAGS; area damage (SetAreaDamage, DoAreaAttack) is not ported.
//   local AREA_EXCLUDE_TAGS = { "INLIMBO", "notarget", "noattack", "flight", "invisible", "playerghost" }
const FRAMES = 1 / 30;
/** Lua 189. */
const DEFAULT_SHARE_TARGET_MUST_TAGS = ['_combat'];
// Not ported (Lua 1286): AREAATTACK_MUST_TAGS, for DoAreaAttack.
//   local AREAATTACK_MUST_TAGS = { "_combat" }

// tuning.lua 657-658
export const ELECTRIC_WET_DAMAGE_MULT = 1;
export const ELECTRIC_DAMAGE_MULT = 1.5;

/** An entity combat attacks with, as combat.lua's `weapon`: the equipped item, or a projectile's launcher. */
export interface CombatWeapon {
  readonly prefab?: string;
  readonly nameoverride?: string;
  hasTag(tag: string): boolean;
  readonly components: {
    readonly weapon?: Weapon;
    readonly projectile?: object;
    readonly complexprojectile?: {
      Launch(targetPos: Vector3, attacker: CombatActor): void;
    };
  };
}

export interface CombatInst<HealthComponent extends Pick<Health, 'IsDead' | 'DoDelta'> = Health>
  extends HealthAfflicter {
  readonly prefab?: string;
  /** inst.nameoverride: the death cause GetAttacked names in place of the prefab. */
  readonly nameoverride?: string;
  readonly isRemoved?: boolean;
  /** Ground contact. */
  getPosition(): Vector3;
  getPhysicsRadius(): number;
  /** Transform:GetRotation() in degrees, for the hit arc. */
  readonly rotation?: number;
  hasTag(tag: string): boolean;
  PushEvent?(name: string, data?: unknown): void;
  /** inst:ListenForEvent, for the knockback that ends the hit recovery; the returned function drops the listener. */
  ListenForEvent?(event: string, fn: (inst: object) => void): () => void;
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
  /** inst.entity:IsVisible(): false while inst:Hide() holds; an inst without it is visible. */
  IsVisible?(): boolean;
  /** inst:IsAsleep() gates the retarget task. */
  IsAsleep?(): boolean;
  /** EntityScript:GetWetMultiplier, from 0 (dry) to 1; an inst without it is dry. */
  GetWetMultiplier?(): number;
  /** EntityScript:IsNear(other, distance), in world units, for a keep-target test. */
  IsNear?(other: unknown, distance: number): boolean;
  /** target.entity:IsVisible() for the keep-target test. */
  readonly entity?: { IsVisible(): boolean };
  /** inst:DoPeriodicTask registers the retarget task; absent where the inst cannot schedule. */
  DoPeriodicTask?(period: number, fn: () => void, initialDelay?: number): { Cancel(): void };
  /** inst:DoTaskInTime, for BlankOutAttacks' task and the keep-target update. */
  DoTaskInTime?(delay: number, fn: () => void): { Cancel(): void };
  /** inst:ForceFacePoint, as StartAttack turns to the target. */
  ForceFacePoint?(point: Vector3): void;
  /** inst.override_combat_impact_sound: GetCreatureImpactSound's creature type when no tag names one. */
  readonly override_combat_impact_sound?: string;
  /** inst.HostileToPlayerTest of a shadow or nightmare creature, for CanBeAttacked. */
  HostileToPlayerTest?(player: CombatInst): boolean;
  /** inst.bedazzled: a bedazzled creature counts as aligned with players in CanBeAlly. */
  readonly bedazzled?: boolean;
  /** EntityScript:GetIsWet, for the impact sound; without it the wet tag counts. */
  GetIsWet?(): boolean;
  readonly components: {
    combat?: Combat;
    damagereflect?: DamageReflect;
    /** Makes every attack electric. */
    electricattacks?: object;
    /** damagetypebonus:GetBonus(target), CalcDamage's damage type multiplier. */
    damagetypebonus?: DamageTypeBonus;
    /** Its multiplier of what an attack wears off the weapon. */
    efficientuser?: Pick<import('./efficientuser').EfficientUser, 'GetMultiplier'>;
    /** Dampens the regular damage it takes. */
    planarentity?: Pick<PlanarEntity, 'AbsorbDamage' | 'OnPlanarAttackUndefended'>;
    planardamage?: Pick<PlanarDamage, 'GetDamage'>;
    /** health.minhealth: ShouldAggro skips what cannot be killed. */
    health?: HealthComponent & { readonly minhealth?: number };
    /** sleeper:IsInDeepSleep stops TryRetarget. */
    sleeper?: { IsInDeepSleep(): boolean };
    /** follower:GetLeader, whose player ShouldAggro still aggroes on through an unkillable follower. */
    follower?: { GetLeader(): object | undefined };
    /** sanity: IsValidTarget lets only an inst with sanity target shadows, and a sane one no ghosts. */
    sanity?: { DoDelta(delta: number): void; IsSane?(): boolean; IsCrazy?(): boolean };
    /** talker:Say, for a battle cry the combat's GetBattleCryString words. */
    talker?: { Say(script: string, time?: number): void; Chatter?(strtbl: string, strid: number, time?: number): void };
    inventory?: {
      /** inventory:GetEquippedItem(EQUIPSLOTS.HANDS), which GetWeapon reads. */
      GetEquippedItem?(eslot: 'hand'): CombatWeapon | null;
      /** inventory:DropItem(item, wholestack): the inst that was dropped, one of a stack unless the whole is. */
      DropItem?(item: CombatWeapon, wholestack: boolean): object | undefined;
      /** inventory.ignorecombat: GetAttacked skips ApplyDamage. */
      readonly ignorecombat?: boolean;
      /** inventory:ApplyDamage: equipped armor absorbs its share before health. */
      ApplyDamage?(damage: number, attacker?: CombatActor, weapon?: CombatWeapon): number;
      /** inventory:GiveItem, as the work an attacker does gives it what it works loose. */
      GiveItem?(entity: unknown, source?: { x: number; y: number; z: number }): boolean;
      /** inventory:IsWearingArmor / ArmorHasTag, for the armor impact sound. */
      IsWearingArmor?(): boolean;
      ArmorHasTag?(tag: string): boolean;
    };
  };
}

/** Combat needs only these operations from the actor's health component. */
export type CombatActor = CombatInst<Pick<Health, 'IsDead' | 'DoDelta' | 'IsInvincible'>>;

/** The inst a combat component is added to. */
export type CombatOwner = CombatActor;

export type CombatOnHitFn = LuaFn<[inst: CombatActor, attacker: CombatActor, damage: number, spdamage?: SpDamage]>;
/** combat.lua onhitotherfn(attacker, inst, damage, stimuli, weapon, damageresolved, spdamage). */
export type CombatOnHitOtherFn = LuaFn<
  [
    attacker: CombatActor,
    inst: CombatActor,
    damage: number | undefined,
    stimuli: string | undefined,
    weapon: CombatWeapon | undefined,
    damageresolved: number | undefined,
    spdamage: SpDamage | undefined,
  ]
>;
/** combat.lua customdamagemultfn(inst, target, weapon, multiplier, mount). */
export type CombatCustomDamageMultFn = LuaFn<
  [
    inst: CombatActor,
    target: CombatInst,
    weapon: CombatWeapon | undefined,
    multiplier: number | undefined,
    mount: object | undefined,
  ],
  number | undefined
>;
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

/** One reflect_list entry: who reflected how much back at the attacker. */
interface ReflectEntry {
  readonly inst: CombatInst;
  readonly attacker: CombatActor;
  readonly reflected_dmg: number;
}

// Not ported (Lua 4-22): the replica setters; the project has no combat replica, so attackrange, min_attack_period,
// canattack, target and panic_thresh are plain fields.
// function onattackrange(self, attackrange)
//   self.inst.replica.combat:SetAttackRange(attackrange)
// function onminattackperiod(self, minattackperiod)
//   self.inst.replica.combat:SetMinAttackPeriod(minattackperiod)
// function oncanattack(self, canattack)
//   self.inst.replica.combat:SetCanAttack(canattack)
// function ontarget(self, target)
//   self.inst.replica.combat:SetTarget(target)
// function onpanicthresh(self, panicthresh)
//   self.inst.replica.combat:SetIsPanic(...)

/** Lua 175-178. */
function OnBlankOutOver(inst: CombatOwner, self: Combat): void {
  void inst;
  // Lua 176
  self.blanktask = undefined;
  // Lua 177
  self.canattack = true;
}

/** Lua 246-248. */
function dotryretarget(inst: CombatOwner, self: Combat): void {
  void inst;
  // Lua 247
  self.TryRetarget();
}

/** Lua 941-973. Not ported: spdmg (SpDamageUtil). */
function _CalcReflectedDamage(
  inst: CombatInst | undefined,
  attacker: CombatActor,
  dmg: number,
  weapon: CombatWeapon | undefined,
  stimuli: string | undefined,
  reflect_list: ReflectEntry[],
): number {
  // Lua 942
  if (inst === undefined) {
    // Lua 943
    return 0;
  }
  // Lua 946
  let reflected_dmg = 0;
  // Lua 949
  if (inst.components.damagereflect !== undefined) {
    // Lua 950
    const dmg1 = inst.components.damagereflect.GetReflectedDamage(attacker, dmg, weapon, stimuli);
    // Lua 951
    if (dmg1 > 0) {
      // Lua 952
      reflected_dmg = reflected_dmg + dmg1;
      // Lua 954
      reflect_list.push({ inst, attacker, reflected_dmg: dmg1 });
    }
  }
  // Not ported (Lua 958-970): the target's equipped damagereflect items; no ported equippable reflects damage.
  //   if inst.components.inventory ~= nil then
  //     for k, v in pairs(EQUIPSLOTS) do
  //       local equip = inst.components.inventory:GetEquippedItem(v)
  //       if equip ~= nil and equip.components.damagereflect ~= nil then
  //         ...
  // Lua 972
  return reflected_dmg;
}

/**
 * Lua 24-111: components/combat.lua `Combat`. Ranges are world units: the constructor's 3 DST units and every
 * `SetRange` argument go through `dstUnitsToWorld`, like the positions CalcAttackRangeSq is compared with.
 */
export class Combat {
  readonly inst: CombatOwner;
  nextbattlecrytime?: number;
  battlecryenabled: boolean;
  /** The arc SetHitArc set; without one the inst hits all around. */
  hitarc?: number;
  /** combat.battlecryinterval: ResetBattleCryCooldown's base interval, 5 when unset. */
  battlecryinterval?: number;
  attackrange: number;
  hitrange: number;
  temprange?: number;
  /** combat.temppos: DoAttack's instpos, the point CanHitTarget measures from. */
  temppos?: Vector3;
  defaultdamage: number;
  /** combat.playerdamagepercent: what unarmed damage to a player is multiplied by, 1 when unset. */
  playerdamagepercent?: number;
  /** combat.damagemultiplier: unset (1) unless a prefab sets it. */
  damagemultiplier?: number;
  shouldaggrofn?: CombatTargetTestFn;
  /** SetShouldAvoidAggro: targets to leave alone for now, each counted by how many asked. */
  shouldavoidaggro?: Map<CombatInst, number>;
  /** Read on a target's combat: whether an attacker should aggro on it. */
  shouldavoidaggrofn?: CombatTargetTestFn;
  /** AddNoAggroTag / SetNoAggroTags: tags never targeted unless ShouldAggro ignores them. */
  forbiddenaggrotags?: string[];
  /**
   * combat.lastwasattackedbytargettime: when the current target last hit the inst, or (TryRetarget) when it became the
   * target; 0 once the target is dropped.
   */
  lastwasattackedbytargettime: number;
  readonly externaldamagemultipliers: SourceModifierList;
  readonly externaldamagetakenmultipliers: SourceModifierList;
  min_attack_period: number;
  onhitfn?: CombatOnHitFn;
  /** combat.onhitotherfn: the attacker's callback after one of its blows lands. */
  onhitotherfn?: CombatOnHitOtherFn;
  /** combat.customdamagemultfn: what CalcDamage multiplies the damage by. */
  customdamagemultfn?: CombatCustomDamageMultFn;
  /** combat.laststartattacktime: when StartAttack last ran; read by keep-target tests such as shadowcreature.lua's. */
  laststartattacktime?: number;
  /** combat.lastwasattackedtime: when GetAttacked last ran. */
  lastwasattackedtime: number;
  keeptargetfn?: CombatKeepTargetFn;
  keeptargettimeout: number;
  /**
   * inst:StartUpdatingComponent(self). OnUpdate only acts when keeptargettimeout runs out, so instead of every frame
   * it runs on the frame after that: keepTargetUpdate is that pending task, scheduled at keepTargetUpdateStart.
   */
  private updating = false;
  private keepTargetUpdate?: { Cancel(): void };
  private keepTargetUpdateStart = 0;
  hiteffectsymbol: string;
  canattack: boolean;
  /** combat.lasttargetGUID, as the inst itself: the target DropTarget last dropped while it was valid. */
  lasttargetGUID?: CombatInst;
  target?: CombatInst;
  forcefacing: boolean;
  /** combat.blanktask: BlankOutAttacks' task that lets the inst attack again. */
  blanktask?: { Cancel(): void };
  /** Drops the knockback listener of Lua 102. */
  private readonly stopKnockback?: () => void;
  /** combat.targetfn and retargetperiod: the periodic task that runs TryRetarget. */
  targetfn?: CombatRetargetFn;
  retargetperiod?: number;
  retargettask?: { Cancel(): void };
  cansuggesttargetfn?: CombatTargetTestFn;
  /** combat.hurtsound: SetHurtSound. */
  hurtsound?: string;
  /** combat.noimpactsound: GetImpactSound plays nothing. */
  noimpactsound?: boolean;
  /** Projectiles hit from wherever they are: the weapon's range was checked at launch. */
  ignorehitrange?: boolean;
  ignoredamagereflect?: boolean;
  /** combat.onkilledbyother: GetAttacked calls it when the blow kills the inst. */
  onkilledbyother?: CombatOnKilledByOtherFn;
  lastattacker?: CombatActor;
  /** combat.lastattacktype: "projectile" when GetAttacked's damage came from one; read by the hit states. */
  lastattacktype?: string;
  /** combat.laststimuli: GetAttacked's stimuli; read by the hit states. */
  laststimuli?: string;
  lastdoattacktime?: number;
  /** combat.bonusdamagefn(attacker, target, damage, weapon): damage GetAttacked adds after armor, as bee.lua's allergy. */
  bonusdamagefn?: (
    attacker: CombatOwner,
    target: CombatOwner,
    damage: number,
    weapon: CombatWeapon | undefined,
  ) => number | undefined;
  /** combat.playerstunlock: SetPlayerStunlock's PLAYERSTUNLOCK value, which SGwilson's hit reaction reads. */
  playerstunlock?: number;

  constructor(inst: CombatOwner) {
    // Lua 25
    this.inst = inst;
    // Lua 27
    this.nextbattlecrytime = undefined;
    // Lua 28
    this.battlecryenabled = true;
    // Lua 29
    this.attackrange = dstUnitsToWorld(3);
    // Lua 30
    this.hitrange = dstUnitsToWorld(3);
    // Not ported (Lua 31): areahitrange; SetAreaDamage is not ported.
    //   self.areahitrange = nil
    // Lua 32
    this.hitarc = undefined;
    // Lua 33
    this.temprange = undefined;
    // Not ported (Lua 35): areahitdamagepercent, for area damage.
    //   self.areahitdamagepercent = nil
    // Lua 37
    this.defaultdamage = 0;
    // Lua 53
    this.shouldaggrofn = undefined;
    // Lua 54
    this.shouldavoidaggro = undefined;
    // Lua 55
    this.forbiddenaggrotags = undefined;
    // Lua 56
    this.lastwasattackedbytargettime = 0;
    // Lua 65
    this.externaldamagemultipliers = new SourceModifierList();
    // Lua 66
    this.externaldamagetakenmultipliers = new SourceModifierList();
    // Lua 69
    this.min_attack_period = 4;
    // Lua 70
    this.onhitfn = undefined;
    // Lua 71
    this.onhitotherfn = undefined;
    // Lua 72
    this.laststartattacktime = 0;
    // Lua 73
    this.lastwasattackedtime = 0;
    // Lua 74
    this.keeptargetfn = undefined;
    // Lua 75
    this.keeptargettimeout = 0;
    // Lua 76
    this.hiteffectsymbol = 'marker';
    // Lua 77
    this.canattack = true;
    // Lua 78
    this.lasttargetGUID = undefined;
    // Lua 79
    this.target = undefined;
    // Not ported (Lua 80): panic_thresh, which only the replica's SetIsPanic reads.
    //   self.panic_thresh = nil
    // Lua 81
    this.forcefacing = true;
    // Lua 82
    this.bonusdamagefn = undefined;
    // Lua 85-100: losetargetcallback, transfertargetcallback and allycheckcallback; see StartTrackingTarget.
    // Lua 102
    this.stopKnockback = inst.ListenForEvent?.('knockback', CommonHandlers.ResetHitRecoveryDelay);
  }

  /** Lua 115-118. */
  SetLastTarget(target: CombatInst | undefined): void {
    // Lua 116
    this.lasttargetGUID = target !== undefined && isValidInst(target) ? target : undefined;
    // Not ported (Lua 117): the replica's copy.
    //   self.inst.replica.combat:SetLastTarget(target ~= nil and target:IsValid() and target or nil)
  }

  /** Lua 120-122. */
  SetAttackPeriod(period: number): void {
    // Lua 121
    this.min_attack_period = period;
  }

  /** Lua 124-126. */
  TargetIs(target: CombatInst | undefined): boolean {
    // Lua 125
    return target !== undefined && this.target === target;
  }

  /** Lua 128-130. */
  InCooldown(): boolean {
    // Lua 129
    return this.laststartattacktime !== undefined && this.laststartattacktime + this.min_attack_period > GetTime();
  }

  /** Lua 132-134. */
  GetCooldown(): number {
    // Lua 133
    return this.laststartattacktime !== undefined
      ? Math.max(0, this.min_attack_period - GetTime() + this.laststartattacktime)
      : 0;
  }

  /** Lua 136-138. */
  ResetCooldown(): void {
    // Lua 137
    this.laststartattacktime = undefined;
  }

  /** Lua 140-142. */
  RestartCooldown(): void {
    // Lua 141
    this.laststartattacktime = GetTime();
  }

  /** Lua 144-146. */
  OverrideCooldown(cd: number): void {
    // Lua 145
    this.laststartattacktime = GetTime() - this.min_attack_period + cd;
  }

  /** Lua 148-151. `attack` and `hit` are world units: callers convert DST lengths with dstUnitsToWorld. */
  SetRange(attack: number, hit?: number): void {
    // Lua 149
    this.attackrange = attack;
    // Lua 150
    this.hitrange = hit ?? this.attackrange;
  }

  /** Lua 153-155: the arc in degrees, centred on the inst's facing, that its attacks reach. */
  SetHitArc(arc: number | undefined): void {
    // Lua 154
    this.hitarc = arc;
  }

  /** Lua 157-159. */
  SetPlayerStunlock(stunlock: number): void {
    // Lua 158
    this.playerstunlock = stunlock;
  }

  // /** Lua 161-169. */
  // SetAreaDamage(range: number, percent: number, areahitcheck: unknown): void {
  //   // Lua 162: self.areahitrange = range
  //   // Lua 163: self.areahitcheck = areahitcheck
  //   if (
  //     // Lua 164: self.areahitrange
  //   ) {
  //     // Lua 165: self.areahitdamagepercent = percent or 1
  //   } else {
  //     // Lua 167: self.areahitdamagepercent = nil
  //   }
  // }

  // /** Lua 171-173. */
  // EnableAreaDamage(enable: boolean): void {
  //   // Lua 172: self.areahitdisabled = enable == false
  // }

  /** Lua 180-187. */
  BlankOutAttacks(fortime: number): void {
    // Lua 181
    this.canattack = false;
    // Lua 183
    if (this.blanktask !== undefined) {
      // Lua 184
      this.blanktask.Cancel();
    }
    // Lua 186
    this.blanktask = this.inst.DoTaskInTime?.(fortime, () => OnBlankOutOver(this.inst, this));
  }

  /**
   * Lua 190-220. `range` is world units, as SetRange takes: callers convert the Lua DST range with dstUnitsToWorld, so
   * FindEntities searches SpringCombatMod(range) as it is. Without musttags the search finds the "_combat" replica tag
   * addComponent gives every entity with combat. `target` may be nil, as an "attacked" with no attacker gives it:
   * ShouldAggro refuses it.
   */
  ShareTarget(
    target: CombatInst | undefined,
    range: number,
    fn: CombatShareTargetFn | undefined,
    maxnum: number,
    musttags?: readonly string[],
  ): void {
    // Lua 192: NOTE: true param ignores my own forbidden tags when sharing someone else's aggro
    if (!this.ShouldAggro(target, true)) {
      // Lua 193
      return;
    }
    // Lua 195
    if (maxnum <= 0) {
      // Lua 196
      return;
    }
    // Lua 201-202
    const { x, y, z } = this.inst.getPosition();
    const ents = TheSim.FindEntities(x, y, z, SpringCombatMod(range), musttags ?? DEFAULT_SHARE_TARGET_MUST_TAGS) ?? [];
    // Lua 204
    let num_helpers = 0;
    // Lua 205-219
    for (const found of ents) {
      // The _combat must tag guarantees the combat component.
      const v = found as CombatInst;
      if (
        v !== this.inst &&
        !(v.components.health !== undefined && v.components.health.IsDead()) &&
        (fn === undefined || fn(v, this.inst)) &&
        v.components.combat!.SuggestTarget(target)
      ) {
        num_helpers = num_helpers + 1;
        if (num_helpers >= maxnum) {
          return;
        }
      }
    }
  }

  /** Lua 222-224. */
  SetDefaultDamage(damage: number): void {
    // Lua 223
    this.defaultdamage = damage;
  }

  /** Lua 226-228. */
  SetOnHit(fn: CombatOnHitFn | undefined): void {
    // Lua 227
    this.onhitfn = fn;
  }

  /** Lua 230-232. */
  SetCanSuggestTargetFn(fn: CombatTargetTestFn | undefined): void {
    // Lua 231
    this.cansuggesttargetfn = fn;
  }

  /** Lua 234-240. */
  SuggestTarget(target: CombatInst | undefined): boolean {
    // Lua 235
    if (
      this.target === undefined &&
      target !== undefined &&
      (this.cansuggesttargetfn === undefined || this.cansuggesttargetfn(this.inst, target))
    ) {
      // Lua 237
      this.SetTarget(target);
      // Lua 238
      return true;
    }
    // Lua 240
    return false;
  }

  /** Lua 242-244. */
  SetKeepTargetFunction(fn: CombatKeepTargetFn | undefined): void {
    // Lua 243
    this.keeptargetfn = fn;
  }

  /** Lua 250-273. */
  TryRetarget(): void {
    // Lua 251-255
    if (
      this.targetfn !== undefined &&
      !(this.inst.components.health !== undefined && this.inst.components.health.IsDead()) &&
      !(this.inst.components.sleeper !== undefined && this.inst.components.sleeper.IsInDeepSleep())
    ) {
      // Lua 257
      const result = this.targetfn(this.inst);
      const [newtarget, forcechange] = Array.isArray(result) ? result : [result, undefined];
      // Lua 258
      if (newtarget !== undefined && newtarget !== this.target && !newtarget.hasTag('notarget')) {
        // Lua 260
        if (forcechange) {
          // Lua 261
          this.SetTarget(newtarget);
          // Lua 262
          this.lastwasattackedbytargettime = GetTime();
        } else if (this.target !== undefined && this.target.hasTag('structure') && !newtarget.hasTag('structure')) {
          // Lua 264
          this.SetTarget(newtarget);
          // Lua 265
          this.lastwasattackedbytargettime = GetTime();
        } else {
          // Lua 267
          if (this.SuggestTarget(newtarget)) {
            // Lua 268
            this.lastwasattackedbytargettime = GetTime();
          }
        }
      }
    }
  }

  /** Lua 275-287. */
  SetRetargetFunction(period: number | undefined, fn: CombatRetargetFn | undefined): void {
    // Lua 276
    this.targetfn = fn;
    // Lua 277
    this.retargetperiod = period;
    // Lua 279
    if (this.retargettask !== undefined) {
      // Lua 280
      this.retargettask.Cancel();
      // Lua 281
      this.retargettask = undefined;
    }
    // Lua 284
    if (period !== undefined && fn !== undefined && !this.inst.IsAsleep?.()) {
      // Lua 285
      this.retargettask = this.inst.DoPeriodicTask?.(
        period,
        () => dotryretarget(this.inst, this),
        period * Math.random(),
      );
    }
  }

  /** Lua 289-294. */
  OnEntitySleep(): void {
    // Lua 290
    if (this.retargettask !== undefined) {
      // Lua 291
      this.retargettask.Cancel();
      // Lua 292
      this.retargettask = undefined;
    }
  }

  /** Lua 296-309. */
  OnEntityWake(): void {
    // Lua 297
    if (this.retargettask !== undefined) {
      // Lua 298
      this.retargettask.Cancel();
      // Lua 299
      this.retargettask = undefined;
    }
    // Lua 302
    if (this.retargetperiod !== undefined) {
      // Lua 303
      this.retargettask = this.inst.DoPeriodicTask?.(
        this.retargetperiod,
        () => dotryretarget(this.inst, this),
        this.retargetperiod * Math.random(),
      );
    }
    // Lua 306
    if (this.target !== undefined && this.keeptargetfn !== undefined) {
      // Lua 307
      this.StartUpdatingComponent();
    }
  }

  /** Lua 311-346. `dt` is the time since the update was scheduled. */
  OnUpdate(dt: number): void {
    // Lua 312
    if (this.target === undefined) {
      // Lua 313
      this.StopUpdatingComponent();
      // Lua 314
      return;
    }
    // Lua 317
    if (this.keeptargetfn !== undefined) {
      // Lua 318
      this.keeptargettimeout = this.keeptargettimeout - dt;
      // Lua 319
      if (this.keeptargettimeout < 0) {
        // Lua 320
        if (this.inst.IsAsleep?.() === true) {
          // Lua 321
          this.StopUpdatingComponent();
          // Lua 322
          return;
        }
        // Lua 324
        this.keeptargettimeout = 1;
        // Lua 326
        let drop: boolean;
        // Lua 327
        if (!isValidInst(this.target) || this.target.inlimbo === true) {
          // Lua 328
          drop = true;
        } else {
          // Not ported (Lua 330-333, 335-337): iframeskeepaggro; the project has no combat replica, so no
          // temp_iframes_keep_aggro lets CanBeAttacked pass through a target's iframes.
          //   local iframeskeepaggro_combat = self.target.sg and self.target.sg:HasStateTag("iframeskeepaggro") and self.inst.replica.combat or nil
          //   if iframeskeepaggro_combat then
          //     iframeskeepaggro_combat.temp_iframes_keep_aggro = true
          //   end
          // Lua 334
          drop = !(
            this.target.components.combat !== undefined &&
            this.keeptargetfn(this.inst, this.target) &&
            this.target.components.combat.CanBeAttacked(this.inst)
          );
        }
        // Lua 340
        if (drop) {
          // Lua 341
          this.inst.PushEvent?.('losttarget');
          // Lua 342
          this.DropTarget();
        }
      }
    }
  }

  /** inst:StartUpdatingComponent(self): OnUpdate on the first frame keeptargettimeout has run out. */
  private StartUpdatingComponent(): void {
    this.updating = true;
    this.ScheduleUpdate();
  }

  /** inst:StopUpdatingComponent(self): keeptargettimeout keeps what it had left. */
  private StopUpdatingComponent(): void {
    this.updating = false;
    if (this.keepTargetUpdate !== undefined) {
      this.keepTargetUpdate.Cancel();
      this.keepTargetUpdate = undefined;
      this.keeptargettimeout = this.keeptargettimeout - (GetTime() - this.keepTargetUpdateStart);
    }
  }

  private ScheduleUpdate(): void {
    if (this.keepTargetUpdate !== undefined || this.inst.DoTaskInTime === undefined) {
      return;
    }
    const delay = Math.max(this.keeptargettimeout, 0) + FRAMES;
    this.keepTargetUpdateStart = GetTime();
    this.keepTargetUpdate = this.inst.DoTaskInTime(delay, () => {
      this.keepTargetUpdate = undefined;
      this.OnUpdate(delay);
      if (this.updating) {
        this.ScheduleUpdate();
      }
    });
  }

  /** Lua 348-350. */
  IsRecentTarget(target: CombatInst | undefined): boolean {
    // Lua 349
    return target !== undefined && (target === this.target || target === this.lasttargetGUID);
  }

  // /** Lua 352-359. Not ported: no target's enterlimbo, onremove, transfercombattarget or leaderchanged is tracked. */
  // StartTrackingTarget(target: CombatInst | undefined): void {
  //   if (
  //     // Lua 353: target
  //   ) {
  //     // Lua 354: self.inst:ListenForEvent("enterlimbo", self.losetargetcallback, target)
  //     // Lua 355: self.inst:ListenForEvent("onremove", self.losetargetcallback, target)
  //     // Lua 356: self.inst:ListenForEvent("transfercombattarget", self.transfertargetcallback, target)
  //     // Lua 357: self.inst:ListenForEvent("leaderchanged", self.allycheckcallback, target)
  //   }
  // }

  // /** Lua 361-366. Not ported with StartTrackingTarget. */
  // StopTrackingTarget(target: CombatInst): void {
  //   // Lua 362: self.inst:RemoveEventCallback("leaderchanged", self.allycheckcallback, target)
  //   // Lua 363: self.inst:RemoveEventCallback("transfercombattarget", self.transfertargetcallback, target)
  //   // Lua 364: self.inst:RemoveEventCallback("enterlimbo", self.losetargetcallback, target)
  //   // Lua 365: self.inst:RemoveEventCallback("onremove", self.losetargetcallback, target)
  // }

  /** Lua 368-380. */
  DropTarget(hasnexttarget?: boolean): void {
    // Lua 369
    if (this.target) {
      // Lua 370
      this.SetLastTarget(this.target);
      // Not ported (Lua 371): StartTrackingTarget is not ported.
      //   self:StopTrackingTarget(self.target)
      // Lua 372
      this.StopUpdatingComponent();
      // Lua 373
      const oldtarget = this.target;
      // Lua 374
      this.target = undefined;
      // Lua 375
      if (!hasnexttarget) {
        // Lua 376
        this.inst.PushEvent?.('droppedtarget', { target: oldtarget });
      }
      // Lua 378
      this.lastwasattackedbytargettime = 0;
    }
  }

  /** Lua 386-400. */
  EngageTarget(target: CombatInst | undefined, oldtarget: CombatInst | undefined): void {
    // Lua 387
    if (target) {
      // Lua 388
      oldtarget = this.target ?? oldtarget;
      // Lua 389
      this.target = target;
      // Lua 390
      this.inst.PushEvent?.('newcombattarget', { target, oldtarget });
      // Not ported (Lua 391): StartTrackingTarget is not ported.
      //   self:StartTrackingTarget(target)
      // Lua 392
      if (this.keeptargetfn) {
        // Lua 393
        this.StartUpdatingComponent();
      }
      // Not ported (Lua 395-398): a follower leaving the leader it targets; no ported follower attacks its leader.
      //   local leader = self.inst.components.follower and self.inst.components.follower:GetLeader()
      //   if leader and leader == target and leader.components.leader and not self.inst.components.follower.keepleaderonattacked then
      //     leader.components.leader:RemoveFollower(self.inst)
      //   end
    }
  }

  /** Lua 402-404. */
  SetShouldAggroFn(fn: CombatTargetTestFn | undefined): void {
    // Lua 403
    this.shouldaggrofn = fn;
  }

  /** Lua 406-409. */
  SetShouldAvoidAggro(target: CombatInst): void {
    // Lua 407
    this.shouldavoidaggro = this.shouldavoidaggro ?? new Map();
    // Lua 408
    this.shouldavoidaggro.set(target, (this.shouldavoidaggro.get(target) ?? 0) + 1);
  }

  /** Lua 411-422. */
  RemoveShouldAvoidAggro(target: CombatInst): void {
    // Lua 412
    if (this.shouldavoidaggro === undefined) {
      // Lua 413
      return;
    }
    // Lua 415
    this.shouldavoidaggro.set(target, (this.shouldavoidaggro.get(target) ?? 1) - 1);
    // Lua 416
    if (this.shouldavoidaggro.get(target) === 0) {
      // Lua 417
      this.shouldavoidaggro.delete(target);
    }
    // Lua 419
    if (this.shouldavoidaggro.size === 0) {
      // Lua 420
      this.shouldavoidaggro = undefined;
    }
  }

  /** Lua 424-450. */
  ShouldAggro(target: CombatInst | undefined, ignore_forbidden?: boolean): boolean {
    // Lua 425-428
    if (
      target !== undefined &&
      (this.shouldaggrofn === undefined || this.shouldaggrofn(this.inst, target)) &&
      (this.shouldavoidaggro === undefined || !this.shouldavoidaggro.has(target)) &&
      (target.components.combat === undefined ||
        target.components.combat.shouldavoidaggrofn === undefined ||
        target.components.combat.shouldavoidaggrofn(this.inst, target))
    ) {
      // Lua 430
      if (!ignore_forbidden && this.forbiddenaggrotags !== undefined) {
        // Lua 431-435
        for (const tag of this.forbiddenaggrotags) {
          if (target.hasTag(tag)) {
            return false;
          }
        }
      }
      // Lua 437
      if (target.hasTag('stealth')) {
        // Lua 438
        return false;
      }
      // Lua 440
      if (
        target.components.health !== undefined &&
        (target.components.health.minhealth ?? 0) > 0 &&
        !target.hasTag('hostile')
      ) {
        // Lua 441
        const leader: { hasTag?(tag: string): boolean } = target.components.follower?.GetLeader() ?? target;
        // Lua 442: target.isplayer, the player tag player_common.lua's players carry.
        if (leader.hasTag?.('player') !== true) {
          // Lua 444: An npc should not aggro on things that cannot be killed (unless hostile).
          return false;
        }
      }
      // Lua 447
      return true;
    }
    // Lua 449
    return false;
  }

  /** Lua 452-455. */
  AddNoAggroTag(tag: string): void {
    // Lua 453
    this.forbiddenaggrotags = this.forbiddenaggrotags ?? [];
    // Lua 454
    this.forbiddenaggrotags.push(tag);
  }

  /** Lua 457-465. */
  RemoveNoAggroTag(tag: string): void {
    // Lua 458
    if (this.forbiddenaggrotags === undefined) {
      // Lua 459
      return;
    }
    // Lua 461
    const index = this.forbiddenaggrotags.indexOf(tag);
    if (index !== -1) {
      this.forbiddenaggrotags.splice(index, 1);
    }
    // Lua 462
    if (this.forbiddenaggrotags[0] === undefined) {
      // Lua 463
      this.forbiddenaggrotags = undefined;
    }
  }

  /** Lua 467-469: an array of tags, as the Lua ipairs table. */
  SetNoAggroTags(tags: string[] | undefined): void {
    // Lua 468
    this.forbiddenaggrotags = tags;
  }

  /** Lua 471-480. */
  SetTarget(target: CombatInst | undefined): void {
    // Lua 472-474: target.isplayer is the player tag.
    if (
      target !== this.target &&
      (target === undefined || (this.IsValidTarget(target) && this.ShouldAggro(target))) &&
      !(target && target.hasTag('player') && target.sg && target.sg.hasStateTag('hiding'))
    ) {
      // Lua 476
      const oldtarget = this.target;
      // Lua 477
      this.DropTarget(target !== undefined);
      // Lua 478
      this.EngageTarget(target, oldtarget);
    }
  }

  /**
   * Lua 482-484: `self.inst.replica.combat:IsValidTarget(target)`. The project has no combat replica, so
   * combat_replica.lua 292-308 runs here.
   */
  IsValidTarget(target: CombatInst | undefined): target is CombatInst {
    // combat_replica.lua 293-297
    if (target === undefined || target === this.inst || !(isValidInst(target) && target.IsVisible?.() !== false)) {
      return false;
    }
    // combat_replica.lua 299
    const weapon = this.GetWeapon();
    // combat_replica.lua 300-308. Not ported: PVP (TheNet:GetPVPEnabled() is false, as on a server without it, so a
    // player never targets a player) and the height test against _attackrange.
    return (
      this.CanExtinguishTarget(target, weapon) ||
      this.CanLightTarget(target, weapon) ||
      (target.components.combat !== undefined &&
        !IsEntityDead(target, true) &&
        !target.hasTag('spawnprotection') &&
        !(target.hasTag('shadow') && this.inst.components.sanity === undefined && !this.inst.hasTag('crazy')) &&
        !(
          target.hasTag('playerghost') &&
          (this.inst.components.sanity === undefined || this.inst.components.sanity.IsSane?.() !== false) &&
          !this.inst.hasTag('crazy')
        ) &&
        !(this.inst.hasTag('player') && target.hasTag('player') && !weapon?.hasTag('propweapon')))
    );
  }

  /** Lua 486-494. */
  ValidateTarget(): boolean {
    // Lua 487
    if (this.target) {
      // Lua 488
      if (this.IsValidTarget(this.target)) {
        // Lua 489
        return true;
      } else {
        // Lua 491
        this.DropTarget();
      }
    }
    // Lua 494
    return false;
  }

  // /** Lua 496-513. Not ported: the debug string; the project has no debug entity panel. */
  // GetDebugString(): string {
  //   // Lua 497-512: target, damage, dist/range, cooldown, retarget, can attack and can be attacked
  // }

  /** Lua 515-517. */
  GetGiveUpString(target: CombatInst | undefined): string | undefined {
    void target;
    // Lua 516
    return undefined;
  }

  /** Lua 519-533. */
  GiveUp(): void {
    // Lua 520
    if (this.inst.components.talker !== undefined) {
      // Lua 521
      const str = this.GetGiveUpString(this.target);
      // Lua 522
      if (str !== undefined) {
        // Not ported (Lua 523-524): talker:Chatter for a line with a string id; GetGiveUpString returns no id.
        //   if strid ~= nil then
        //     self.inst.components.talker:Chatter(str, strid)
        // Lua 526
        this.inst.components.talker.Say(str);
      }
    }
    // Lua 531
    this.inst.PushEvent?.('giveuptarget', { target: this.target });
    // Lua 532
    this.DropTarget();
  }

  /** Lua 535-537. */
  GetBattleCryString(target: CombatInst | undefined): readonly [cry?: string, strid?: number] {
    void target;
    // Lua 536
    return [];
  }

  /** Lua 539-541. */
  ResetBattleCryCooldown(t?: number): void {
    // Lua 540
    this.nextbattlecrytime = (t ?? GetTime()) + (this.battlecryinterval ?? 5) + Math.random() * 3;
  }

  /** Lua 543-562. */
  BattleCry(): void {
    // Lua 544
    if (this.battlecryenabled) {
      // Lua 545
      const t = GetTime();
      // Lua 546
      if (this.nextbattlecrytime === undefined || t > this.nextbattlecrytime) {
        // Lua 547
        this.ResetBattleCryCooldown(t);
        // Lua 548
        if (this.inst.components.talker !== undefined) {
          // Lua 549
          const [cry, strid] = this.GetBattleCryString(this.target);
          // Lua 550
          if (cry !== undefined) {
            // Lua 551
            if (strid !== undefined) {
              // Lua 552
              this.inst.components.talker.Chatter?.(cry, strid, 2);
            } else {
              // Lua 554
              this.inst.components.talker.Say(cry, 2);
            }
          }
        } else if (this.inst.sg?.hasState?.('taunt') && !this.inst.sg.hasStateTag('busy')) {
          // Lua 558
          this.inst.sg.goToStateIfPresent?.('taunt');
        }
      }
    }
  }

  /** Lua 564-566. */
  SetHurtSound(sound: string | undefined): void {
    // Lua 565
    this.hurtsound = sound;
  }

  /** Lua 568-713. */
  GetAttacked(
    attacker: CombatActor | undefined,
    damage: number | undefined,
    weapon?: CombatWeapon,
    stimuli?: string,
    spdamage?: SpDamage,
  ): boolean {
    const health = this.inst.components.health;
    // Lua 569
    if (health && health.IsDead()) {
      // Lua 570
      return true;
    }
    // Lua 572
    this.lastwasattackedtime = GetTime();
    // Lua 578
    let blocked = false;
    // Not ported (Lua 579): redirectdamagefn; no ported prefab redirects its damage, so damageredirecttarget is nil.
    //   local damageredirecttarget = self.redirectdamagefn ~= nil and self.redirectdamagefn(self.inst, attacker, damage, weapon, stimuli, spdamage) or nil
    // Lua 580
    let damageresolved = 0;
    // Lua 581
    const original_damage = damage;
    // Lua 583
    this.lastattacker = attacker;
    // Lua 587-591
    if (
      (damage ?? 0) > 0 &&
      weapon &&
      (weapon.components.projectile !== undefined || weapon.components.weapon?.projectile !== undefined)
    ) {
      // Lua 593
      this.lastattacktype = 'projectile';
    } else {
      // Lua 595
      this.lastattacktype = undefined;
    }
    // Lua 597
    this.laststimuli = stimuli;
    // Not ported (Lua 599-604): ShouldRecoil; SetRequiresToughCombat and SetShouldRecoilFn are not ported, so nothing
    // recoils.
    //   recoil, damage = self:ShouldRecoil(attacker, weapon, damage)
    //   if recoil then
    //     blocked = true
    //   end
    // Lua 606
    if (health !== undefined && damage !== undefined) {
      // Not ported (Lua 607-610): attackdodger; no ported prefab dodges.
      //   if self.inst.components.attackdodger ~= nil and self.inst.components.attackdodger:CanDodge(attacker) then
      //     self.inst.components.attackdodger:Dodge(attacker)
      //     damage, spdamage = 0, nil
      //   end
      const inventory = this.inst.components.inventory;
      // Lua 612
      if (inventory && !inventory.ignorecombat) {
        // Lua 613. Not ported: `and not self.inst.components.inventory:EquipHasSpDefenseForType("planar")`; no ported
        // equipment has planardefense, so nothing worn defends against it.
        if (attacker?.components.planarentity !== undefined) {
          // Lua 614
          attacker.components.planarentity.OnPlanarAttackUndefended(this.inst);
        }
        // Lua 616. spdamage goes through unchanged: no ported equipment has planardefense.
        if (inventory.ApplyDamage) {
          damage = inventory.ApplyDamage(damage, attacker, weapon);
        }
      }
      // Not ported (Lua 618-624): rideable saddles; no ported mount.
      //   if self.inst.components.rideable ~= nil then
      //     local saddle = self.inst.components.rideable.saddle
      //     ...
      // Lua 626
      const damagetypemult = 1;
      // Not ported (Lua 627-632): damagetyperesist and the condition damage-taken multipliers; neither is ported.
      //   if self.inst.components.damagetyperesist ~= nil then
      //     damagetypemult = damagetypemult * self.inst.components.damagetyperesist:GetResist(attacker, weapon)
      //   end
      //   if self.conditionexternaldamagetakenmultipliers ~= nil then
      //     damage = damagetypemult * self:ApplyConditionExternalDamageTakenMultiplier(damage, attacker, weapon)
      //   end
      // Lua 633
      damage = damage * damagetypemult * this.externaldamagetakenmultipliers.Get();
      // Lua 634
      if ((damage > 0 || spdamage !== undefined) && !health.IsInvincible()) {
        // Lua 635
        if (damage > 0) {
          //Bonus damage only applies after unabsorbed damage gets through your armor
          // Lua 637-639
          const bonusdamagefn = attacker?.components.combat?.bonusdamagefn;
          if (attacker !== undefined && bonusdamagefn !== undefined) {
            damage = damage + damagetypemult * (bonusdamagefn(attacker, this.inst, damage, weapon) ?? 0);
          }
          // Lua 641-643
          if (this.inst.components.planarentity !== undefined) {
            [damage, spdamage] = this.inst.components.planarentity.AbsorbDamage(damage, attacker, weapon, spdamage);
          }
        }
        // Lua 646-649. ApplySpDefense changes nothing without a planardefense.
        damage = damage + damagetypemult * CalcTotalDamage(spdamage);
        // Lua 651
        const cause = attacker === this.inst ? weapon : attacker;
        // Lua 653
        const delta = health.DoDelta(
          -damage,
          undefined,
          cause !== undefined ? (cause.nameoverride ?? cause.prefab) : 'NIL',
          undefined,
          cause,
        );
        // Lua 654
        damageresolved = -delta;
        // Lua 655
        if (health.IsDead()) {
          // Lua 656
          if (attacker !== undefined) {
            // Lua 657
            attacker.PushEvent?.('killed', { victim: this.inst, attacker });
          }
          // Lua 659
          if (this.onkilledbyother !== undefined) {
            // Lua 660
            this.onkilledbyother(this.inst, attacker!);
          }
        }
      } else {
        // Lua 664
        blocked = true;
      }
    }
    // Not ported (Lua 668-674): redirect_combat; damageredirecttarget is always nil (Lua 579).
    // Lua 676
    if (this.inst.SoundEmitter !== undefined && !this.inst.inlimbo) {
      // Lua 677
      const hitsound = this.GetImpactSound(this.inst, weapon);
      // Lua 678: FMOD plays nothing for an event the sound project lacks.
      if (hitsound !== undefined && hasSoundEvent(hitsound)) {
        // Lua 679
        this.inst.SoundEmitter.PlaySound(hitsound);
      }
      // Lua 681-685: damageredirecttarget is always nil.
      if (this.hurtsound !== undefined) {
        // Lua 686
        this.inst.SoundEmitter.PlaySound(this.hurtsound);
      }
    }
    // Lua 690
    if (!blocked) {
      // Lua 691
      this.inst.PushEvent?.('attacked', {
        attacker,
        damage,
        damageresolved,
        original_damage,
        weapon,
        stimuli,
        spdamage,
        noimpactsound: this.noimpactsound,
      });
      // Lua 693
      if (this.onhitfn !== undefined) {
        // Lua 694
        this.onhitfn(this.inst, attacker!, damage!, spdamage);
      }
      // Lua 697
      if (attacker !== undefined) {
        // Lua 698
        attacker.PushEvent?.('onhitother', {
          target: this.inst,
          damage,
          damageresolved,
          stimuli,
          spdamage,
          weapon,
        });
        // Lua 699-701. Not ported: damageredirecttarget, the last argument; no callback reads it.
        attacker.components.combat?.onhitotherfn?.(
          attacker,
          this.inst,
          damage,
          stimuli,
          weapon,
          damageresolved,
          spdamage,
        );
      }
    } else {
      // Lua 705
      this.inst.PushEvent?.('blocked', { attacker, damage, spdamage, original_damage });
    }
    // Lua 708
    if (this.target === undefined || this.target === attacker) {
      // Lua 709
      this.lastwasattackedbytargettime = this.lastwasattackedtime;
    }
    // Lua 712
    return !blocked;
  }

  /** Lua 715-736. Its name may be one the sound project lacks, which then plays nothing. */
  GetImpactSound(target: CombatActor | undefined, weapon: CombatWeapon | undefined): string | undefined {
    // Lua 716
    if (target === undefined || this.noimpactsound) {
      // Lua 717
      return undefined;
    }
    // Lua 720
    const weaponmod = weapon !== undefined && weapon.hasTag('sharp') ? 'sharp' : 'dull';
    // Lua 721
    const tgtinv = target.components.inventory;
    // Lua 722
    if (tgtinv?.ArmorHasTag && tgtinv.IsWearingArmor?.()) {
      // Lua 723
      const armor_impact_sound = GetArmorImpactSound({ ArmorHasTag: tag => tgtinv.ArmorHasTag!(tag) }, weaponmod);
      // Lua 724
      if (armor_impact_sound !== undefined) {
        // Lua 725
        return armor_impact_sound;
      }
    }
    // Lua 729
    if (target.hasTag('wall')) {
      // Lua 730
      return GetWallImpactSound(target, weaponmod);
    } else if (target.hasTag('object')) {
      // Lua 732
      return GetObjectImpactSound(target, weaponmod);
    } else {
      // Lua 734
      return GetCreatureImpactSound(target, weaponmod);
    }
  }

  /** Lua 738-743. */
  StartAttack(): void {
    // Lua 739
    if (this.forcefacing && this.target !== undefined && isValidInst(this.target)) {
      // Lua 740
      this.inst.ForceFacePoint?.(this.target.getPosition());
    }
    // Lua 742
    this.RestartCooldown();
  }

  // Lua 745: Combat.CancelAttack = Combat.ResetCooldown
  CancelAttack(): void {
    this.ResetCooldown();
  }

  /**
   * Lua 747-749: `self.inst.replica.combat:CanTarget(target)`. The project has no combat replica, so
   * combat_replica.lua 311-324 runs here.
   */
  CanTarget(target: CombatInst): boolean {
    // Not ported (combat_replica.lua 312-314, 324): the rider's peaceful mount; no rider is ported.
    // combat_replica.lua 316-323. Not ported: _ispanic (panic_thresh) and temp_iframes_keep_aggro, which only the
    // keep-target update sets.
    return (
      this.IsValidTarget(target) &&
      !(target.hasTag('INLIMBO') || target.hasTag('notarget') || target.hasTag('debugnoattack')) &&
      !target.hasTag('invisible') &&
      (target.components.combat === undefined || target.components.combat.CanBeAttacked(this.inst))
    );
  }

  /** Lua 751-753. */
  HasTarget(): boolean {
    // Lua 752
    return this.target !== undefined;
  }

  /** Lua 755-770. */
  CanAttack(target: CombatInst | undefined): boolean {
    // Lua 756
    if (!this.IsValidTarget(target)) {
      // Lua 757: return false, true
      return false;
    }
    // Lua 760-769: V2C: this is 3D distsq
    return (
      this.canattack &&
      !this.InCooldown() &&
      (this.inst.sg === undefined || !this.inst.sg.hasStateTag('busy') || this.inst.sg.hasStateTag('hit')) &&
      (!!this.ignorehitrange ||
        target.getPosition().distanceToSquared(this.inst.getPosition()) <= this.CalcAttackRangeSq(target))
    );
  }

  // /** Lua 772-802. Not ported: locomotor does not run the ATTACK arrival test. */
  // LocomotorCanAttack(reached_dest: boolean, target: CombatInst): [boolean, boolean, boolean] {
  //   // Lua 773-774: if not self:IsValidTarget(target) then return false, true, false end
  //   // Lua 777: local attackrangesq = self:CalcAttackRangeSq(target)
  //   // Lua 779-780: reached_dest = reached_dest or (self.ignorehitrange or distsq(target:GetPosition(), self.inst:GetPosition()) <= attackrangesq)
  //   // Lua 782-786: local valid = self.canattack and (self.inst.sg == nil or not busy or hit)
  //   // Lua 788: if attackrangesq > 4 and self.inst.isplayer then
  //   //   Units: 4 is a squared distance; write dstUnitsToWorld(2) ** 2.
  //   //   Lua 789-797: a melee player stops short of a void between it and a target on valid ground
  //   // Lua 801: return reached_dest, not valid, self:InCooldown()
  // }

  /** Lua 804-818. */
  TryAttack(target?: CombatInst): boolean {
    // Lua 805
    target = target ?? this.target;
    // Lua 807
    const is_attacking = this.inst.sg?.hasStateTag('attack') ?? false;
    // Lua 808
    if (is_attacking) {
      // Lua 809
      return true;
    }
    // Lua 812
    if (this.CanAttack(target)) {
      // Lua 813
      this.inst.PushEvent?.('doattack', { target });
      // Lua 814
      return true;
    }
    // Lua 817
    return false;
  }

  /** Lua 820-826. */
  ForceAttack(): boolean | undefined {
    // Lua 821-822
    if (this.target && this.TryAttack()) {
      return true;
    } else {
      // Lua 824
      this.inst.PushEvent?.('doattack');
      return undefined;
    }
  }

  /** Lua 828-840. */
  GetWeapon(): CombatWeapon | undefined {
    const inventory = this.inst.components.inventory;
    // Lua 829
    if (inventory !== undefined) {
      // Lua 830
      const item = inventory.GetEquippedItem?.('hand') ?? undefined;
      // Lua 831-838. Not ported: the rider test (no rider is ported, so a weapon is never refused while riding).
      return item !== undefined && item.components.weapon !== undefined ? item : undefined;
    }
    // Lua 840
    return undefined;
  }

  /** Lua 842-844. */
  GetLastAttackedTime(): number {
    // Lua 843
    return this.lastwasattackedtime;
  }

  /** Lua 846-939. */
  CalcDamage(
    target: CombatInst,
    weapon: CombatWeapon | undefined,
    multiplier?: number,
  ): readonly [damage: number, spdamage: SpDamage | undefined] {
    // Lua 847
    if (target.hasTag('alwaysblock')) {
      // Lua 848
      return [0, undefined];
    }
    // Lua 851
    let basedamage: number;
    // Lua 852
    const basemultiplier = this.damagemultiplier;
    // Lua 853
    const externaldamagemultipliers = this.externaldamagemultipliers;
    // Lua 854
    let damagetypemult = 1;
    // Lua 861
    let spdamage: SpDamage | undefined;
    // Not ported (Lua 855): damagebonus; no ported prefab sets it.
    //   local bonus = self.damagebonus
    // Lua 856: CanApplyPlayerDamageMod(target); isplayer is the player tag. With a weapon it is 1 (Lua 867).
    const playermultiplier =
      weapon === undefined && (target.hasTag('player') || target.hasTag('player_damagescale'))
        ? (this.playerdamagepercent ?? 1)
        : 1;
    // Not ported (Lua 857): pvp_damagemod; players do not fight each other here.
    //   local pvpmultiplier = playermultiplier and self.inst.isplayer and self.pvp_damagemod or 1
    // Lua 864
    if (weapon !== undefined) {
      // Lua 866
      basedamage = weapon.components.weapon!.GetDamage(this.inst, target);
      spdamage = weapon.components.weapon!.GetSpDamage?.(target);
      // Lua 869
      if (this.inst.components.damagetypebonus !== undefined) {
        // Lua 870
        damagetypemult = this.inst.components.damagetypebonus.GetBonus(target);
      }
      // Lua 874
      spdamage = CollectSpDamage(this.inst, spdamage);
    } else {
      // Lua 876
      basedamage = this.defaultdamage;
      // Not ported (Lua 879-904): riding, whose mount and saddle supply the damage; no rider is ported.
      //   if self.inst.components.rider ~= nil and self.inst.components.rider:IsRiding() then
      //     mount = self.inst.components.rider:GetMount()
      //     ...
      // Lua 906
      if (this.inst.components.damagetypebonus !== undefined) {
        // Lua 907
        damagetypemult = this.inst.components.damagetypebonus.GetBonus(target);
      }
      // Lua 909
      spdamage = CollectSpDamage(this.inst, spdamage);
    }
    // Lua 913-921. The mount is undefined: no rider is ported.
    const damage =
      (basedamage ?? 0) *
      (basemultiplier ?? 1) *
      externaldamagemultipliers.Get() *
      damagetypemult *
      (multiplier ?? 1) *
      playermultiplier *
      (this.customdamagemultfn?.(this.inst, target, weapon, multiplier, undefined) ?? 1);
    // Lua 923-936: playermultiplier is left out. Not ported: customspdamagemultfn; no ported prefab sets it.
    if (spdamage !== undefined && damagetypemult !== 1) {
      spdamage = ApplyMult(spdamage, damagetypemult);
    }
    // Lua 938
    return [damage, spdamage];
  }

  /** Lua 975-987. Not ported: spdmg (SpDamageUtil). */
  CalcReflectedDamage(
    targ: CombatInst,
    dmg: number,
    weapon: CombatWeapon | undefined,
    stimuli: string | undefined,
    reflect_list: ReflectEntry[],
  ): number {
    // Lua 976
    if (this.ignoredamagereflect) {
      // Lua 977
      return 0;
    }
    // Not ported (Lua 980-984): a riding target's mount and saddle; no rider is ported.
    //   if targ.components.rider ~= nil and targ.components.rider:IsRiding() then
    //     ...
    // Lua 986
    return _CalcReflectedDamage(targ, this.inst, dmg, weapon, stimuli, reflect_list);
  }

  /** Lua 989-995. */
  GetAttackRange(): number {
    // Lua 990
    const weapon = this.GetWeapon();
    // Lua 991-994
    const weaponrange = weapon?.components.weapon?.attackrange;
    return weaponrange !== undefined ? Math.max(0, this.attackrange + weaponrange) : this.attackrange;
  }

  /** Lua 997-1000. */
  CalcAttackRangeSq(target?: CombatInst): number {
    // Lua 998
    const range = (target ?? this.target)!.getPhysicsRadius() + this.GetAttackRange();
    // Lua 999
    return range * range;
  }

  /** Lua 1002-1005. */
  GetHitRange(): number {
    // Lua 1003
    const weapon = this.GetWeapon();
    // Lua 1004
    const weaponrange = weapon?.components.weapon?.hitrange;
    return this.temprange ?? (weaponrange !== undefined ? this.hitrange + weaponrange : this.hitrange);
  }

  /** Lua 1007-1010. */
  CalcHitRangeSq(target?: CombatInst): number {
    // Lua 1008
    const range = (target ?? this.target)!.getPhysicsRadius() + this.GetHitRange();
    // Lua 1009
    return range * range;
  }

  /** Lua 1012-1017. */
  CanExtinguishTarget(target: CombatInst, weapon: CombatWeapon | undefined): boolean {
    // Lua 1013
    const burnable = (target.components as { burnable?: { IsSmoldering(): boolean; IsBurning(): boolean } }).burnable;
    // Lua 1014-1016
    return (
      burnable !== undefined &&
      (burnable.IsSmoldering() || burnable.IsBurning()) &&
      ((weapon !== undefined && weapon.hasTag('extinguisher')) || this.inst.hasTag('extinguisher'))
    );
  }

  /** Lua 1019-1031. */
  CanLightTarget(target: CombatInst, weapon: CombatWeapon | undefined): boolean {
    const burnable = (target.components as { burnable?: { canlight: boolean; IsBurning(): boolean } }).burnable;
    // Lua 1020-1025
    return (
      weapon !== undefined &&
      weapon.hasTag('rangedlighter') &&
      burnable !== undefined &&
      burnable.canlight &&
      !burnable.IsBurning() &&
      !target.hasTag('burnt')
    );
  }

  /** Lua 1034-1088. */
  CanHitTarget(target: CombatInst | undefined, weapon: CombatWeapon | undefined): boolean {
    // Lua 1035-1045
    if (
      isValidInst(this.inst) &&
      target !== undefined &&
      isValidInst(target) &&
      !target.hasTag('INLIMBO') &&
      (this.CanExtinguishTarget(target, weapon) ||
        this.CanLightTarget(target, weapon) ||
        (target.components.combat !== undefined && target.components.combat.CanBeAttacked(this.inst)))
    ) {
      // Lua 1047
      if (this.ignorehitrange) {
        // Lua 1048
        return true;
      }
      // Lua 1051-1057
      const targetpos = target.getPosition();
      const pos = this.temppos ?? this.inst.getPosition();
      // Lua 1059-1062
      const dsq3d = targetpos.distanceToSquared(pos);
      // Lua 1064
      if (dsq3d <= this.CalcHitRangeSq(target)) {
        const dx = targetpos.x - pos.x;
        const dz = targetpos.z - pos.z;
        // Lua 1090
        if (this.hitarc === undefined || (dx === 0 && dz === 0)) {
          return true;
        }
        // Lua 1093-1095
        const rot = this.inst.rotation ?? 0;
        const rot1 = (Math.atan2(-dz, dx) * 180) / Math.PI;
        if (DiffAngle(rot, rot1) * 2 <= this.hitarc) {
          return true;
        }
      }
      // Not ported (Lua 1076-1085): a thrown weapon's own hit distance; no weapon with a projectile component is ported.
      //   if weapon and weapon.components.projectile then
      //     ...
      //     return dsq3d <= range * range
      //   end
    }
    // Lua 1087
    return false;
  }

  /** Lua 1090-1093. */
  ClearAttackTemps(): void {
    // Lua 1091
    this.temppos = undefined;
    // Lua 1092
    this.temprange = undefined;
  }

  /** Lua 1095-1217. `projectile` is the projectile entity whose hit re-enters DoAttack. */
  DoAttack(
    targ?: CombatInst,
    weapon?: CombatWeapon,
    projectile?: object,
    stimuli?: string,
    instancemult?: number,
    instrangeoverride?: number,
    instpos?: Vector3,
  ): void {
    // Lua 1096
    if (instrangeoverride) {
      // Lua 1097
      this.temprange = instrangeoverride;
    }
    // Lua 1099
    if (instpos) {
      // Lua 1100
      this.temppos = instpos;
    }
    // Lua 1102
    if (targ === undefined) {
      // Lua 1103
      targ = this.target;
    }
    // Lua 1105
    if (weapon === undefined) {
      // Lua 1106
      weapon = this.GetWeapon();
    }
    // Lua 1108
    if (stimuli === undefined) {
      // Lua 1134-1141
      const weapon_cmp = weapon?.components.weapon;
      if (weapon_cmp !== undefined) {
        stimuli = weapon_cmp.overridestimulifn?.(weapon!, this.inst, targ);
        if (stimuli === undefined && weapon_cmp.stimuli === 'electric') {
          stimuli = 'electric';
        }
      }
      // Lua 1142-1144
      if (stimuli === undefined && this.inst.components.electricattacks !== undefined) {
        stimuli = 'electric';
      }
    }
    // Lua 1122. Not ported: AOEarc, for area damage.
    if (!this.CanHitTarget(targ, weapon)) {
      // Lua 1123
      this.inst.PushEvent?.('onmissother', { target: targ, weapon });
      // Not ported (Lua 1124-1126): area damage.
      //   if self.areahitrange ~= nil and not self.areahitdisabled then
      //     self:DoAreaAttack(projectile or self.inst, self.areahitrange, weapon, self.areahitcheck, stimuli, AREA_EXCLUDE_TAGS)
      //   end
      // Lua 1127
      this.ClearAttackTemps();
      // Lua 1128
      return;
    }
    // CanHitTarget took a target.
    targ = targ!;
    // Not ported (Lua 1131-1139): the target's ShouldRecoil; nothing recoils (see GetAttacked).
    //   if targ.components.combat then
    //     local recoil, damage = targ.components.combat:ShouldRecoil(self.inst, weapon)
    //     ...
    // Lua 1141
    this.inst.PushEvent?.('onattackother', { target: targ, weapon, projectile, stimuli });
    // Lua 1143
    if (weapon !== undefined && projectile === undefined) {
      // Not ported (Lua 1144-1151): a thrown weapon with projectile; none is ported.
      //   if weapon.components.projectile ~= nil then
      //     ...
      // Lua 1152. Not ported: ismeleeweapon; no ported complexprojectile weapon sets it.
      if (weapon.components.complexprojectile !== undefined) {
        // Lua 1153
        const projectile = this.inst.components.inventory?.DropItem?.(weapon, false) as CombatWeapon | undefined;
        // Lua 1154
        if (projectile !== undefined) {
          // Lua 1155
          projectile.components.complexprojectile!.Launch(targ.getPosition(), this.inst);
        }
        // Lua 1157
        this.ClearAttackTemps();
        // Lua 1158
        return;
      }
      // Lua 1160
      if (weapon.components.weapon!.CanRangedAttack()) {
        // Lua 1161
        weapon.components.weapon!.LaunchProjectile(this.inst, targ);
        // Lua 1162
        this.ClearAttackTemps();
        // Lua 1163
        return;
      }
    }
    // Lua 1167
    let reflected_dmg = 0;
    // Lua 1169
    const reflect_list: ReflectEntry[] = [];
    // Lua 1170
    if (targ.components.combat !== undefined) {
      // Lua 1171
      let mult = 1;
      // Lua 1196
      const weapon_cmp = weapon?.components.weapon;
      // Lua 1198-1203
      if ((stimuli === 'electric' || weapon_cmp?.stimuli === 'electric') && !IsEntityElectricImmune(targ)) {
        // Lua 1205-1208
        const electric_damage_mult = weapon_cmp?.electric_damage_mult ?? ELECTRIC_DAMAGE_MULT;
        const electric_wet_damage_mult = weapon_cmp?.electric_wet_damage_mult ?? ELECTRIC_WET_DAMAGE_MULT;
        mult = electric_damage_mult + electric_wet_damage_mult * (targ.GetWetMultiplier?.() ?? 0);
      }
      // Lua 1187
      const [basedmg, spdmg] = this.CalcDamage(targ, weapon, mult);
      // Lua 1188
      const dmg = basedmg * (instancemult ?? 1);
      // Lua 1190
      if (projectile === undefined) {
        // Lua 1191
        reflected_dmg = this.CalcReflectedDamage(targ, dmg, weapon, stimuli, reflect_list);
      }
      // Lua 1193
      targ.components.combat.GetAttacked(this.inst, dmg, weapon, stimuli, spdmg);
    } else if (projectile === undefined) {
      // Lua 1195
      reflected_dmg = this.CalcReflectedDamage(targ, 0, weapon, stimuli, reflect_list);
    }
    // Lua 1198
    if (weapon !== undefined) {
      // Lua 1199
      weapon.components.weapon!.OnAttack(this.inst, targ, projectile);
    }
    // Not ported (Lua 1202-1204): area damage.
    //   if self.areahitrange ~= nil and not self.areahitdisabled then
    //     self:DoAreaAttack(targ, self.areahitrange, weapon, self.areahitcheck, stimuli, AREA_EXCLUDE_TAGS)
    //   end
    // Lua 1205
    this.ClearAttackTemps();
    // Lua 1206
    this.lastdoattacktime = GetTime();
    // Lua 1209
    if (reflected_dmg > 0 && this.inst.components.health !== undefined && !this.inst.components.health.IsDead()) {
      // Lua 1210
      this.GetAttacked(targ as CombatActor, reflected_dmg, undefined, undefined);
      // Lua 1211-1215
      for (const v of reflect_list) {
        if (isValidInst(v.inst)) {
          v.inst.PushEvent?.('onreflectdamage', v);
        }
      }
    }
  }

  // /** Lua 1219-1221. Not ported: no ported prefab requires tough combat. */
  // SetRequiresToughCombat(tough: boolean): void {
  //   // Lua 1220: self.tough = tough
  // }

  // /** Lua 1223-1225. Not ported: no ported prefab recoils attacks. */
  // SetShouldRecoilFn(fn: unknown): void {
  //   // Lua 1224: self.shouldrecoilfn = fn
  // }

  // /** Lua 1227-1246. Not ported with SetRequiresToughCombat and SetShouldRecoilFn. */
  // ShouldRecoil(attacker: CombatActor, weapon: CombatWeapon | undefined, damage: number): [boolean, number | undefined] {
  //   // Lua 1228-1236: self.shouldrecoilfn's answer
  //   // Lua 1238-1243: a tough target recoils an attacker without toughfighter or a tough-fighting weapon
  //   // Lua 1245: return false, damage
  // }

  // /** Lua 1248-1252. Not ported: no ported prefab adds a condition damage-taken multiplier. */
  // AddConditionExternalDamageTakenMultiplier(fn: unknown): void {
  //   // Lua 1249: self.conditionexternaldamagetakenmultipliers = self.conditionexternaldamagetakenmultipliers or {}
  //   // Lua 1250: self:RemoveConditionExternalDamageTakenMultiplier(fn)
  //   // Lua 1251: table.insert(self.conditionexternaldamagetakenmultipliers, fn)
  // }

  // /** Lua 1254-1258. */
  // RemoveConditionExternalDamageTakenMultiplier(fn: unknown): void {
  //   // Lua 1255-1257: table.removearrayvalue(self.conditionexternaldamagetakenmultipliers, fn)
  // }

  // /** Lua 1260-1268. */
  // ApplyConditionExternalDamageTakenMultiplier(damage: number, attacker: CombatActor, weapon: CombatWeapon | undefined): number {
  //   // Lua 1261-1267: damage times each condition fn's multiplier
  // }

  // /** Lua 1271-1284. Not ported: no ported caller asks for the damage reflect. */
  // GetDamageReflect(target: CombatInst, damage: number, weapon: CombatWeapon | undefined, stimuli: string | undefined): void {
  //   // Lua 1272-1279: a riding target's mount's damagereflect:OnAttacked
  //   // Lua 1281-1283: target.components.damagereflect:OnAttacked(self.inst, damage, weapon, stimuli)
  // }

  // /** Lua 1287-1315. Not ported: area damage. */
  // DoAreaAttack(target, range, weapon, validfn, stimuli, excludetags, onlyontarget): number {
  //   // Lua 1300: local ents = TheSim:FindEntities(x, y, z, range, AREAATTACK_MUST_TAGS, excludetags)
  //   //   Units: range (FindEntities argument 4) is in DST units; write dstUnitsToWorld(range).
  //   // Lua 1288-1314: onareaattackother, CalcDamage(ent, weapon, self.areahitdamagepercent) and GetAttacked per hit
  // }

  /**
   * Lua 1317-1319: `self.inst.replica.combat:CanBeAlly(guy)`. The project has no combat replica, so
   * combat_replica.lua 326-376 runs here; `isplayer` is the player tag.
   */
  CanBeAlly(guy: CombatInst): boolean {
    // combat_replica.lua 327-329
    if (guy.hasTag('alwayshostile')) {
      return false;
    }
    // combat_replica.lua 331-333
    if (guy === this.inst) {
      return true; // It's me.
    }
    // combat_replica.lua 335-339
    const follower = this.inst.components.follower;
    const myleader = follower && follower.GetLeader();
    if (myleader && guy === myleader) {
      return true; // It's my leader.
    }
    // combat_replica.lua 341-345
    const guy_follower = guy.components.follower;
    const theirleader = guy_follower && guy_follower.GetLeader();
    if (this.inst === theirleader) {
      return true; // It's my follower.
    }
    // combat_replica.lua 347-349
    if (myleader && myleader === theirleader) {
      return true; // Same leader we should be friends.
    }
    // combat_replica.lua 351-356: are we player aligned?
    if (
      this.inst.hasTag('player') ||
      this.inst.bedazzled ||
      (myleader && (hasTag(myleader, 'player') || hasInventoryItem(myleader))) ||
      ['player_aligned', 'domesticated', 'saltlicker_salted'].some(tag => this.inst.hasTag(tag))
    ) {
      // combat_replica.lua 357-362
      if (guy.bedazzled || guy.hasTag('companion') || (theirleader && hasInventoryItem(theirleader))) {
        return true; // Consider it aligned to all players.
      }
      // combat_replica.lua 364-372: TheNet:GetPVPEnabled() is false.
      if (guy.hasTag('player') || (theirleader && hasTag(theirleader, 'player'))) {
        return true; // They're aligned to another player.
      }
      if (['player_aligned', 'domesticated', 'saltlicker_salted'].some(tag => guy.hasTag(tag))) {
        return true; // No current leader, but still considered aligned to players.
      }
    }
    // combat_replica.lua 375
    return false;
  }

  /** Lua 1321-1323: `self.inst.replica.combat:IsAlly(guy)`, combat_replica.lua 378-384 here. */
  IsAlly(guy: CombatInst): boolean {
    if (!this.CanBeAlly(guy)) {
      return false;
    }
    const guy_combat = guy.components.combat;
    return guy_combat === undefined || guy_combat.target !== this.inst;
  }

  // /** Lua 1326-1328. */
  // TargetHasFriendlyLeader(target: CombatInst): boolean {
  //   // Lua 1327: return self.inst.replica.combat:TargetHasFriendlyLeader(target)
  // }

  /**
   * Lua 1330-1332: `self.inst.replica.combat:CanBeAttacked(attacker)`. The project has no combat replica, so
   * combat_replica.lua 412-492 runs here.
   */
  CanBeAttacked(attacker?: {
    hasTag(tag: string): boolean;
    readonly components?: { combat?: Pick<Combat, 'GetWeapon'>; sanity?: { IsCrazy?(): boolean } };
  }): boolean {
    // combat_replica.lua 413-420. Not ported: temp_iframes_keep_aggro, which only the keep-target update sets.
    if (
      this.inst.hasTag('playerghost') ||
      this.inst.hasTag('flight') ||
      this.inst.hasTag('noattack') ||
      this.inst.hasTag('invisible')
    ) {
      // Can't be attacked by anyone
      return false;
    }
    // combat_replica.lua 424
    if (attacker !== undefined) {
      // combat_replica.lua 426: attacker.isplayer is the player tag.
      if (attacker.hasTag('player') && this.inst.hasTag('noplayertarget')) {
        // Can't be attacked by players
        return false;
      } else if (attacker !== this.inst && this.inst.hasTag('player')) {
        // combat_replica.lua 431-440: PVP check (TheNet:GetPVPEnabled() is false); friendly fire with props.
        if (attacker.hasTag('player')) {
          const weapon = attacker.components?.combat?.GetWeapon();
          if (weapon === undefined || !weapon.hasTag('propweapon')) {
            return false;
          }
        }
        // Not ported (combat_replica.lua 441-455): a player's follower attacking another player; no followers ported.
      }
      // combat_replica.lua 458-463
      if (attacker.components?.sanity?.IsCrazy?.() || attacker.hasTag('crazy')) {
        // Insane attacker can pretty much attack anything
        return true;
      }
    }
    // combat_replica.lua 465-488
    if (
      (this.inst.hasTag('shadowcreature') || this.inst.hasTag('nightmarecreature')) &&
      (this.target === undefined ||
        // See if we're targeting someone else, but not actually hostile to them
        (attacker !== undefined &&
          this.target !== attacker &&
          this.inst.HostileToPlayerTest !== undefined &&
          !this.inst.HostileToPlayerTest(this.target))) &&
      // Allow AOE damage on stationary shadows like Unseen Hands
      (attacker !== undefined || this.inst.hasTag('locomotor'))
    ) {
      // Not insane attacker cannot attack shadow creatures (unless shadow creature is targeting attacker, or targeting
      // someone else, and attacker is below 50% sanity to help out)
      return false;
    }
    // combat_replica.lua 491: Passed all checks, can be attacked by anyone
    return true;
  }

  /** Lua 1334-1347. */
  OnRemoveFromEntity(): void {
    // Not ported (Lua 1335-1337): StartTrackingTarget is not ported.
    //   if self.target ~= nil then
    //     self:StopTrackingTarget(self.target)
    //   end
    // Lua 1338
    if (this.blanktask !== undefined) {
      // Lua 1339
      this.blanktask.Cancel();
      // Lua 1340
      this.blanktask = undefined;
    }
    // Lua 1342
    if (this.retargettask !== undefined) {
      // Lua 1343
      this.retargettask.Cancel();
      // Lua 1344
      this.retargettask = undefined;
    }
    // Lua 1346
    this.stopKnockback?.();
  }

  // /** Lua 85. Not ported with StartTrackingTarget. */
  // losetargetcallback(): void {
  //   // Lua 85: self:DropTarget()
  // }

  // /** Lua 86-95. Not ported with StartTrackingTarget. */
  // transfertargetcallback(target: CombatInst, newtarget: CombatInst | undefined): void {
  //   // Lua 87-94: SetTarget(newtarget) when it can be targeted, else DropTarget
  // }

  // /** Lua 96-100. Not ported with StartTrackingTarget. */
  // allycheckcallback(target: CombatInst): void {
  //   // Lua 97-99: if self:CanBeAlly(target) then self:DropTarget() end
  // }
}

/** A leader's HasTag, for a leader typed as an object. */
function hasTag(inst: object, tag: string): boolean {
  return (inst as { hasTag?(tag: string): boolean }).hasTag?.(tag) === true;
}
/** `inst.replica.inventoryitem`: the leader is an item, such as an eyebone or a spider whistle. */
function hasInventoryItem(inst: object): boolean {
  return (inst as { components?: { inventoryitem?: object } }).components?.inventoryitem !== undefined;
}

/** IsValid for an inst that may not define it: one not yet removed. */
export function isValidInst(inst: { isValid?(): boolean; readonly isRemoved?: boolean }): boolean {
  return inst.isValid?.() ?? !inst.isRemoved;
}

/** TUNING.SPRING_COMBAT_MOD. */
const SPRING_COMBAT_MOD = 1.33;

/** simutil.lua SpringCombatMod: in spring, combat ranges and counts grow by TUNING.SPRING_COMBAT_MOD. */
export function SpringCombatMod(amount: number): number {
  return peekWorldContent(WorldContentKey.Season)?.season === 'spring' ? amount * SPRING_COMBAT_MOD : amount;
}
