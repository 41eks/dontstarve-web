import {
  createMemo,
  createRenderEffect,
  createSignal,
  readonlySignal,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type SeasonState,
} from '../../signals/src';
import { GameTimeScheduler } from './gameTimeScheduler';
import { ComponentTimer } from './timer';
import type { BurnableInst } from './burnable';

/** propagator.lua TARGET_CANT_TAGS: what OnUpdate's TheSim:FindEntities leaves out when the fire spreads. */
export const PROPAGATOR_CANT_TAGS: readonly string[] = ['INLIMBO'];
const SPRING_FIRE_RANGE_MOD = 0.67; // tuning.lua
/** propagator.lua StartUpdating: OnUpdate runs every half second, so its dt is 0.5. */
const PROPAGATOR_DT = 0.5;

// standardcomponents.lua MakeSmall/Medium/LargePropagator, plus bare AddComponent("propagator").
// Each randomized value is [base, random variation].
const PROPAGATOR_SETTINGS = {
  default: {
    flashpoint: [100, 0],
    propagaterange: [3, 0],
    heatoutput: [5, 0],
    decayrate: 1,
    acceptsheat: false,
    damagerange: 3,
    damages: false,
  },
  small: {
    flashpoint: [5, 5],
    propagaterange: [3, 2],
    heatoutput: [3, 2],
    decayrate: 0.5,
    acceptsheat: true,
    damagerange: 2,
    damages: true,
  },
  medium: {
    flashpoint: [15, 10],
    propagaterange: [5, 2],
    heatoutput: [5, 3.5],
    decayrate: 0.5,
    acceptsheat: true,
    damagerange: 3,
    damages: true,
  },
  large: {
    flashpoint: [45, 10],
    propagaterange: [6, 2],
    heatoutput: [6, 3.5],
    decayrate: 0.5,
    acceptsheat: true,
    damagerange: 3,
    damages: true,
  },
} as const;

function randomValue([base, variation]: readonly [number, number]): number {
  if (variation === 0) {
    return base;
  }
  return base + Math.random() * variation;
}

/** Lua 88-90. */
function _OnUpdate(_inst: BurnableInst, self: Propagator, dt: number): void {
  self.OnUpdate(dt);
}

type HeatTarget = BurnableInst & {
  readonly boundSim?: {
    FindEntities(
      position: ReturnType<BurnableInst['getPosition']>,
      radius: number,
      must?: readonly string[],
      cant?: readonly string[],
      one?: readonly string[],
    ): BurnableInst[];
  };
  GetCurrentTileType?():
    | readonly [number, { no_fire_spread?: boolean; flashpoint_modifier?: number } | undefined]
    | undefined;
  components: {
    heater?: { IsEndothermic(): boolean };
    freezable?: Pick<import('./freezable').Freezable, 'AddColdness' | 'IsFrozen' | 'Unfreeze' | 'coldness'>;
  };
};
function tileInfo(inst: HeatTarget) {
  return inst.GetCurrentTileType?.()?.[1];
}

