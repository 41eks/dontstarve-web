import { ComponentTimer } from './timer';

export interface WorldSettingsTimerEntry {
  timeleft: number;
  paused: boolean;
  blocklongupdate?: boolean;
  initial_time?: number;
}

export interface WorldSettingsTimerSave<Name extends string = string> {
  timers: Partial<Record<Name, WorldSettingsTimerEntry>>;
}

interface WorldTimer {
  timer: ComponentTimer;
  maximum: number;
  enabled: boolean;
  initialTime?: number;
  blockLongUpdate?: boolean;
}

/** worldsettingstimer.lua: named timers persist fractions of the tuning period. */
export class WorldSettingsTimer<Name extends string = string> {
  private readonly timers = new Map<Name, WorldTimer>();
  private readonly saved = new Map<Name, WorldSettingsTimerEntry>();

  readonly inst: object;

  constructor(inst: object) {
    // Lua 2
    this.inst = inst;
  }

  AddTimer(name: Name, maximum: number, enabled: boolean, finish: () => void): void {
    if (this.timers.has(name)) {
      throw new Error(`Cannot register world settings timer ${name}`);
    }
    const timer = new ComponentTimer(finish);
    this.timers.set(name, { timer, maximum, enabled });
    const saved = this.saved.get(name);
    if (saved) {
      this.restore(name, saved);
      this.saved.delete(name);
    }
  }

  ActiveTimerExists(name: Name): boolean {
    return this.timers.get(name)?.timer.remainingSeconds !== undefined || this.saved.has(name);
  }

  StartTimer(name: Name, seconds: number, paused = false, initialTime = seconds, blockLongUpdate?: boolean): void {
    const entry = this.timers.get(name);
    if (!entry || this.ActiveTimerExists(name)) {
      return;
    }
    entry.initialTime = initialTime;
    entry.blockLongUpdate = blockLongUpdate;
    if (paused || !entry.enabled) {
      entry.timer.restorePaused(seconds);
    } else {
      entry.timer.start(seconds);
    }
  }

  /** Lua 87-101 */
  StopTimer(name: Name): void {
    const entry = this.timers.get(name);
    if (entry?.timer.remainingSeconds === undefined) {
      return;
    }
    entry.timer.stop();
    entry.initialTime = undefined;
  }

  /** Lua 142-149 */
  GetTimeLeft(name: Name): number | undefined {
    return this.timers.get(name)?.timer.remainingSeconds;
  }

  PauseTimer(name: Name): void {
    const entry = this.timers.get(name);
    if (entry?.timer.remainingSeconds !== undefined) {
      entry.blockLongUpdate = undefined;
      entry.timer.pause();
    }
  }

  ResumeTimer(name: Name): void {
    const entry = this.timers.get(name);
    if (entry?.enabled && entry.timer.snapshot.value.status === 'paused') {
      entry.timer.start(entry.timer.remainingSeconds!);
      entry.blockLongUpdate = undefined;
    }
  }

  SetTimeLeft(name: Name, seconds: number): void {
    const entry = this.timers.get(name);
    if (!entry?.enabled || entry.timer.remainingSeconds === undefined) {
      return;
    }
    if (entry.timer.snapshot.value.status === 'paused') {
      entry.timer.restorePaused(seconds);
    } else {
      entry.timer.start(seconds);
    }
  }

  private restore(name: Name, saved: WorldSettingsTimerEntry): void {
    const entry = this.timers.get(name)!;
    entry.timer.stop();
    this.StartTimer(name, saved.timeleft * entry.maximum, saved.paused, saved.initial_time, saved.blocklongupdate);
  }

  OnSave(): WorldSettingsTimerSave<Name> | undefined {
    const timers: WorldSettingsTimerSave<Name>['timers'] = {};
    for (const [name, saved] of this.saved) {
      timers[name] = structuredClone(saved);
    }
    for (const [name, entry] of this.timers) {
      const seconds = entry.timer.remainingSeconds;
      if (seconds !== undefined) {
        timers[name] = {
          timeleft: entry.maximum ? seconds / entry.maximum : 0,
          paused: entry.timer.snapshot.value.status === 'paused',
          ...(entry.initialTime !== undefined ? { initial_time: entry.initialTime } : {}),
          ...(entry.blockLongUpdate !== undefined ? { blocklongupdate: entry.blockLongUpdate } : {}),
        };
      }
    }
    return Object.keys(timers).length ? { timers } : undefined;
  }

  OnLoad(data: WorldSettingsTimerSave<Name>): void {
    this.saved.clear();
    for (const name of Object.keys(data.timers) as Name[]) {
      const saved = data.timers[name]!;
      if (this.timers.has(name)) {
        this.restore(name, saved);
      } else {
        this.saved.set(name, structuredClone(saved));
      }
    }
  }

  dispose(): void {
    for (const { timer } of this.timers.values()) {
      timer.stop();
    }
  }
}
