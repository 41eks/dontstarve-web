import type { EventData, EventListening } from './entityEvents';

export class HealthTrigger<Inst extends EventListening> {
  private readonly triggers = new Map<number, (inst: Inst) => void>();
  private readonly stop: () => void;

  private readonly inst: Inst;
  constructor(inst: Inst) {
    this.inst = inst;
    this.stop = inst.ListenForEvent('healthdelta', (_inst, data) => this.OnHealthDelta(data));
  }

  AddTrigger(amount: number, fn: (inst: Inst) => void): void {
    this.triggers.set(amount, fn);
  }

  OnHealthDelta({ oldpercent, newpercent }: EventData<'healthdelta'>): void {
    const crossed = [...this.triggers.keys()].filter(
      threshold =>
        (oldpercent > threshold && newpercent <= threshold) || (oldpercent < threshold && newpercent >= threshold),
    );
    crossed.sort((a, b) => (oldpercent > newpercent ? b - a : a - b));
    for (const threshold of crossed) {
      this.triggers.get(threshold)?.(this.inst);
    }
  }

  OnRemoveFromEntity(): void {
    this.stop();
    this.triggers.clear();
  }
}