/** Lua 8-31. */
export class Propagator {
  readonly flashpoint: number;
  readonly propagaterange: number;
  /** Own copy of the watched season: the watch cleanup disposes memos that read it, so the range memo reads this. */
  private readonly seasonSignal = createSignal<SeasonState | undefined>(undefined);
  private stopSeason?: () => void;
  private readonly propagationRangeMemo;
  readonly propagationRange: ReadonlySignal<number>;
  heatoutput: number;
  decayrate: number;
  acceptsheat: boolean;
  damagerange: number;
  damages: boolean;
  readonly currentheat = createSignal(0);
  private heat_this_update = 0;
  private max_heat_this_update = 0;
  /** Written by burnable (Ignite/Extinguish) or the owning prefab; changes manage the update task. */
  readonly spreading = createSignal(false);
  private readonly stopTask: () => void;
  private pauseheating = false;
  private readonly scheduler: GameTimeScheduler;
  private readonly ownsScheduler: boolean;
  private readonly updateTimer: ComponentTimer;
  private readonly updatingMemo;
  readonly timer;
  readonly updating;
  private removed = false;
  private readonly delayTimer: ComponentTimer;
  readonly delay;
  private source?: object;
  private onflashpoint?: (inst: BurnableInst) => void;
  pvp_damagemod = 0.5;
  readonly inst: HeatTarget;
  private readonly nearby: (radius: number) => readonly HeatTarget[];
  private readonly unitsPerMeter: number;
  constructor(
    inst: HeatTarget,
    size: keyof typeof PROPAGATOR_SETTINGS,
    nearby: (radius: number) => readonly HeatTarget[],
    unitsPerMeter = 1,
    scheduler?: GameTimeScheduler,
    getWatchWorldContent?: GetWatchWorldContent,
    fixed?: { flashpoint?: number; propagaterange?: number; heatoutput?: number },
  ) {
    // Lua 9-27: the first cap is calculated on the bare component before
    // standardcomponents.lua applies the size or prefab overrides.
    this.inst = inst;
    this.flashpoint = PROPAGATOR_SETTINGS.default.flashpoint[0];
    this.CalculateHeatCap();
    this.nearby = nearby;
    this.unitsPerMeter = unitsPerMeter;
    const season = this.watchSeason(getWatchWorldContent);
    this.scheduler = scheduler ?? season?.scheduler ?? new GameTimeScheduler();
    this.ownsScheduler = !scheduler && !season;
    this.updateTimer = new ComponentTimer(this.scheduler, () => {
      if (!this.removed && !this.inst.isRemoved) {
        this.updateTimer.start(PROPAGATOR_DT);
        _OnUpdate(inst, this, PROPAGATOR_DT);
      }
    });
    // Lua 69-71: ComponentTimer clears the delay by publishing expired.
    this.delayTimer = new ComponentTimer(this.scheduler);
    this.delay = this.delayTimer.snapshot;
    this.updatingMemo = createMemo(() => this.updateTimer.snapshot.get().status === 'scheduled');
    this.timer = this.updateTimer.snapshot;
    this.updating = readonlySignal(this.updatingMemo);
    // standardcomponents.lua MakeSmall/Medium/LargePropagator.
    const settings = PROPAGATOR_SETTINGS[size];
    this.flashpoint = fixed?.flashpoint ?? randomValue(settings.flashpoint);
    this.propagaterange = fixed?.propagaterange ?? randomValue(settings.propagaterange);
    this.propagationRangeMemo = createMemo(
      () => this.propagaterange * (this.seasonSignal.get()?.season === 'spring' ? SPRING_FIRE_RANGE_MOD : 1),
    );
    this.propagationRange = readonlySignal(this.propagationRangeMemo);
    this.heatoutput = fixed?.heatoutput ?? randomValue(settings.heatoutput);
    this.decayrate = settings.decayrate;
    this.acceptsheat = settings.acceptsheat;
    this.damagerange = settings.damagerange;
    this.damages = settings.damages;

    if (size !== 'default') {
      this.SetOnFlashPoint(target => target.components.burnable?.StartWildfire());
    }
    // Direct writes by prefab owners also start the periodic task.
    let spreading = this.spreading.value;
    this.stopTask = createRenderEffect(() => {
      const next = this.spreading.get();
      if (next === spreading) {
        return;
      }
      spreading = next;
      if (next) {
        untrack(() => this.StartUpdating());
      }
    });
  }
  /** Bind world content when an inventory inst first enters the ground prefab system. */
  setWorldContent(getWatchWorldContent: GetWatchWorldContent | undefined): void {
    if (this.removed) {
      return;
    }
    this.stopSeason?.();
    this.stopSeason = undefined;
    this.seasonSignal.set(undefined);
    this.watchSeason(getWatchWorldContent);
  }
  private watchSeason(getWatchWorldContent?: GetWatchWorldContent) {
    const season = getWatchWorldContent?.(WorldContentKey.Season, stop => {
      this.stopSeason = stop;
    });
    if (season) {
      // Owned by the watched season, so stopSeason releases it.
      createRenderEffect(() => this.seasonSignal.set(season.get()));
    }
    return season;
  }
  /** Lua 33-36. */
  CalculateHeatCap(): void {
    // Lua 34-35
    this.heat_this_update = 0;
    this.max_heat_this_update = (this.flashpoint / (1 + 3 * (1 - (1 - Math.random()) ** 3))) * PROPAGATOR_DT;
  }
  /** Lua 38-45. */
  OnRemoveFromEntity(): void {
    if (this.removed) {
      return;
    }
    this.StopSpreading(true);
    this.OnUpdate(0);
    this.release();
  }
  /** Lua 47-63. */
  OnRemoveEntity(): void {
    if (this.removed) {
      return;
    }
    if (!this.inst.isRemoved) {
      this.stopFireMelt();
    }
    this.release();
  }
  private stopFireMelt() {
    if (!this.inst.components.heater?.IsEndothermic()) {
      const radius = this.propagationRange.value * this.unitsPerMeter;
      const ents =
        'boundSim' in this.inst
          ? (this.inst.boundSim?.FindEntities(this.inst.getPosition(), radius, undefined, undefined, [
              'frozen',
              'firemelt',
            ]) ?? [])
          : this.nearby(radius);
      for (const v of ents) {
        if (!v.isRemoved && (v.hasTag('frozen') || v.hasTag('firemelt'))) {
          v.PushEvent?.('stopfiremelt', undefined);
          v.removeTag('firemelt');
        }
      }
    }
  }
  /** Lua 65-67. */
  SetOnFlashPoint(fn: ((inst: BurnableInst) => void) | undefined): void {
    this.onflashpoint = fn;
  }
  /** Lua 73-78. */
  Delay(time: number): void {
    if (!this.removed) {
      this.delayTimer.start(time);
    }
  }
  /** Lua 80-86. */
  StopUpdating(): void {
    this.CalculateHeatCap();
    this.updateTimer.stop();
  }
  /** Lua 92-96. */
  StartUpdating(): void {
    if (!this.removed && this.timer.value.status !== 'scheduled') {
      this.updateTimer.start(PROPAGATOR_DT + Math.random() * 0.67);
    }
  }
  /** Lua 98-102. */
  StartSpreading(source?: object): void {
    if (this.removed) {
      return;
    }
    this.source = source;
    this.spreading.set(true);
    this.StartUpdating();
  }
  /** Lua 104-111. */
  StopSpreading(reset = false, heatpct?: number): void {
    this.source = undefined;
    this.spreading.set(false);
    if (reset) {
      this.currentheat.set(heatpct === undefined ? 0 : heatpct * ((Math.random() - 1) ** 3 + 1) * this.flashpoint);
      this.pauseheating = false;
    }
  }
  /** Lua 114-126. */
  GetHeatResistance(): number {
    // Lua 115-125
    const info = tileInfo(this.inst);
    if (info) {
      if (info.no_fire_spread) {
        return 0;
      } else if (info.flashpoint_modifier) {
        return Math.max(1, this.flashpoint) / Math.max(1, this.flashpoint + info.flashpoint_modifier);
      }
    }
    return 1;
  }
  /** Lua 128-131. */
  CanSpreadHeat(): boolean {
    return !tileInfo(this.inst)?.no_fire_spread;
  }
  /** Lua 133-135. */
  AcceptsHeat(): boolean {
    return !this.removed && this.acceptsheat && !this.pauseheating;
  }
  /** Lua 137-165. */
  AddHeat(amount: number, source?: BurnableInst): void {
    // Lua 138-144
    if (this.removed || this.delay.value.status === 'scheduled' || this.inst.hasTag('fireimmune')) {
      return;
    }
    if (this.heat_this_update >= this.max_heat_this_update) {
      return;
    }
    // Lua 146-153
    const heat = Math.min(amount * this.GetHeatResistance(), this.max_heat_this_update - this.heat_this_update);
    this.heat_this_update += heat;
    this.currentheat.set(this.currentheat.value + heat);
    if (this.currentheat.value !== 0) {
      this.StartUpdating();
    }
    // Lua 155-164
    if (this.currentheat.value > this.flashpoint) {
      this.pauseheating = true;
      if (!source?.components.burnable?.GetControlledBurn()) {
        this.onflashpoint?.(this.inst);
      }
    }
  }
  /** Lua 167-172. */
  Flash(): void {
    if (this.AcceptsHeat() && this.delay.value.status !== 'scheduled') {
      this.heat_this_update -= this.flashpoint + 1;
      this.AddHeat(this.flashpoint + 1);
    }
  }
  /** Lua 174-249. */
  OnUpdate(dt: number): void {
    this.CalculateHeatCap();
    // Lua 177-181
    const ch = this.currentheat.value;
    if (ch > 0) {
      this.currentheat.set(Math.max(0, ch - dt * this.decayrate));
    } else if (ch < 0) {
      this.currentheat.set(Math.min(0, ch + dt * this.decayrate));
    }
    const spreading = this.spreading.value;
    if (spreading) {
      // Lua 183-194
      const position = this.inst.getPosition();
      const range = this.propagationRange.value * this.unitsPerMeter;
      const isspring = this.seasonSignal.get()?.season === 'spring';
      const dmgRange = (isspring ? this.damagerange * SPRING_FIRE_RANGE_MOD : this.damagerange) * this.unitsPerMeter;
      const dmgRangeSq = dmgRange * dmgRange;
      const ents = this.nearby(range);
      if (ents.length > 0 && range > 0) {
        const isendothermic = this.inst.components.heater?.IsEndothermic();
        for (const target of ents) {
          if (target.isRemoved || target.hasTag('INLIMBO')) {
            continue;
          }
          const distanceSquared = target.getPosition().distanceToSquared(position);
          const nrp = target.components.propagator;
          // Lua 199-203
          if (target !== this.inst) {
            if (nrp?.AcceptsHeat()) {
              nrp.AddHeat(this.heatoutput * Math.max(0.1, 1 - distanceSquared / range ** 2) * dt, this.inst);
            }
            // Lua 205-216
            const freezable = target.components.freezable;
            if (freezable) {
              freezable.AddColdness(-0.25 * this.heatoutput * dt);
              if (freezable.IsFrozen() && freezable.coldness.value <= 0) {
                freezable.Unfreeze();
              }
            }
            if (!isendothermic && (target.hasTag('frozen') || target.hasTag('meltable'))) {
              target.PushEvent?.('firemelt', undefined);
              target.addTag('firemelt');
            }
          }
          // Outside the v ~= self.inst branch: a burning entity's own propagator damages it.
          const health = target.components.health;
          if (
            this.damages &&
            //V2C: DST specific (DSV does not check this)--
            //Affects things with health but not burnable--
            nrp !== undefined &&
            distanceSquared < dmgRangeSq &&
            health !== undefined &&
            //V2C: vulnerabletoheatdamage isn't used, but we'll keep it in case
            //     for MOD support and make nil default to true to save memory.
            health.vulnerabletoheatdamage !== false
          ) {
            // Lua 231-232
            const source = this.source as { hasTag?(tag: string): boolean } | undefined;
            const percent_damage = source?.hasTag?.('player') ? this.pvp_damagemod : 1;
            health.DoFireDamage(this.heatoutput * percent_damage * dt);
          }
        }
      }
    } else {
      // Lua 237-247
      this.stopFireMelt();
      if (this.currentheat.value === 0) {
        this.StopUpdating();
      }
    }
  }
  /** Lua 251-253. */
  GetDebugString(): string {
    return `range: ${this.propagaterange.toFixed(2)}, output: ${this.heatoutput.toFixed(2)}, heatresist: ${this.GetHeatResistance().toFixed(2)}, flashpoint: ${this.flashpoint.toFixed(2)}, delay: ${this.delay.value.status === 'scheduled'}, spread: ${this.spreading.value}, acceptheat: ${this.acceptsheat}${this.pauseheating ? ' (paused)' : ''}, curheat: ${this.currentheat.value}`;
  }
  NearbyHeat(radius: number): number {
    return this.nearby(radius * this.unitsPerMeter).reduce(
      (sum, inst) => sum + (inst.components.propagator?.currentheat.value ?? 0),
      0,
    );
  }
  Update(dt: number): void {
    if (this.removed || !Number.isFinite(dt) || dt <= 0) {
      return;
    }
    if (this.ownsScheduler) {
      this.scheduler.advance(dt);
    }
  }
  dispose(): void {
    this.OnRemoveFromEntity();
  }
  private release() {
    this.stopTask();
    this.source = undefined;
    this.spreading.set(false);
    this.delayTimer.stop();
    this.removed = true;
    this.updateTimer.stop();
    this.updatingMemo.dispose();
    this.propagationRangeMemo.dispose();
    this.stopSeason?.();
    if (this.ownsScheduler) {
      this.scheduler.dispose();
    }
  }
}
