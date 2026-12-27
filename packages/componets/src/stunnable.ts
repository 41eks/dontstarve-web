import type { EventListening } from './entityEvents';
import { GetTime } from './gameTimeScheduler';

interface StunnableInst extends EventListening {
  PushEvent(name: 'stunned' | 'stun_finished'): void;
  DoTaskInTime(time: number, fn: () => void): unknown;
}

/** Lua 1-14: components/stunnable.lua, stunned by enough damage within a period. */
export class Stunnable {
  // Lua 5-10
  stun_threshold = 1000;
  stun_period = 5;
  stun_duration = 10;
  stun_resist = 150;
  stun_cooldown = 60;
  valid_stun_time = 0;

  // Lua 4
  private readonly damage = new Map<number, number>();
  private readonly stopListening: () => void;
  private readonly inst: StunnableInst;

  constructor(inst: StunnableInst) {
    // Lua 2
    this.inst = inst;
    // Lua 12
    this.stopListening = inst.ListenForEvent('healthdelta', (_inst, data) => this.TakeDamage(data.amount));
  }

  /** Lua 15-21. */
  Stun(): void {
    // Lua 16-18
    this.damage.clear();
    this.valid_stun_time = GetTime() + this.stun_cooldown;
    this.stun_threshold = this.stun_threshold + this.stun_resist;
    // Lua 19-20
    this.inst.PushEvent('stunned');
    this.inst.DoTaskInTime(this.stun_duration, () => this.inst.PushEvent('stun_finished'));
  }

  /** Lua 23-31. */
  TakeDamage(damage: number): void {
    // Lua 24
    if (GetTime() < this.valid_stun_time) {
      return;
    }
    // Lua 26
    this.damage.set(GetTime(), Math.abs(damage));
    // Lua 28-30
    if (this.GetDamageInPeriod() > this.stun_threshold) {
      this.Stun();
    }
  }

  /** Lua 33-51. */
  GetDamageInPeriod(): number {
    let total = 0;
    for (const [time, damage] of this.damage) {
      if (time + this.stun_period > GetTime()) {
        total += damage;
      } else {
        this.damage.delete(time);
      }
    }
    return total;
  }

  OnRemoveFromEntity(): void {
    this.stopListening();
    this.damage.clear();
  }
}
