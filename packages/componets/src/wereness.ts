import type { PrefabInstance } from '../../prefab/src/prefabInstance';

export interface WerenessSave {
  current: number;
  mode?: string;
}

// Not ported (Lua 1-13): replica only. The badge reads current and rate itself.
// function oncurrent(self: Wereness, current: number): void {
//   // Lua 3: assert(current >= 0 and current <= 255, "Player currentwereness out of range: "..tostring(current))
//   // Lua 4: self.inst.player_classified.currentwereness:set(math.ceil(current))
// }
// function onrate(self: Wereness, rate: number): void {
//   // Lua 10: assert(rate <= 0 and rate >= -10, "Player wereness rate out of range: "..tostring(rate))
//   // Lua 11: self.inst.player_classified.werenessdrainrate:set(math.floor(.5 - 6.3 * rate))
// }

/** Lua 15-36: components/wereness.lua `Wereness`, Woodie's were meter. */
export class Wereness {
  readonly inst: PrefabInstance;
  /** Lua 28-30 makes it read-only for a player. */
  readonly max = 100;
  current = 0;
  private _old = this.current;
  rate = 0;
  private draining = false;
  private weremode?: string;

  constructor(inst: PrefabInstance) {
    this.inst = inst;
    // Lua 19
    inst.addTag('wereness');
  }

  /** Lua 38-40. */
  SetWereMode(weremode: string | undefined): void {
    this.weremode = weremode;
  }

  /** Lua 42-44. */
  GetWereMode(): string | undefined {
    return this.weremode;
  }

  /** Lua 46-48. */
  SetDrainRate(rate: number): void {
    this.rate = rate;
  }

  /** Lua 50-55. */
  StartDraining(): void {
    if (!this.draining && this.current > 0) {
      this.draining = true;
      this.inst.StartUpdatingComponent(this);
    }
  }

  /** Lua 57-62. */
  StopDraining(): void {
    if (this.draining) {
      this.draining = false;
      this.inst.StopUpdatingComponent(this);
    }
  }

  /** Lua 64-74. */
  DoDelta(delta: number, overtime?: boolean): void {
    const old = this._old;
    // Lua 66-67
    this.current = Math.max(0, Math.min(this.current + delta, this.max));
    this._old = this.current;
    // Lua 69-71
    if (this.current <= 0) {
      this.StopDraining();
    }
    // Lua 73
    this.inst.PushEvent('werenessdelta', {
      oldpercent: old / this.max,
      newpercent: this.current / this.max,
      overtime,
    });
  }

  /** Lua 76-78. */
  GetPercent(): number {
    return this.current / this.max;
  }

  /** Lua 80-83. */
  SetPercent(percent: number, overtime?: boolean): void {
    this.current = this.max * percent;
    this.DoDelta(0, overtime);
  }

  /** Lua 85-89. */
  OnUpdate(dt: number): void {
    if (this.rate !== 0 && dt !== 0) {
      this.DoDelta(this.rate * dt, true);
    }
  }

  /** Lua 91-96. */
  OnSave(): WerenessSave | undefined {
    return this.current > 0 ? { current: this.current, mode: this.weremode } : undefined;
  }

  /** Lua 98-105. */
  OnLoad(data: Partial<WerenessSave>): void {
    if (data.current !== undefined && data.current > 0) {
      this.weremode = data.mode;
      this.current = data.current;
      this.StartDraining();
      this.DoDelta(0, true);
    }
  }

  // Not ported: a diagnostic string.
  // /** Lua 107-109. */
  // GetDebugString(): string {
  //   // Lua 108: return string.format("%.2f/%.2f (%s%.2f/s)", self.current, self.max, ((not self.draining or self.rate == 0) and "-") or (self.rate >= 0 and "+") or "", not self.draining and 0 or self.rate)
  //   return TODO<string>(108);
  // }
}
