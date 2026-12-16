import { Vector3 } from 'three';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { BundleContainerInstance, BundleInstance, bundleContainerId } from '@dontstarve-web/prefab/bundle';
import { addComponent, removeComponent } from '@dontstarve-web/prefab/components';
import type { PlayerWithInventory } from '@dontstarve-web/prefab/player_common';
import type { PrefabEntityManager, PrefabInstance } from '@dontstarve-web/prefab/prefabInstance';
import { Bundler, type BundlerSave, type BundlerWorld } from '../packages/componets/src/bundler';

export type PlayerBundler = Bundler<ItemEntity, BundleContainerInstance, BundleInstance>;

/**
 * player_common.lua master_postinit AddComponent("bundler"): the player's bundling, its container spawned through the
 * shared manager and parented to the player, its items moved through the player's inventory.
 */
export function bindPlayerBundler(
  player: PlayerWithInventory,
  prefabs: Pick<PrefabEntityManager<string, PrefabInstance>, 'spawnAs'>,
  saved: BundlerSave | undefined,
  retain: (dispose: () => void) => void,
): PlayerBundler {
  const inventory = player.components.inventory;
  const spawnItem = (prefab: string, skinname: string | undefined) => {
    if (!inventory.hasItemSpec(prefab)) {
      return undefined;
    }
    const item = inventory.entities.create({ itemId: prefab, count: 1, ...(skinname ? { skinId: skinname } : {}) });
    inventory.configureItem(item);
    return item;
  };
  const world: BundlerWorld<ItemEntity, BundleContainerInstance, BundleInstance> = {
    spawnBundlingInst: prefab => prefabs.spawnAs(BundleContainerInstance, prefab, new Vector3()),
    setParent: bundlinginst => player.AddChild(bundlinginst),
    // SpawnPrefab(prefab, skinname, skin_id): skin_id is the item's server skin id, which is not ported.
    spawnItem: (prefab, skinname) => spawnItem(prefab, skinname),
    spawnWrapped: (prefab, skinname) => {
      const wrapped = spawnItem(prefab, skinname);
      return wrapped instanceof BundleInstance ? wrapped : (wrapped?.remove(), undefined);
    },
    removeItemBySlot: (bundlinginst, slot) => {
      const container = bundlinginst.components.container;
      const item = container.GetItemInSlot(slot);
      return item === null
        ? null
        : inventory.extract(
            { containerId: bundleContainerId(bundlinginst), slotKey: String(slot - 1) },
            item.components.stackable.stacksize,
            item,
          );
    },
  };
  const bundler = addComponent(player, 'bundler', Bundler<ItemEntity, BundleContainerInstance, BundleInstance>, world);
  if (saved !== undefined) {
    bundler.OnLoad(saved);
  }
  retain(() => removeComponent(player, 'bundler'));
  return bundler;
}
