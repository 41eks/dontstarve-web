import type { EventData, EventListening } from './entityEvents';

export class DamageTracker<Inst extends EventListening> {
  damage_done = 0;
  damage_threshold = 2500;
  damage_threshold_fn?: (inst: Inst) => void;
  private enabled = false;
  private readonly stopListening: () => void;

  private readonly inst: Inst;
  constructor(inst: Inst) {
    this.inst = inst;
    this.stopListening = inst.ListenForEvent('healthdelta', (_inst, data) => this.OnHealthDelta(data));
  }

  Start(): void {
    this.enabled = true;
  }

  Stop(): void {
    this.enabled = false;
  }

  OnHealthDelta({ amount }: Pick<EventData<'healthdelta'>, 'amount'>): void {
    if (!this.enabled) {
      return;
    }
    const previous = this.damage_done;
    this.damage_done += Math.abs(amount);
    if (previous < this.damage_threshold && this.damage_done >= this.damage_threshold) {
      this.damage_threshold_fn?.(this.inst);
    }
  }

  OnRemoveFromEntity(): void {
    this.Stop();
    this.stopListening();
  }
}
