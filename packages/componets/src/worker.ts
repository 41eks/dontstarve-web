import type { WorkAction } from './workable';

/** Lua 1-4: components/worker.lua `Worker`: an entity that works without a tool. */
export class Worker<Inst extends object = object> {
  readonly inst: Inst;
  private readonly actions = new Map<WorkAction, number>();

  constructor(inst: Inst) {
    // Lua 2
    this.inst = inst;
  }

  /** Lua 6-8. */
  GetEffectiveness(action: WorkAction): number {
    // Lua 7
    return this.actions.get(action) ?? 0;
  }

  /** Lua 10-12. */
  SetAction(action: WorkAction, effectiveness?: number): void {
    // Lua 11
    this.actions.set(action, effectiveness ?? 1);
  }

  /** Lua 14-16. */
  CanDoAction(action: WorkAction): boolean {
    // Lua 15
    return this.actions.has(action);
  }
}
