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
const UPDATE_PERIOD = 0.5;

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

/** Dry-weather structure heat branches of components/propagator.lua. */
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
  currentheat = createSignal(0);
  private heatThisUpdate = 0;
  private maxHeatThisUpdate = 0;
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
  readonly inst: BurnableInst;
  private readonly nearby: (radius: number) => readonly BurnableInst[];
  private readonly unitsPerMeter: number;
  constructor(
    inst: BurnableInst,
    size: keyof typeof PROPAGATOR_SETTINGS,
    nearby: (radius: number) => readonly BurnableInst[],
    unitsPerMeter = 1,
    scheduler?: GameTimeScheduler,
    getWatchWorldContent?: GetWatchWorldContent,
    fixed?: { flashpoint?: number; propagaterange?: number; heatoutput?: number },
  ) {
    this.inst = inst;
    this.nearby = nearby;
    this.unitsPerMeter = unitsPerMeter;
    const season = this.watchSeason(getWatchWorldContent);
    this.scheduler = scheduler ?? season?.scheduler ?? new GameTimeScheduler();
    this.ownsScheduler = !scheduler && !season;
    this.updateTimer = new ComponentTimer(this.scheduler, () => this.updateHeat());
    this.updatingMemo = createMemo(() => this.updateTimer.snapshot.get().status === 'scheduled');
    this.timer = this.updateTimer.snapshot;
    this.updating = readonlySignal(this.updatingMemo);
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
    // this.calculateHeatCap();
    this.heatThisUpdate = 0;
    this.maxHeatThisUpdate = (this.flashpoint / (1 + 3 * (1 - (1 - Math.random()) ** 3))) * 0.5;
    // Synchronous, so Ignite/Extinguish arm or cancel the task before the next scheduler advance.
    let spreading = this.spreading.value;
    this.stopTask = createRenderEffect(() => {
      const next = this.spreading.get();
      if (next === spreading) {
        return;
      }
      spreading = next;
      untrack(() => this.reschedule());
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
  /** StartUpdating while spreading or holding heat; StopUpdating once spreading ended and the heat is gone. */
  private reschedule(): void {
    if (this.removed) {
      return;
    }
    const scheduled = this.updateTimer.snapshot.value.status === 'scheduled';
    const spreading = this.spreading.value;
    if (spreading || this.currentheat.value !== 0) {
      // propagator.lua starts its periodic task after .5 + random() * .67 seconds.
      if (!scheduled) {
        this.updateTimer.start(spreading ? 0.5 : 0.5 + Math.random() * 0.67);
      }
    } else if (scheduled) {
      this.updateTimer.stop();
    }
  }
  AcceptsHeat(): boolean {
    return !this.removed && this.acceptsheat && !this.pauseheating;
  }
  AddHeat(amount: number): void {
    if (!this.AcceptsHeat() || this.inst.hasTag('fireimmune')) {
      return;
    }
    const heat = Math.min(amount, this.maxHeatThisUpdate - this.heatThisUpdate);
    this.heatThisUpdate += heat;
    this.currentheat.set(this.currentheat.value + heat);
    this.reschedule();
    if (this.currentheat.value > this.flashpoint) {
      this.pauseheating = true;
      this.inst.components.burnable?.StartWildfire();
    }
  }
  /** propagator.lua StopSpreading(reset, heatpct): a reset clears the heat and accepts heat again. */
  StopSpreading(reset = false, heatpct?: number): void {
    this.spreading.set(false);
    if (!reset) {
      return;
    }
    // easing.outCubic(math.random(), 0, 1, 1)
    this.currentheat.set(heatpct === undefined ? 0 : heatpct * ((Math.random() - 1) ** 3 + 1) * this.flashpoint);
    this.pauseheating = false;
    this.reschedule();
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
  private updateHeat(): void {
    if (this.removed || this.inst.isRemoved) {
      return;
    }
    // this.calculateHeatCap();
    this.heatThisUpdate = 0;
    this.maxHeatThisUpdate = (this.flashpoint / (1 + 3 * (1 - (1 - Math.random()) ** 3))) * 0.5;
    const ch = this.currentheat.value;
    const decay = 0.5 * this.decayrate;
    this.currentheat.set(ch > 0 ? Math.max(0, ch - decay) : Math.min(0, ch + decay));
    const spreading = this.spreading.value;
    if (spreading) {
      const position = this.inst.getPosition();
      const range = this.propagationRange.value * this.unitsPerMeter;
      const isspring = this.seasonSignal.get()?.season === 'spring';
      const dmgRange = (isspring ? this.damagerange * SPRING_FIRE_RANGE_MOD : this.damagerange) * this.unitsPerMeter;
      const dmgRangeSq = dmgRange * dmgRange;
      for (const target of this.nearby(range)) {
        if (target.isRemoved || target.hasTag('INLIMBO')) {
          continue;
        }
        const distanceSquared = target.getPosition().distanceToSquared(position);
        const nrp = target.components.propagator;
        if (target !== this.inst) {
          nrp?.AddHeat(this.heatoutput * Math.max(0.1, 1 - distanceSquared / range ** 2) * UPDATE_PERIOD);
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
          // Not ported (Lua 231): self.source and pvp_damagemod; no propagator source is tracked, so the factor is 1.
          health.DoFireDamage(this.heatoutput * UPDATE_PERIOD);
        }
      }
    }
    if (spreading || this.currentheat.value !== 0) {
      this.updateTimer.start(0.5);
    }
  }
  dispose(): void {
    this.stopTask();
    this.spreading.set(false);
    this.removed = true;
    this.updateTimer.stop();
    this.updatingMemo.dispose();
    this.propagationRangeMemo.dispose();
    this.stopSeason?.();
    if (this.ownsScheduler) {
      this.scheduler.dispose();
    }
  }
  // private calculateHeatCap(): void {
  //   this.heatThisUpdate = 0;
  //   this.maxHeatThisUpdate = this.flashpoint / (1 + 3 * (1 - (1 - Math.random()) ** 3)) * .5;
  // }
}
