import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '../../animation/src/units';
import { TheSim } from '../../prefab/src/TheSim';
import type { UpdatingComponent } from '../../prefab/src/update';
import { batch, createMemo, createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { EquipmentKind } from '../../inventory/src/types';
import type { Equippable, EquippableOwner } from './equippable';
import type { SanityAura, SanityAuraObserver } from './sanityaura';
import type { LuaFn } from './luaFn';
import { SourceModifierList } from './sourcemodifierlist';

/** tuning.lua SANITY_AURA_SEACH_RANGE, in DST units. */
const SANITY_AURA_SEARCH_RANGE = 20;

/** An entity Recalc's search finds. */
export interface SanityAuraSource {
  hasTag(tag: string): boolean;
  readonly components: { readonly sanityaura?: Pick<SanityAura, 'GetAura' | 'baseauraname'> };
}

/** sanity.lua SANITYRECALC_MUST_TAGS and SANITYRECALC_CANT_TAGS. */
const SANITYRECALC_MUST_TAGS: readonly string[] = ['sanityaura'];
const SANITYRECALC_CANT_TAGS: readonly string[] = ['FX', 'NOCLICK', 'DECOR', 'INLIMBO'];

/** SourceModifierList.boolean */
const booleanModifiers = () => new SourceModifierList(0, Math.max);

/** The worn item's equippable; get_equippable_dappernessfn reads its inst's tags. */
export type SanityEquippable = Pick<Equippable, 'GetDapperness' | 'inst'>;

export interface SanityInst extends EquippableOwner, SanityAuraObserver {
  getPosition(): Vector3;
  /** EntityScript:StartUpdatingComponent. */
  StartUpdatingComponent(cmp: UpdatingComponent): void;
  readonly components: {
    inventory?: {
      GetEquippedItem(slot: EquipmentKind): {
        readonly isRemoved: boolean;
        readonly components: { equippable?: SanityEquippable };
      } | null;
    };
    health?: { IsInvincible(): boolean };
    sanity?: { IsInsanityMode(): boolean; GetPercent(): number };
  };
  readonly sg?: { hasStateTag(tag: string): boolean };
  readonly is_teleporting?: boolean;
  PushEvent?(name: string, data?: unknown): void;
}

export const SANITY_MODE_INSANITY = 0;
export const SANITY_MODE_LUNACY = 1;
export type SanityMode = typeof SANITY_MODE_INSANITY | typeof SANITY_MODE_LUNACY;
/** constants.lua RATE_SCALE */
export const RATE_SCALE = {
  NEUTRAL: 0,
  INCREASE_HIGH: 1,
  INCREASE_MED: 2,
  INCREASE_LOW: 3,
  DECREASE_HIGH: 4,
  DECREASE_MED: 5,
  DECREASE_LOW: 6,
} as const;
export type RateScale = (typeof RATE_SCALE)[keyof typeof RATE_SCALE];
export interface SanitySaveData {
  current: number;
  sane: boolean;
  mode: SanityMode;
}

/** sanity.lua's state, transitions, penalties, mode and equipment-rate branches. */
export class Sanity {
  private readonly inst: SanityInst;
  private readonly currentState = createSignal(100);
  private readonly maximumState = createSignal(100);
  private readonly saneState = createSignal(true);
  private readonly modeState = createSignal<SanityMode>(SANITY_MODE_INSANITY);
  private readonly penaltyState = createSignal(0);
  private readonly inducedInsanity = createSignal<ReadonlySet<unknown>>(new Set());
  private readonly inducedLunacy = createSignal<ReadonlySet<unknown>>(new Set());
  private readonly lunacySources = new Set<unknown>();
  private readonly penalties = new Map<unknown, number>();
  readonly value = readonlySignal(this.currentState);
  readonly maximum = readonlySignal(this.maximumState);
  readonly percent = createMemo(() =>
    this.inducedInsanity.get().size
      ? 0
      : this.inducedLunacy.get().size
        ? 1 - this.penaltyState.get()
        : this.currentState.get() / this.maximumState.get(),
  );
  readonly sane = createMemo(() => {
    const sane = this.saneState.get(),
      mode = this.modeState.get();
    const insanity = this.inducedInsanity.get().size > 0,
      lunacy = this.inducedLunacy.get().size > 0;
    return mode === SANITY_MODE_INSANITY ? (sane && !insanity) || lunacy : (sane && !lunacy) || insanity;
  });
  /** IsInsane(), tracked: the "goinsane" side of playerhud's vignette (enlightenment plays "basic"). */
  readonly insane = createMemo(
    () =>
      this.modeState.get() === SANITY_MODE_INSANITY &&
      (!this.saneState.get() || this.inducedInsanity.get().size > 0) &&
      this.inducedLunacy.get().size === 0,
  );
  /** IsLunacyMode(), tracked: colourcube.lua grades lunacy instead of insanity. */
  readonly lunacyMode = createMemo(() => this.modeState.get() === SANITY_MODE_LUNACY);
  dapperness = 0;
  dapperness_mult = 1;
  rate_modifier = 1;
  no_moisture_penalty = false;
  ignore = false;
  rate = 0;
  /** sanity.lua self.ratescale, which the sanity badge's arrow reads through the replica. */
  ratescale: RateScale = RATE_SCALE.NEUTRAL;
  readonly externalmodifiers = new SourceModifierList(0, (a, b) => a + b);
  /** Deprecated in the source in favour of neg_aura_modifiers, but characters still set it. */
  neg_aura_mult = 1;
  readonly neg_aura_modifiers = new SourceModifierList();
  neg_aura_absorb = 0;
  private readonly sanity_aura_immune_sources = booleanModifiers();
  private readonly neg_aura_immune_sources = booleanModifiers();
  private readonly sanity_aura_immunities = new Map<string, SourceModifierList>();
  custom_rate_fn?: (inst: SanityInst, dt: number) => number;
  /** sanity.lua get_equippable_dappernessfn(owner, equippable): an equipped item's dapperness for this owner. */
  get_equippable_dappernessfn?: LuaFn<[owner: SanityInst, equippable: SanityEquippable], number>;
  redirect?: (inst: SanityInst, delta: number, overtime?: boolean) => void;
  onSane?: (inst: SanityInst) => void;
  onInsane?: (inst: SanityInst) => void;
  onEnlightened?: (inst: SanityInst) => void;
  private disposed = false;
  private oldPercent = 1;
  private oldIsSane = true;
  private oldMode: SanityMode = SANITY_MODE_INSANITY;

  constructor(inst: SanityInst, maximum = 100) {
    this.inst = inst;
    this.SetMax(maximum);
    // Lua 122: self.inst:StartUpdatingComponent(self)
    this.inst.StartUpdatingComponent(this);
  }
  get current(): number {
    return this.currentState.value;
  }
  get max(): number {
    return this.maximumState.value;
  }
  get mode(): SanityMode {
    return this.modeState.value;
  }
  get penalty(): number {
    return this.penaltyState.value;
  }
  IsSane(): boolean {
    return this.IsInsanityMode()
      ? (this.saneState.value && !this.inducedInsanity.value.size) || !!this.inducedLunacy.value.size
      : (this.saneState.value && !this.inducedLunacy.value.size) || !!this.inducedInsanity.value.size;
  }
  IsInsane(): boolean {
    return (
      this.IsInsanityMode() &&
      (!this.saneState.value || !!this.inducedInsanity.value.size) &&
      !this.inducedLunacy.value.size
    );
  }
  IsEnlightened(): boolean {
    return (
      this.IsLunacyMode() &&
      (!this.saneState.value || !!this.inducedLunacy.value.size) &&
      !this.inducedInsanity.value.size
    );
  }
  IsCrazy(): boolean {
    return this.IsInsane() || this.IsEnlightened();
  }
  IsInsanityMode(): boolean {
    return this.mode === SANITY_MODE_INSANITY;
  }
  IsLunacyMode(): boolean {
    return this.mode === SANITY_MODE_LUNACY;
  }
  GetSanityMode(): SanityMode {
    return this.mode;
  }
  GetRealPercent(): number {
    return this.current / this.max;
  }
  GetPercent(): number {
    return this.inducedInsanity.value.size
      ? 0
      : this.inducedLunacy.value.size
        ? 1 - this.penalty
        : this.GetRealPercent();
  }
  GetPercentWithPenalty(): number {
    return this.inducedInsanity.value.size
      ? 0
      : this.inducedLunacy.value.size
        ? 1
        : this.current / this.GetMaxWithPenalty();
  }
  GetPenaltyPercent(): number {
    return this.penalty;
  }
  GetMaxWithPenalty(): number {
    return this.max * (1 - this.penalty);
  }
  SetMax(amount: number): void {
    if (finite(amount) <= 0) {
      throw new RangeError('Maximum sanity must be positive');
    }
    batch(() => {
      this.maximumState.set(amount);
      this.currentState.set(amount);
    });
    this.DoDelta(0);
  }
  SetCurrent(amount: number): void {
    this.currentState.set(finite(amount));
    this.DoDelta(0);
  }
  SetPercent(percent: number, overtime?: boolean): void {
    this.DoDelta(finite(percent) * this.max - this.current, overtime);
  }
  AddSanityPenalty(key: unknown, modifier: number): void {
    this.penalties.set(key, finite(modifier));
    this.RecalculatePenalty();
  }
  RemoveSanityPenalty(key: unknown): void {
    this.penalties.delete(key);
    this.RecalculatePenalty();
  }
  RecalculatePenalty(): void {
    this.penaltyState.set(
      Math.min(
        [...this.penalties.values()].reduce((a, b) => a + b, 0),
        1 - 5 / this.max,
      ),
    );
    this.DoDelta(0);
  }
  EnableLunacy(enabled: boolean, source: unknown): void {
    if (enabled) {
      this.lunacySources.add(source);
    } else {
      this.lunacySources.delete(source);
    }
    this.UpdateMode_Internal();
  }
  UpdateMode_Internal(): void {
    const mode = this.lunacySources.size ? SANITY_MODE_LUNACY : SANITY_MODE_INSANITY;
    if (mode === this.mode) {
      return;
    }
    this.modeState.set(mode);
    this.inst.PushEvent?.('sanitymodechanged', { mode });
    this.DoDelta(0);
  }
  SetInducedInsanity(source: unknown, enabled: boolean): void {
    this.setInduced(this.inducedInsanity, source, enabled);
  }
  SetInducedLunacy(source: unknown, enabled: boolean): void {
    this.setInduced(this.inducedLunacy, source, enabled);
  }
  private setInduced(state: typeof this.inducedInsanity, source: unknown, enabled: boolean): void {
    const sources = new Set(state.value);
    if (enabled) {
      sources.add(source);
    } else {
      sources.delete(source);
    }
    state.set(sources);
    this.DoDelta(0);
  }
  DoDelta(delta: number, overtime?: boolean): void {
    finite(delta);
    if (this.disposed) {
      return;
    }
    if (this.redirect) {
      this.redirect(this.inst, delta, overtime);
      return;
    }
    if (this.ignore) {
      return;
    }
    batch(() => {
      this.currentState.set(Math.min(Math.max(this.current + delta, 0), this.GetMaxWithPenalty()));
      const percent = this.GetRealPercent(),
        sane = this.saneState.value;
      if (this.IsInsanityMode()) {
        if (sane && percent <= 30 / 200) {
          this.saneState.set(false);
        } else if (!sane && percent >= 35 / 200) {
          this.saneState.set(true);
        }
      } else {
        if (sane && percent >= 170 / 200) {
          this.saneState.set(false);
        } else if (!sane && percent <= 165 / 200) {
          this.saneState.set(true);
        }
      }
    });
    this.inst.PushEvent?.('sanitydelta', {
      oldpercent: this.oldPercent,
      newpercent: this.GetPercent(),
      overtime,
      sanitymode: this.mode,
    });
    this.oldPercent = this.GetPercent();
    const sane = this.IsSane();
    if (sane !== this.oldIsSane || (!this.oldIsSane && this.mode !== this.oldMode)) {
      this.oldIsSane = sane;
      if (sane) {
        this.onSane?.(this.inst);
        this.inst.PushEvent?.('gosane');
      } else if (this.IsInsanityMode()) {
        this.onInsane?.(this.inst);
        this.inst.PushEvent?.('goinsane');
      } else {
        this.onEnlightened?.(this.inst);
        this.inst.PushEvent?.('goenlightened');
      }
    }
    this.oldMode = this.mode;
  }
  GetRateScale(): RateScale {
    return this.ratescale;
  }
  GetRate(dt = 0): number {
    if (this.disposed || this.isUpdatingBlocked()) {
      return 0;
    }
    let dapperness = 0;
    if (this.dapperness_mult !== 0) {
      dapperness = this.dapperness;
      for (const slot of ['hand', 'head', 'body'] as const) {
        const item = this.inst.components.inventory?.GetEquippedItem(slot);
        if (item && !item.isRemoved) {
          const { equippable } = item.components;
          if (equippable) {
            // Lua 517
            dapperness +=
              this.get_equippable_dappernessfn?.(this.inst, equippable) ??
              equippable.GetDapperness(this.inst, this.no_moisture_penalty);
          }
        }
      }
      dapperness *= this.dapperness_mult;
    }
    return (
      (dapperness + this.GetAuraDelta() + this.externalmodifiers.Get() + (this.custom_rate_fn?.(this.inst, dt) ?? 0)) *
      this.rate_modifier
    );
  }
  AddSanityAuraImmunity(tag: string, source: unknown = this.inst): void {
    let sources = this.sanity_aura_immunities.get(tag);
    if (!sources) {
      sources = booleanModifiers();
      this.sanity_aura_immunities.set(tag, sources);
    }
    sources.SetModifier(source, 1);
  }
  RemoveSanityAuraImmunity(tag: string, source: unknown = this.inst): void {
    const sources = this.sanity_aura_immunities.get(tag);
    sources?.RemoveModifier(source);
    if (sources?.IsEmpty()) {
      this.sanity_aura_immunities.delete(tag);
    }
  }
  SetFullAuraImmunity(immunity: boolean, source: unknown = this.inst): void {
    this.sanity_aura_immune_sources.SetModifier(source, Number(immunity));
  }
  SetNegativeAuraImmunity(immunity: boolean, source: unknown = this.inst): void {
    this.neg_aura_immune_sources.SetModifier(source, Number(immunity));
  }
  GetAuraMultipliers(): number {
    return this.neg_aura_mult * this.neg_aura_modifiers.Get();
  }
  /** Recalc's aura_delta. Not ported: the ridden mount's aura, which needs the rider component. */
  private GetAuraDelta(): number {
    if (this.sanity_aura_immune_sources.Get()) {
      return 0;
    }
    const { x, y, z } = this.inst.getPosition();
    const ents = TheSim.FindEntities<SanityAuraSource>(
      x,
      y,
      z,
      dstUnitsToWorld(SANITY_AURA_SEARCH_RANGE),
      SANITYRECALC_MUST_TAGS,
      SANITYRECALC_CANT_TAGS,
    );
    const usedNames = new Set<string>();
    let delta = 0;
    for (const entity of ents) {
      const { sanityaura } = entity.components;
      if (!sanityaura || entity === (this.inst as unknown)) {
        continue;
      }
      if ([...this.sanity_aura_immunities].some(([tag, sources]) => sources.Get() && entity.hasTag(tag))) {
        continue;
      }
      const name = sanityaura.baseauraname;
      if (name !== undefined) {
        // A name counts as used even when its nearest aura is out of its own range.
        if (usedNames.has(name)) {
          continue;
        }
        usedNames.add(name);
      }
      const aura = sanityaura.GetAura(this.inst);
      if (aura >= 0) {
        delta += aura;
        continue;
      }
      const absorbed = (this.neg_aura_absorb > 0 ? this.neg_aura_absorb * -aura : aura) * this.GetAuraMultipliers();
      // Like the source, immunity is tested on the value after absorption.
      delta += absorbed < 0 && this.neg_aura_immune_sources.Get() ? 0 : absorbed;
    }
    return delta;
  }
  private isUpdatingBlocked(): boolean {
    return (
      (this.ignore && !this.redirect) ||
      !!this.inst.components.health?.IsInvincible() ||
      this.inst.hasTag('spawnprotection') ||
      !!this.inst.sg?.hasStateTag('sleeping') ||
      this.inst.is_teleporting === true
    );
  }
  OnUpdate(dt: number): void {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) {
      return;
    }
    this.UpdateMode_Internal();
    if (this.isUpdatingBlocked()) {
      // Disable arrows.
      this.rate = 0;
      this.ratescale = RATE_SCALE.NEUTRAL;
      return;
    }
    const rate = (this.rate = this.GetRate(dt));
    this.ratescale =
      (rate > 0.2 && RATE_SCALE.INCREASE_HIGH) ||
      (rate > 0.1 && RATE_SCALE.INCREASE_MED) ||
      (rate > 0.01 && RATE_SCALE.INCREASE_LOW) ||
      (rate < -0.3 && RATE_SCALE.DECREASE_HIGH) ||
      (rate < -0.1 && RATE_SCALE.DECREASE_MED) ||
      (rate < -0.02 && RATE_SCALE.DECREASE_LOW) ||
      RATE_SCALE.NEUTRAL;
    this.DoDelta(rate * dt, true);
  }
  OnSave(): SanitySaveData {
    return { current: this.current, sane: this.saneState.value, mode: this.mode };
  }
  OnLoad(data: Partial<SanitySaveData>): void {
    const current = data.current === undefined ? this.current : finite(data.current);
    const mode = data.mode ?? SANITY_MODE_INSANITY;
    if (mode !== SANITY_MODE_INSANITY && mode !== SANITY_MODE_LUNACY) {
      throw new RangeError('Invalid sanity mode');
    }
    batch(() => {
      if (data.sane !== undefined) {
        this.saneState.set(data.sane);
      }
      this.modeState.set(mode);
      this.currentState.set(current);
    });
    if (data.current !== undefined) {
      this.DoDelta(0);
    }
  }
  dispose(): void {
    this.disposed = true;
    this.externalmodifiers.Reset();
    this.neg_aura_modifiers.Reset();
    this.sanity_aura_immune_sources.Reset();
    this.neg_aura_immune_sources.Reset();
    for (const sources of this.sanity_aura_immunities.values()) {
      sources.Reset();
    }
    this.percent.dispose();
    this.sane.dispose();
    this.insane.dispose();
    this.lunacyMode.dispose();
  }
}

function finite(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError('Sanity must be finite');
  }
  return value;
}
