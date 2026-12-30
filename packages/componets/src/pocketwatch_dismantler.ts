import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { ItemEntity } from '../../inventory/src/entity';
import { getRecipe } from './recipes';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** Lua's `success, reason`: `{ ok: false, reason }` is `false, reason`. */
export type CanDismantleResult = boolean | { readonly ok: false; readonly reason: string };

/** The grand owner a dismantled watch's parts go to: a player's inventory or a container. */
interface PartsReceiver {
  GiveItem(item: ItemEntity): unknown;
}

/** Lua 1-3: components/pocketwatch_dismantler.lua `PocketWatch_Dismantler`. */
export class PocketWatch_Dismantler<Inst extends object = object> {
  readonly inst: Inst;

  constructor(inst: Inst) {
    this.inst = inst;
  }

  /** Lua 5-14. */
  CanDismantle(target: ItemEntity, doer: { hasTag(tag: string): boolean }): CanDismantleResult {
    // Lua 6-8
    if (target.components.rechargeable !== undefined && !target.components.rechargeable.IsCharged()) {
      return { ok: false, reason: 'ONCOOLDOWN' };
    }
    // Lua 9-13
    return doer.hasTag('clockmaker');
  }

  /** Lua 16-42. */
  Dismantle(target: ItemEntity, doer: PrefabInstance): void {
    // Lua 17
    const owner = target.components.inventoryitem.GetGrandOwner();
    // Lua 18. The components a holder may have, which ItemHolder does not name.
    const components = owner?.components as { inventory?: PartsReceiver; container?: PartsReceiver } | undefined;
    const receiver = owner?.hasTag('pocketdimension_container')
      ? undefined
      : (components?.inventory ?? components?.container);
    // Lua 19: pt is where the parts drop from; a receiver that is full drops them at its own inst.
    const pt = doer.getPosition();
    // Not ported (Lua 21-26): itemmimic, which is not ported.
    //   if target.components.itemmimic then
    //     if doer and doer.SoundEmitter then
    //       doer.SoundEmitter:PlaySound("dontstarve/creatures/monkey/poopsplat")
    //     end
    //     target.components.itemmimic:TurnEvil(doer)
    //   else
    // Lua 28
    const recipe = getRecipe(target.prefab);
    const { lootdropper } = target.components;
    const loot = recipe && lootdropper ? lootdropper.GetFullRecipeLoot(recipe) : [];
    // Lua 29
    SpawnPrefab('brokentool', pt);
    // Lua 31-32
    for (const prefab of loot) {
      // conventions-allow prefab-id-branch: pocketwatch_dismantler.lua compares the same prefab.
      if (prefab !== 'nightmarefuel') {
        // Lua 33-37
        const item = receiver && doer.worldServices?.spawnItem?.({ itemId: prefab, count: 1 });
        if (receiver && item) {
          receiver.GiveItem(item);
        } else {
          lootdropper?.SpawnLootPrefab(prefab, pt);
        }
      }
    }
    // Lua 40
    target.remove();
  }
}
