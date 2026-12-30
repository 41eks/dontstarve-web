import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '../../animation/src/units';
import { TheSim } from '../../prefab/src/TheSim';
import type { LuaFn } from './luaFn';

/** instrument.lua NOTAGS. */
const NOTAGS: readonly string[] = ['FX', 'DECOR', 'INLIMBO'];

/** instrument.lua onheard(listener, musician, inst): the only callback whose first argument is not the instrument. */
export type InstrumentOnHeardFn<Inst, Musician, Listener> = LuaFn<[listener: Listener, musician: Musician, inst: Inst]>;
export type InstrumentOnPlayedFn<Inst, Musician> = LuaFn<[inst: Inst, musician: Musician]>;
export type InstrumentOnFinishedPlayingFn<Inst, Musician> = LuaFn<[inst: Inst, musician: Musician]>;

/** components/instrument.lua: onplayed, then onheard for every entity in range, then onfinishedplaying. */
export class Instrument<Musician extends { getPosition(): Vector3 }, Listener, Inst = unknown> {
  /** In DST units. */
  range = 15;
  private onheard?: InstrumentOnHeardFn<Inst, Musician, Listener>;
  private onplayed?: InstrumentOnPlayedFn<Inst, Musician>;
  private onfinishedplaying?: InstrumentOnFinishedPlayingFn<Inst, Musician>;
  private readonly inst: Inst;

  constructor(inst: Inst) {
    this.inst = inst;
  }

  dispose(): void {
    /* no timers or subscriptions */
  }

  SetRange(range: number): void {
    this.range = range;
  }
  SetOnHeardFn(fn: InstrumentOnHeardFn<Inst, Musician, Listener> | undefined): void {
    this.onheard = fn;
  }
  SetOnPlayedFn(fn: InstrumentOnPlayedFn<Inst, Musician> | undefined): void {
    this.onplayed = fn;
  }
  SetOnFinishedPlayingFn(fn: InstrumentOnFinishedPlayingFn<Inst, Musician> | undefined): void {
    this.onfinishedplaying = fn;
  }

  Play(musician: Musician): boolean {
    this.onplayed?.(this.inst, musician);
    if (this.onheard) {
      const self: unknown = this.inst; // listeners are entities like the instrument; only identity is compared
      const { x, y, z } = musician.getPosition();
      for (const listener of TheSim.FindEntities<Listener>(x, y, z, dstUnitsToWorld(this.range), undefined, NOTAGS)) {
        if (listener !== self) {
          this.onheard(listener, musician, this.inst);
        }
      }
    }
    this.onfinishedplaying?.(this.inst, musician);
    return true;
  }
}
