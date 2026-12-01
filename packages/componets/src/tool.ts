import type { EventListening } from './entityEvents';
import type { WorkAction, WorkInst } from './workable';

/** tool.lua actions: work actions plus instruments' ACTIONS.PLAY. */
export type ToolAction = WorkAction | 'PLAY';

export interface ToolInst extends WorkInst {
  /** Returns the unsubscribe function. */
  ListenForEvent?: EventListening['ListenForEvent'];
  readonly components: {
    inventoryitem?: { readonly owner: { PushEvent(name: string, data: unknown): void } | null };
    rechargeable?: unknown;
  };
}

/** components/tool.lua: capability belongs to the item, independent of its prefab ID. */
export class Tool {
  private tough = false;
  private readonly actions = new Map<ToolAction, number>();
  private readonly inst: ToolInst;
  private readonly stopPercentListener?: () => void;
  constructor(inst: ToolInst) {
    this.inst = inst;
    inst.addTag('tool');
    // tool.lua PercentChanged: a depleted, non-rechargeable tool tells its owner it broke.
    this.stopPercentListener = inst.ListenForEvent?.('percentusedchange', (_inst, data) => {
      if (data.percent > 0 || inst.components.rechargeable) {
        return;
      }
      inst.components.inventoryitem?.owner?.PushEvent('toolbroke', { tool: inst });
    });
  }
  SetAction(action: ToolAction, effectiveness = 1): void {
    this.actions.set(action, effectiveness);
    this.inst.addTag(`${action}_tool`);
  }
  EnableToughWork(tough = true): void {
    this.tough = tough;
  }
  CanDoToughWork(): boolean {
    return this.tough;
  }
  CanDoAction(action: ToolAction): boolean {
    return this.actions.has(action);
  }
  GetEffectiveness(action: ToolAction): number {
    return this.actions.get(action) ?? 0;
  }
  dispose(): void {
    this.stopPercentListener?.();
    this.inst.removeTag('tool');
    for (const action of this.actions.keys()) {
      this.inst.removeTag(`${action}_tool`);
    }
    this.actions.clear();
  }
}
