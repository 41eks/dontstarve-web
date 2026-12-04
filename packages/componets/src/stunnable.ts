import type { EventListening } from './entityEvents';
import type { GameTimeScheduler } from './gameTimeScheduler';
import { ComponentTimer } from './timer';

interface StunnableInst extends EventListening {
  PushEvent(name: string): void;
}

export class Stunnable {
  stun_threshold = 1000;
  stun_period = 5;
  stun_duration = 10;
  stun_resist = 150;
  stun_cooldown = 60;

  private readonly damage = new Map<number, number>();
  private readonly stun: ComponentTimer;
  private readonly cooldown: ComponentTimer;
  private readonly stopListening: () => void;
  readonly stunTimer;
  readonly cooldownTimer;

  private readonly inst: StunnableInst;
  private readonly scheduler: GameTimeScheduler;
  constructor(inst: StunnableInst, scheduler: GameTimeScheduler) {
    this.inst = inst;
    this.scheduler = scheduler;
    this.stun = new ComponentTimer(scheduler, () => inst.PushEvent('stun_finished'));
    this.cooldown = new ComponentTimer(scheduler, () => undefined);
    this.stunTimer = this.stun.snapshot;
    this.cooldownTimer = this.cooldown.snapshot;
    this.stopListening = inst.ListenForEvent('healthdelta', (_inst, data) => this.TakeDamage(data.amount));
  }

  Stun(): void {
    this.damage.clear();
    this.cooldown.start(this.stun_cooldown);
    this.stun_threshold += this.stun_resist;
    this.stun.start(this.stun_duration);
    this.inst.PushEvent('stunned');
  }

  TakeDamage(damage: number): void {
    if (this.cooldownTimer.value.status === 'scheduled') {
      return;
    }
    this.damage.set(this.scheduler.now, Math.abs(damage));
    if (this.GetDamageInPeriod() > this.stun_threshold) {
      this.Stun();
    }
  }

  GetDamageInPeriod(): number {
    let total = 0;
    for (const [time, damage] of this.damage) {
      if (time + this.stun_period > this.scheduler.now) {
        total += damage;
      } else {
        this.damage.delete(time);
      }
    }
    return total;
  }

  OnRemoveFromEntity(): void {
    this.stopListening();
    this.stun.stop();
    this.cooldown.stop();
    this.damage.clear();
  }
}
