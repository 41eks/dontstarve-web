import { WORLD_SCALE } from '@dontstarve-web/animation/units';
import type { Thief } from '../../componets/src/thief';
import type { ItemEntity } from '../../inventory/src/entity';
import { PrefabInstance } from '../../prefab/src/prefabInstance';

/**
 * actions.lua ACTIONS.STEAL.fn, on an item someone holds. Not ported: a target with an inventory of its own, whose
 * thief picks the item (no ported brain asks for it), and a dryer's DropItem.
 */
export function performStealAction(
  doer: PrefabInstance & { readonly components: { readonly thief: Thief } },
  target: ItemEntity,
  attack = false,
): boolean {
  const owner = target.components.inventoryitem.owner;
  // NOTES(JBK): Recheck the range in here because buffered actions will go through a stategraph and the target may have moved out of range before we get here from actions.
  const inrange = doer.GetDistanceSqToInst(target) < 16 * WORLD_SCALE ** 2; // 4*4 is default range above.
  if (!inrange) {
    return false;
  }

  if (owner instanceof PrefabInstance) {
    return doer.components.thief.StealItem(owner, target, attack);
  }
  return false;
}
