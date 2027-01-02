import { CanEntityBecomeCorpse } from './componentutil';
import type { LuaFn } from './luaFn';
import { SourceModifierList } from './sourcemodifierlist';
import {
  batch,
  createMemo,
  createSignal,
  readonlySignal,
  type Memo,
  type ReadonlySignal,
  type Signal,
} from '../../signals/src';
import { GetTime, scheduler } from '../../signals/src/gameTimeScheduler';

export interface HealthSaveData {
  health: number;
  maxhealth: number;
  penalty?: number;
}

/** Lua saves may omit maxhealth; setpieces may supply percent instead of health. */
export interface HealthLoadData {
  health?: number;
  maxhealth?: number;
  percent?: number;
  penalty?: number;
  invincible?: boolean;
}

function finite(value: number, name: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be finite`);
  }
  return value;
}

function maximum(value: number): number {
  if (finite(value, 'maxhealth') <= 0) {
    throw new RangeError('maxhealth must be positive');
  }
  return value;
}

function clamp(value: number, maxhealth: number): number {
  return Math.max(0, Math.min(value, maxhealth));
}

export interface HealthInst {
  readonly components?: object;
  hasTag?(tag: string): boolean;
  PushEvent?(name: string, data: unknown): void;
  readonly sg?: { hasState?(name: string): boolean; hasStateTag(tag: string): boolean };
  readonly is_teleporting?: boolean;
  /** The entity's task, cancelled with it: what stands in for StartUpdatingComponent while taking fire damage. */
  DoTaskInTime?(time: number, fn: () => void): { Cancel(): void };
  readonly prefab?: string;
}

/** What a creature that leaves a corpse has; CanEntityBecomeCorpse has found its stategraph. */
interface DyingInst {
  readonly sg: { goToState(name: 'corpse'): void };
  IsAsleep(): boolean;
  ListenForEvent(event: 'entitysleep', fn: (inst: DyingInst) => void): void;
  PushEventImmediate(event: 'forcecorpsereplace'): void;
}

/** Lua 561-564. Go instantly to corpse state. */
function OnCorpsingEntitySleep(inst: DyingInst): void {
  inst.sg.goToState('corpse');
  inst.PushEventImmediate('forcecorpsereplace');
}

/** What DoFireDamage names as the cause: the doer's nameoverride or prefab. */
export interface FireDamageDoer extends HealthAfflicter {
  readonly nameoverride?: string;
  readonly prefab?: string;
}

/** health.lua FIRE_TIMEOUT: fire damage stops counting this long after the last DoFireDamage. */
const FIRE_TIMEOUT = 0.5;
/** tuning.lua PLANTMOB_FIRE_DAMAGE_SCALE: plant creatures burn faster. */
export const PLANTMOB_FIRE_DAMAGE_SCALE = 1.25;
/** tuning.lua MAX_FIRE_DAMAGE_PER_SECOND. */
export const MAX_FIRE_DAMAGE_PER_SECOND = 120;
/** One simulation frame: OnUpdate sees the timeout passed on the first frame after it. */
const FRAMES = 1 / 30;

/** One source of AddRegenSource, with the listener that drops it when a source entity is removed. */
interface RegenSource {
  readonly tasks: Map<string, { cancel: () => void; amount: number; period: number }>;
  readonly onremove?: () => void;
}

/** A source entity, whose removal ends its regen. */
type RegenSourceInst = { ListenForEvent?(name: 'onremove', fn: () => void): () => void };

export interface HealthAfflicter {
  hasTag(tag: string): boolean;
  /** EntityScript:IsValid; afflicters without it are treated as valid. */
  IsValid?(): boolean;
}

/** tuning.lua MAXIMUM_HEALTH_PENALTY. */
export const MAXIMUM_HEALTH_PENALTY = 0.75;

/** health.lua state; current and maximum health are signals so presentation can derive from them. */
export class Health {
  private readonly maximumState: Signal<number>;
  private readonly currentState: Signal<number>;
  /** Read-only views of maxhealth / currenthealth. */
  readonly maximum: ReadonlySignal<number>;
  readonly current: ReadonlySignal<number>;
  readonly percent: Memo<number>;
  private readonly penaltyState = createSignal(0);
  readonly maxWithPenalty: Memo<number>;
  invincible = false;
  /** SetAbsorptionAmountFromPlayer; added to absorb only for player afflicters. */
  playerabsorb = 0;
  absorb = 0;
  /** Lua 91: the share of damage each source takes off, added up. */
  readonly externalabsorbmodifiers = new SourceModifierList(0, (a, b) => a + b);
  /** Healing action capability; Lua still allows repair and other direct DoDelta calls when false. */
  canheal = true;
  /** health.disable_penalty: SetPenalty does nothing. */
  disable_penalty = false;
  nofadeout = false;
  /** Lua 95: the seconds after death the default fade and a corpse state's erode wait; nil means 2. */
  destroytime?: number;
  // Not ported (Lua 28-34): the replica's SetIsTakingFireDamage / SetIsTakingFireDamageLow; there is no client replica.
  // local function ontakingfiredamage(self, takingfiredamage) ... end
  // local function ontakingfiredamagelow(self, takingfiredamagelow) ... end
  takingfiredamage = false;
  takingfiredamagetime = 0;
  takingfiredamagelow?: boolean;
  takingfiredamagestarttime?: number;
  lastfiredamagetime?: number;
  fire_damage_scale = 1;
  /** health.lua externalfiredamagemultipliers: a factor of GetFireDamageScale (the fumarole salve buff sets 0). */
  readonly externalfiredamagemultipliers = new SourceModifierList();
  fire_timestart = 1;
  firedamageinlastsecond = 0;
  firedamagecaptimer = 0;
  /** propagator.lua reads it: nil counts as vulnerable. */
  vulnerabletoheatdamage?: boolean;
  /** The pending OnUpdate check while takingfiredamage. */
  private fireUpdateTask?: { Cancel(): void };
  ondelta?: LuaFn<
    [
      inst: HealthInst,
      oldPercent: number,
      newPercent: number,
      overtime?: boolean,
      cause?: string,
      afflicter?: HealthAfflicter,
      amount?: number,
    ]
  >;
  readonly inst: HealthInst;
  /** health.lua self.regen: the amount, period and periodic task of StartRegen. */
  regen?: { amount: number; period: number; task?: () => void };
  /** health.lua self.regensources: each source's periodic tasks by key. */
  private regensources?: Map<object, RegenSource>;

  constructor(inst: HealthInst, maxhealth = 100) {
    this.inst = inst;
    this.maximumState = createSignal(maximum(maxhealth));
    this.currentState = createSignal(this.maximumState.value);
    this.maximum = readonlySignal(this.maximumState);
    this.current = readonlySignal(this.currentState);
    this.percent = createMemo(() => this.currentState.get() / this.maximumState.get());
    this.maxWithPenalty = createMemo(() => this.maximumState.get() * (1 - this.penaltyState.get()));
  }

  get maxhealth(): number {
    return this.maximumState.value;
  }
  get currenthealth(): number {
    return this.currentState.value;
  }
  get penalty(): number {
    return this.penaltyState.value;
  }

  SetInvincible(value: boolean): void {
    this.invincible = value;
    this.inst.PushEvent?.('invincibletoggle', { invincible: value });
  }
  IsInvincible(): boolean {
    return this.invincible || (this.inst.sg?.hasStateTag('temp_invincible') ?? false);
  }
  SetPenalty(penalty: number): void {
    // Lua 461
    if (!this.disable_penalty) {
      // Lua 463: penalty should never be less than 0% or ever above 75%.
      this.penaltyState.set(Math.max(0, Math.min(finite(penalty, 'penalty'), MAXIMUM_HEALTH_PENALTY)));
    }
  }
  DeltaPenalty(delta: number): void {
    this.SetPenalty(this.penalty + finite(delta, 'penalty delta'));
    this.ForceUpdateHUD(false);
  }
  GetMaxWithPenalty(): number {
    return this.maxhealth * (1 - this.penalty);
  }
  GetPercentWithPenalty(): number {
    return this.currenthealth / this.GetMaxWithPenalty();
  }
  ForceUpdateHUD(overtime?: boolean): void {
    this.DoDelta(0, overtime, undefined, true, undefined, true);
  }

  /** As in Lua, configuring maximum health also fills the health bar. */
  SetMaxHealth(amount: number): void {
    const value = maximum(amount);
    batch(() => {
      this.maximumState.set(value);
      this.currentState.set(value);
    });
    this.ForceUpdateHUD(true);
  }

  /** health.causeofdeath: the afflicter of the hit that first took health to zero. Not saved, as in Lua. */
  causeofdeath?: HealthAfflicter;
  /** health.is_corpsing: the death leaves a corpse prefab (CanEntityBecomeCorpse), so the entity does not fade. */
  is_corpsing?: boolean;
  private deathFade?: () => void;

  /** Health:SetVal's default corpse fade, using the host's presentation for ErodeAway. */
  SetDeathFade(fade: () => void): void {
    this.deathFade = fade;
  }
  /**
   * health.murdersound: what the MURDER action and the incinerator play for this creature, or a function of
   * (inst, doer) that returns it.
   */
  murdersound?: string | LuaFn<[inst: HealthInst, doer: unknown], string>;

  /** Lua sets the field directly, without clamping, events or ondelta. */
  SetCurrentHealth(amount: number): void {
    this.currentState.set(finite(amount, 'health'));
  }

  /** Lua 440-442. */
  SetAbsorptionAmount(amount: number): void {
    this.absorb = finite(amount, 'absorb');
  }

  SetAbsorptionAmountFromPlayer(amount: number): void {
    this.playerabsorb = finite(amount, 'playerabsorb');
  }

  /** health.lua self.minhealth: SetVal never takes health below it. */
  minhealth = 0;

  /**
   * Lua 623: what takes a delta in this entity's place, before invincibility and absorption. Any result but nil
   * and false, 0 included, means it did.
   */
  redirect?: LuaFn<
    [
      inst: HealthInst,
      amount: number,
      overtime?: boolean,
      cause?: string,
      ignore_invincible?: boolean,
      afflicter?: HealthAfflicter,
      ignore_absorb?: boolean,
    ],
    number | boolean | undefined
  >;

  /** Lua 509-511. */
  SetMinHealth(amount: number): void {
    // Lua 510
    this.minhealth = amount;
  }

  /** Lua 556-559. */
  CanFadeOut(): boolean {
    // Intentional lack of IsValid().
    return !this.nofadeout && !this.is_corpsing;
  }

  SetVal(value: number, cause?: string, afflicter?: HealthAfflicter): void {
    const old = this.currentState.value;
    // Lua 567-568
    const max_health = this.GetMaxWithPenalty();
    const min_health = Math.min(this.minhealth, max_health);
    // Not ported (Lua 570): PushEvent("pre_health_setval"); nothing listens to it.
    // Lua 572-581
    const val = clamp(finite(value, 'health'), max_health);
    if (val <= min_health) {
      this.currentState.set(min_health);
      this.inst.PushEvent?.('minhealth', { cause, afflicter });
    } else {
      this.currentState.set(val);
    }
    // health.lua pushes "death" when health first reaches zero.
    if (old > 0 && this.currentState.value <= 0) {
      this.causeofdeath = afflicter;
      const is_corpsing = CanEntityBecomeCorpse(this.inst) || undefined;
      this.inst.PushEvent?.('death', { cause, afflicter, corpsing: is_corpsing });
      this.is_corpsing = is_corpsing;
      if (this.CanFadeOut()) {
        this.deathFade?.();
      } else if (this.is_corpsing) {
        const inst = this.inst as unknown as DyingInst;
        if (inst.IsAsleep()) {
          OnCorpsingEntitySleep(inst);
        } else {
          inst.ListenForEvent('entitysleep', OnCorpsingEntitySleep);
        }
      }
    }
  }

  /** health.lua Kill: all the remaining health as an absorbed-free delta; maxdamagetakenperhit is not ported. */
  Kill(): void {
    if (this.currentState.value > 0) {
      this.DoDelta(-this.currentState.value, undefined, undefined, undefined, undefined, true);
    }
  }

  /** Positive amounts heal; negative amounts damage after absorption. Returns the applied delta, as in Lua. */
  GetFireDamageScale(): number {
    // Lua 191
    const components = this.inst.components as
      | { burnable?: Pick<import('./burnable').Burnable, 'GetControlledBurn'> }
      | undefined;
    return (
      this.fire_damage_scale *
      this.externalfiredamagemultipliers.Get() *
      (components?.burnable?.GetControlledBurn()?.damage ?? 1)
    );
  }

  DoFireDamage(amount: number, doer?: FireDamageDoer, instant?: boolean): void {
    //V2C: "not instant" generally means that we are burning or being set on fire at the same time
    const mult = this.GetFireDamageScale();
    if (!this.IsInvincible() && (!instant || mult > 0)) {
      const time = GetTime();
      if (!this.takingfiredamage) {
        this.takingfiredamage = true;
        this.takingfiredamagestarttime = time;
        if ((this.fire_timestart > 1 && !instant) || mult <= 0) {
          this.takingfiredamagelow = true;
        }
        this.StartUpdatingComponent();
        this.inst.PushEvent?.('startfiredamage', { low: this.takingfiredamagelow });
        // Not ported (Lua 207): ProfileStatsAdd("onfire"), a profiling counter.
      }

      this.lastfiredamagetime = time;

      if ((instant || time - this.takingfiredamagestarttime! > this.fire_timestart) && amount > 0) {
        if (mult > 0) {
          if (this.takingfiredamagelow) {
            this.takingfiredamagelow = undefined;
            this.inst.PushEvent?.('changefiredamage', { low: false });
          }

          //We're going to take damage at this point, so make sure it's not over the cap/second
          if (this.firedamagecaptimer <= time) {
            this.firedamageinlastsecond = 0;
            this.firedamagecaptimer = time + 1;
          }

          if (this.firedamageinlastsecond + amount > MAX_FIRE_DAMAGE_PER_SECOND) {
            amount = MAX_FIRE_DAMAGE_PER_SECOND - this.firedamageinlastsecond;
          }

          this.DoDelta(
            -amount * mult,
            false,
            doer !== undefined ? (doer.nameoverride ?? doer.prefab) : 'fire',
            undefined,
            doer,
          );
          this.inst.PushEvent?.('firedamage', undefined);

          this.firedamageinlastsecond = this.firedamageinlastsecond + amount;
        } else if (!this.takingfiredamagelow) {
          this.takingfiredamagelow = true;
          this.inst.PushEvent?.('changefiredamage', { low: true });
        }
      }
    }
  }

  OnUpdate(_dt?: number): void {
    const time = GetTime();

    if (time - this.lastfiredamagetime! > FIRE_TIMEOUT) {
      this.takingfiredamage = false;
      if (this.takingfiredamagelow) {
        this.takingfiredamagelow = undefined;
      }
      this.StopUpdatingComponent();
      this.inst.PushEvent?.('stopfiredamage', undefined);
      // Not ported (Lua 251): ProfileStatsAdd("fireout").
    } else {
      this.ScheduleFireUpdate(this.lastfiredamagetime! + FIRE_TIMEOUT + FRAMES - time);
    }
  }

  /**
   * inst:StartUpdatingComponent(self). OnUpdate only acts once FIRE_TIMEOUT has passed since the last fire damage, so
   * instead of every frame it runs on the first frame after that, and again whenever more damage moved the time on.
   */
  private StartUpdatingComponent(): void {
    this.ScheduleFireUpdate(FIRE_TIMEOUT + FRAMES);
  }

  private StopUpdatingComponent(): void {
    this.fireUpdateTask?.Cancel();
    this.fireUpdateTask = undefined;
  }

  private ScheduleFireUpdate(delay: number): void {
    this.StopUpdatingComponent();
    if (this.inst.DoTaskInTime !== undefined) {
      this.fireUpdateTask = this.inst.DoTaskInTime(delay, () => this.OnUpdate());
    } else {
      const cancel = scheduler.schedule(delay, () => this.OnUpdate());
      this.fireUpdateTask = { Cancel: cancel };
    }
  }

  DoDelta(
    amount: number,
    overtime?: boolean,
    cause?: string,
    ignoreInvincible = false,
    afflicter?: HealthAfflicter,
    ignoreAbsorb = false,
  ): number {
    finite(amount, 'amount');
    // Lua 623-624: 0 is true in Lua.
    const redirected = this.redirect?.(this.inst, amount, overtime, cause, ignoreInvincible, afflicter, ignoreAbsorb);
    if (redirected !== undefined && redirected !== false) {
      return 0;
    }
    if (!ignoreInvincible && (this.IsInvincible() || this.inst.is_teleporting)) {
      return 0;
    }
    const oldPercent = this.GetPercent();
    if (amount < 0 && !ignoreAbsorb) {
      const absorb =
        this.playerabsorb !== 0 && afflicter?.hasTag('player') ? this.playerabsorb + this.absorb : this.absorb;
      amount *= Math.max(0, Math.min(1, 1 - absorb)) * Math.max(1 - this.externalabsorbmodifiers.Get(), 0);
    }
    this.SetVal(this.currentState.value + amount, cause, afflicter);
    this.inst.PushEvent?.('healthdelta', {
      oldpercent: oldPercent,
      newpercent: this.GetPercent(),
      overtime,
      cause,
      afflicter,
      amount,
    });
    this.ondelta?.(this.inst, oldPercent, this.GetPercent(), overtime, cause, afflicter, amount);
    return amount;
  }

  GetPercent(): number {
    return this.currenthealth / this.maxhealth;
  }

  SetPercent(percent: number, overtime?: boolean, cause?: string): void {
    this.SetVal(Math.max(0, Math.min(finite(percent, 'percent'), 1)) * this.maximumState.value, cause);
    this.DoDelta(0, overtime, cause, true, undefined, true);
  }

  /** health.lua StartRegen: DoDelta(amount, true, "regen") every `period` seconds while not dead. */
  StartRegen(amount: number, period: number, interruptcurrentregen?: boolean): void {
    if (interruptcurrentregen !== false) {
      this.StopRegen();
    }
    const regen = (this.regen ??= { amount, period });
    regen.amount = finite(amount, 'regen amount');
    regen.period = finite(period, 'regen period');
    if (regen.task) {
      return;
    }
    const tick = () => {
      regen.task = scheduler.schedule(regen.period, tick);
      if (!this.IsDead()) {
        this.DoDelta(regen.amount, true, 'regen');
      }
    };
    regen.task = scheduler.schedule(regen.period, tick);
  }

  StopRegen(): void {
    this.regen?.task?.();
    this.regen = undefined;
  }

  /** The periodic task of DoRegenFromSource, Lua 347-351. */
  private startRegenTask(amount: number, period: number, key: string): () => void {
    let cancel: () => void;
    const tick = () => {
      cancel = scheduler.schedule(period, tick);
      // Lua 348-349
      if (!this.IsDead()) {
        this.DoDelta(amount, true, `regen_${key}`);
      }
    };
    cancel = scheduler.schedule(period, tick);
    return () => cancel();
  }

  /** Lua 353-405. */
  AddRegenSource(source: object, amount: number, period: number, key = 'key'): void {
    // Lua 356-360
    this.regensources ??= new Map();
    const src_params = this.regensources.get(source);
    // Lua 362-383
    if (src_params === undefined) {
      this.regensources.set(source, {
        tasks: new Map([[key, { cancel: this.startRegenTask(amount, period, key), amount, period }]]),
        onremove: (source as RegenSourceInst).ListenForEvent?.('onremove', () => this.RemoveRegenSource(source)),
      });
      return;
    }
    // Lua 385-404
    const data = src_params.tasks.get(key);
    if (data === undefined || data.amount !== amount || data.period !== period) {
      data?.cancel();
      src_params.tasks.set(key, { cancel: this.startRegenTask(amount, period, key), amount, period });
    }
  }

  /** Lua 407-438. Key is optional if you want to remove the entire source. */
  RemoveRegenSource(source: object, key?: string): void {
    // Lua 408-411
    const src_params = this.regensources?.get(source);
    if (src_params === undefined) {
      return;
    }
    // Lua 413-421
    if (key !== undefined) {
      src_params.tasks.get(key)?.cancel();
      src_params.tasks.delete(key);
      if (src_params.tasks.size > 0) {
        return; // This source still has other keys.
      }
    }
    // Lua 425-437
    src_params.onremove?.();
    for (const { cancel } of src_params.tasks.values()) {
      cancel();
    }
    this.regensources!.delete(source);
    if (this.regensources!.size === 0) {
      this.regensources = undefined;
    }
  }

  IsDead(): boolean {
    return this.currentState.value <= 0;
  }
  IsHurt(): boolean {
    return this.currentState.value < this.GetMaxWithPenalty();
  }

  /** Always include the maximum so this component can restore without prefab metadata. */
  OnSave(): HealthSaveData {
    return {
      health: this.currentState.value,
      maxhealth: this.maximumState.value,
      ...(this.penalty > 0 ? { penalty: this.penalty } : {}),
    };
  }

  OnLoad(saved: HealthLoadData | { current: number; maximum: number }): void {
    // Structure saves store the same health values as current and maximum.
    const data = 'current' in saved ? { health: saved.current, maxhealth: saved.maximum } : saved;
    // Validate the complete change before applying it to avoid a partial load.
    const maxhealth = data.maxhealth === undefined ? this.maximumState.value : maximum(data.maxhealth);
    const penalty =
      data.penalty === undefined
        ? this.penalty
        : Math.max(0, Math.min(finite(data.penalty, 'penalty'), MAXIMUM_HEALTH_PENALTY));
    const health =
      data.health !== undefined
        ? finite(data.health, 'health')
        : data.percent !== undefined
          ? Math.max(0, Math.min(finite(data.percent, 'percent'), 1)) * maxhealth
          : this.currentState.value;
    batch(() => {
      this.maximumState.set(maxhealth);
      this.penaltyState.set(penalty);
      if (this.deathFade) {
        this.SetVal(health, data.percent !== undefined ? undefined : 'file_load');
      } else {
        this.currentState.set(clamp(health, maxhealth * (1 - penalty)));
      }
      if (data.invincible !== undefined) {
        this.invincible = data.invincible;
      }
    });
    // Lua's SetVal / SetPercent / SetPenalty are each followed by ForceUpdateHUD, whose DoDelta(0) reaches ondelta.
    if (data.health !== undefined || data.percent !== undefined || (data.penalty ?? 0) > 0) {
      this.ForceUpdateHUD(true);
    }
  }

  dispose(): void {
    this.StopRegen();
    for (const source of [...(this.regensources?.keys() ?? [])]) {
      this.RemoveRegenSource(source);
    }
    this.percent.dispose();
    this.maxWithPenalty.dispose();
    this.ondelta = undefined;
  }
}

export default Health;
