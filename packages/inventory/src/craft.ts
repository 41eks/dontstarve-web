import type { InventorySlot, ItemSlot } from './slots';
import type { InventoryItems, InventoryRecipeDefinition, InventoryStack } from './types';

function cloneStack(stack: InventoryStack | null): InventoryStack | null {
  return stack ? { ...stack } : null;
}

function isProductStack(stack: InventoryStack, recipe: InventoryRecipeDefinition): boolean {
  return stack.itemId === recipe.productId && stack.skinId === recipe.productSkinId;
}

export interface CraftResult {
  items: InventoryItems;
  /** Product allocations after ingredient consumption, including reused ingredient slots. */
  products: readonly { slotIndex: number; count: number }[];
}

export function planCraft(
  recipe: InventoryRecipeDefinition,
  slots: readonly ItemSlot[],
  productStackLimit: (slotIndex: number) => number,
): CraftResult | null {
  if (!Number.isSafeInteger(recipe.productCount) || recipe.productCount <= 0) {
    return null;
  }

  if (recipe.requiredItems?.some(itemId => !slots.some(slot => slot.get()?.itemId === itemId))) {
    return null;
  }
  const next = slots.map(slot => cloneStack(slot.getEntity()?.snapshot() ?? null));
  if (
    next.some((stack, index) => {
      if (!stack) {
        return false;
      }
      const maxStack = slots[index].maxStack?.(stack.itemId);
      return (
        !Number.isSafeInteger(stack.count) ||
        stack.count <= 0 ||
        (maxStack !== undefined && (!Number.isSafeInteger(maxStack) || maxStack <= 0 || stack.count > maxStack))
      );
    })
  ) {
    return null;
  }

  for (const [itemId, amount] of Object.entries(recipe.ingredients)) {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return null;
    }
    let remaining = amount;

    for (let index = 0; index < next.length && remaining > 0; index += 1) {
      const stack = next[index];
      if (stack?.itemId !== itemId) {
        continue;
      }
      const consumed = Math.min(stack.count, remaining);
      const count = stack.count - consumed;
      next[index] = count === 0 ? null : { ...stack, count };
      remaining -= consumed;
    }

    if (remaining > 0) {
      return null;
    }
  }

  if (recipe.buffered) {
    return { items: next, products: [] };
  }

  const limits = slots.map((_, index) => {
    const limit = productStackLimit(index);
    return Number.isSafeInteger(limit) && limit > 0 ? limit : 0;
  });
  const products: { slotIndex: number; count: number }[] = [];
  let productsRemaining = recipe.productCount;
  for (let index = 0; index < slots.length && productsRemaining > 0; index += 1) {
    const stack = next[index];
    if (!stack || !isProductStack(stack, recipe)) {
      continue;
    }
    const available = limits[index] - stack.count;
    if (available <= 0) {
      continue;
    }
    const added = Math.min(productsRemaining, available);
    next[index] = { ...stack, count: stack.count + added };
    products.push({ slotIndex: index, count: added });
    productsRemaining -= added;
  }

  for (let index = 0; index < slots.length && productsRemaining > 0; index += 1) {
    const maxStack = limits[index];
    if (next[index] !== null || maxStack === 0) {
      continue;
    }
    const count = Math.min(productsRemaining, maxStack);
    next[index] = {
      itemId: recipe.productId,
      ...(recipe.productSkinId === undefined ? {} : { skinId: recipe.productSkinId }),
      count,
    };
    products.push({ slotIndex: index, count });
    productsRemaining -= count;
  }

  return productsRemaining === 0 ? { items: next, products } : null;
}

/** Returns inventory stacks followed by ingredient-only stacks, without changing the slots. */
export function craft(
  recipe: InventoryRecipeDefinition,
  slots: readonly InventorySlot[],
  ingredientSlots: readonly ItemSlot[] = [],
): InventoryItems | null {
  return (
    planCraft(
      recipe,
      [...slots, ...ingredientSlots],
      index => slots[index]?.maxStack(recipe.productId) ?? 0,
    )?.items.map(stack => {
      if (!stack) {
        return null;
      }
      const { entityId: _identity, ...state } = stack;
      return state;
    }) ?? null
  );
}
