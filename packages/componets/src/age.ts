import type { GameTimeScheduler } from './gameTimeScheduler';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

export interface AgeSave {
  age: number;
  ispaused?: true;
}

/** age.lua 25-36. World time is already paused with the simulation. */
export class Age {
  private saved_age = 0;
  private paused_time = 0;
  private readonly spawntime: number;
  private last_pause_time?: number;
  readonly inst: PrefabInstance;
  private readonly scheduler: GameTimeScheduler;
  constructor(inst: PrefabInstance, scheduler: GameTimeScheduler) {
    this.inst = inst;
    this.scheduler = scheduler;
    this.spawntime = scheduler.now;
    // Not ported (Lua 33-34): network age and account achievements. self:RestartPeriodicSync()
  }
  // Lua 50-60
  GetAge(): number {
    return this.saved_age + ((this.last_pause_time ?? this.scheduler.now) - this.spawntime) - this.paused_time;
  }
  GetAgeInDays(): number {
    return Math.floor(this.GetAge() / 480);
  }
  GetDisplayAgeInDays(): number {
    return this.GetAgeInDays() + 1;
  }
  // Lua 62-75
  PauseAging(): void {
    this.last_pause_time ??= this.scheduler.now;
  }
  ResumeAging(): void {
    if (this.last_pause_time !== undefined) {
      this.paused_time += this.scheduler.now - this.last_pause_time;
      this.last_pause_time = undefined;
    }
  }
  // Lua 77-83
  OnSave(): AgeSave {
    return { age: this.GetAge(), ...(this.last_pause_time === undefined ? {} : { ispaused: true }) };
  }
  // Lua 102-112
  OnLoad(data?: AgeSave): void {
    if (data) {
      this.saved_age = data.age;
      if (data.ispaused) {
        this.last_pause_time = this.spawntime;
      }
    }
  }
}
