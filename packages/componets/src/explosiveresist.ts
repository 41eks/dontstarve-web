import type { GameTimeScheduler } from './gameTimeScheduler';
import { ComponentTimer } from './timer';

export interface ExplosiveResistSave {
  resistance: number;
}

/** Resistance holds after a hit, then drains at a constant rate over game time. */
export class ExplosiveResist {
  maxresistdamage = 8000;
  decaytime = 8;
  decaydelay = 2;

  private resistance = 0;
  private readonly delay: ComponentTimer;
  private readonly decay: ComponentTimer;
  readonly delayTimer;
  readonly decayTimer;

  constructor(_inst: object, scheduler: GameTimeScheduler) {
    this.decay = new ComponentTimer(scheduler, () => {
      this.resistance = 0;
    });
    this.delay = new ComponentTimer(scheduler, () => this.decay.start(this.resistance * this.decaytime));
    this.delayTimer = this.delay.snapshot;
    this.decayTimer = this.decay.snapshot;
  }

  OnExplosiveDamage(damage: number): void {
    if (damage > 0) {
      const resistance = this.GetResistance();
      this.delay.start(this.decaydelay);
      this.SetResistance(resistance + damage / this.maxresistdamage);
    }
  }

  GetResistance(): number {
    const remaining = this.decay.remainingSeconds;
    return remaining === undefined ? this.resistance : Math.min(this.resistance, remaining / this.decaytime);
  }

  DoDelta(delta: number): void {
    this.SetResistance(this.GetResistance() + delta);
  }

  SetResistance(resistance: number): void {
    this.resistance = Math.max(0, Math.min(resistance, 1));
    if (this.resistance === 0) {
      this.delay.stop();
      this.decay.stop();
    } else if (this.delayTimer.value.status === 'scheduled') {
      this.decay.stop();
    } else {
      this.decay.start(this.resistance * this.decaytime);
    }
  }

  OnSave(): ExplosiveResistSave | undefined {
    const resistance = Math.floor(this.GetResistance() * 100 + Number.EPSILON * 100);
    return resistance >= 1 ? { resistance } : undefined;
  }

  OnLoad(data?: ExplosiveResistSave): void {
    this.delay.stop();
    this.SetResistance((data?.resistance ?? 0) * 0.01);
  }

  OnRemoveFromEntity(): void {
    this.SetResistance(0);
  }
}
