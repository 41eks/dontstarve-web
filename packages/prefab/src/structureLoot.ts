import type { LootInst, LootSpawn } from '../../componets/src/lootdropper';
import type { PrefabWorldContext } from './worldContext';

/**
 * The structure lootdropper's spawn: the world's item spawning services; loot rules stay in the component,
 * which throws the returned item. A world without those services drops and throws the loot itself.
 */
export function spawnStructureLoot(inst: LootInst & { worldServices?: Partial<PrefabWorldContext> }): LootSpawn {
  return (prefab, position, skinId) => {
    const world = inst.worldServices;
    if (world?.spawnItem && world.dropItem) {
      const item = world.spawnItem({ itemId: prefab, count: 1, ...(skinId ? { skinId } : {}) });
      world.dropItem(item, position);
      return item;
    }
    world?.dropLoot?.([{ itemId: prefab, count: 1, ...(skinId ? { skinId } : {}) }], position);
    return undefined;
  };
}
