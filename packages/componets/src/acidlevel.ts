import type { EventDataArgs } from './entityEvents';

declare module './entityEvents' {
  interface EntityEventData {
    /** acidlevel.lua DoDelta: the level before and after, as percentages. */
    acidleveldelta: { readonly oldpercent: number; readonly newpercent: number };
  }
}

/** The entity a component was added to, with the services AcidLevel needs. */
export interface AcidLevelInst {
  PushEvent<E extends string>(event: E, ...data: EventDataArgs<E>): void;
}

/** acidlevel.lua OnSave: the current level out of the maximum. */
export interface AcidLevelSaveState {
  current: number;
}

/**
 * acidlevel.lua's level: DoDelta clamps to 0..max and pushes acidleveldelta, and the pond's start/stop callbacks
 * follow acid and normal rain. Not ported: the isacidraining / israining watchers, the periodic DoAcidRainTick /
 * DoRainTick tasks and the inventory, perishable and health damage they apply.
 */
export class AcidLevel {
  readonly max = 100;
  current = 0;
  private acidTicking = false;
  private rainTicking = false;
  private onstartisacidrainingfn?: (inst: AcidLevelInst) => void;
  private onstopisacidrainingfn?: (inst: AcidLevelInst) => void;
  private onstartisrainingfn?: (inst: AcidLevelInst) => void;
  private onstopisrainingfn?: (inst: AcidLevelInst) => void;
  private readonly inst: AcidLevelInst;

  constructor(inst: AcidLevelInst) {
    this.inst = inst;
  }

  SetOnStartIsAcidRainingFn(fn: ((inst: AcidLevelInst) => void) | undefined): void {
    this.onstartisacidrainingfn = fn;
  }
  SetOnStopIsAcidRainingFn(fn: ((inst: AcidLevelInst) => void) | undefined): void {
    this.onstopisacidrainingfn = fn;
  }
  SetOnStartIsRainingFn(fn: ((inst: AcidLevelInst) => void) | undefined): void {
    this.onstartisrainingfn = fn;
  }
  SetOnStopIsRainingFn(fn: ((inst: AcidLevelInst) => void) | undefined): void {
    this.onstopisrainingfn = fn;
  }

  /** acidlevel.lua OnIsAcidRaining: the callbacks follow whether the tick task was running. */
  OnIsAcidRaining(isacidraining: boolean): void {
    if (isacidraining) {
      this.acidTicking = true;
      this.onstartisacidrainingfn?.(this.inst);
    } else if (this.acidTicking) {
      this.acidTicking = false;
      this.onstopisacidrainingfn?.(this.inst);
    }
  }

  /** acidlevel.lua OnIsRaining: the callbacks follow whether the rain tick task was running. */
  OnIsRaining(israining: boolean): void {
    if (israining) {
      this.rainTicking = true;
      this.onstartisrainingfn?.(this.inst);
    } else if (this.rainTicking) {
      this.rainTicking = false;
      this.onstopisrainingfn?.(this.inst);
    }
  }

  /** acidlevel.lua DoDelta: the clamped level, then acidleveldelta with both percentages. */
  DoDelta(delta: number): void {
    const old = this.current;
    this.current = Math.min(this.max, Math.max(0, this.current + delta));
    this.inst.PushEvent('acidleveldelta', { oldpercent: old / this.max, newpercent: this.current / this.max });
  }

  GetPercent(): number {
    return this.current / this.max;
  }

  SetPercent(percent: number): void {
    this.DoDelta(this.max * percent - this.current);
  }

  OnSave(): AcidLevelSaveState {
    return { current: this.current };
  }

  OnLoad(data?: AcidLevelSaveState): void {
    if (data?.current !== undefined && data.current !== this.current) {
      this.DoDelta(data.current - this.current);
    }
  }
}
