import type { ItemEntity } from '../../inventory/src/entity';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

interface BaitTrap {
  RemoveBait(): void;
  BaitTaken(target?: PrefabInstance): void;
}

/** Lua 1–5. */
function OnRemove(inst: ItemEntity): void {
  inst.components.bait?.trap?.RemoveBait();
}

/** Lua 7–11. */
function OnEaten(inst: ItemEntity, data: { eater: unknown }): void {
  const target = data.eater;
  // Eater sends a live entity to the bait; the typed trap boundary accepts that same entity.
  inst.components.bait?.trap?.BaitTaken(target as PrefabInstance);
}

/** Lua 13–19. */
function OnStolen(inst: ItemEntity, data: { thief: PrefabInstance }): void {
  const trap = inst.components.bait?.trap;
  if (trap) {
    trap.BaitTaken(data.thief);
  } else if (!inst.isRemoved && !inst.components.inventoryitem.owner) {
    data.thief.components.inventory?.GiveItem(inst);
  }
}

/** Lua 21–36. */
export class Bait {
  trap?: BaitTrap;
  private readonly stop: readonly (() => void)[];

  constructor(inst: ItemEntity) {
    this.stop = [
      inst.ListenForEvent('onremove', OnRemove),
      inst.ListenForEvent('onpickup', OnRemove),
      inst.ListenForEvent('oneaten', OnEaten),
      inst.ListenForEvent('onstolen', OnStolen),
    ];
  }

  /** Lua 42–44. */
  IsFree(): boolean {
    return this.trap === undefined;
  }

  OnRemoveFromEntity(): void {
    this.stop.forEach(stop => stop());
  }
}
