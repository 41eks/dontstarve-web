interface Target {
  readonly isRemoved: boolean;
  onRemove(fn: () => void): () => void;
}

export class GroupTargeter<T extends Target = Target> {
  private readonly targets = new Map<T, number>();
  private readonly subscriptions = new Map<T, () => void>();
  weight_change = 0.1;
  min_chance = 0;
  max_chance = 0.7;
  chance_delta = 0.1;
  current_chance = 0;

  private readonly random: () => number;
  constructor(_inst: object, random: () => number = Math.random) {
    this.random = random;
  }

  get num_targets(): number {
    return this.targets.size;
  }

  GetTargets(): ReadonlyMap<T, number> {
    return this.targets;
  }

  IsTargeting(target?: T): boolean {
    return target !== undefined && this.targets.has(target);
  }

  AddTarget(target: T): void {
    if (target.isRemoved || this.targets.has(target)) {
      return;
    }
    const share = 1 / (this.num_targets + 1);
    let newWeight = this.num_targets === 0 ? 1 : 0;
    for (const [other, weight] of this.targets) {
      const remaining = weight * (1 - share);
      this.targets.set(other, remaining);
      newWeight += weight - remaining;
    }
    this.targets.set(target, newWeight);
    this.subscriptions.set(
      target,
      target.onRemove(() => this.RemoveTarget(target)),
    );
  }

  RemoveTarget(target: T): void {
    const weight = this.targets.get(target);
    if (weight === undefined) {
      return;
    }
    this.subscriptions.get(target)?.();
    this.subscriptions.delete(target);
    this.targets.delete(target);
    for (const [other, otherWeight] of this.targets) {
      this.targets.set(other, otherWeight + weight / this.num_targets);
    }
  }

  OnPickTarget(target?: T): void {
    if (this.num_targets <= 1) {
      return;
    }
    for (const [other, weight] of this.targets) {
      this.targets.set(
        other,
        other === target ? weight - this.weight_change : weight + this.weight_change / (this.num_targets - 1),
      );
    }
  }

  TryGetNewTarget(): T | undefined {
    if (this.random() < this.current_chance) {
      this.current_chance = this.min_chance;
      const target = this.SelectTarget();
      this.OnPickTarget(target);
      return target;
    }
    this.current_chance = Math.max(this.min_chance, Math.min(this.current_chance + this.chance_delta, this.max_chance));
    return undefined;
  }

  SelectTarget(): T | undefined {
    const selection = this.random();
    let total = 0;
    for (const [target, weight] of this.targets) {
      if (selection > total && selection <= total + weight) {
        return target;
      }
      total += weight;
    }
    return undefined;
  }

  OnRemoveFromEntity(): void {
    for (const stop of this.subscriptions.values()) {
      stop();
    }
    this.subscriptions.clear();
    this.targets.clear();
  }
}
