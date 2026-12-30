import { Vector3 } from 'three';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { BundleContainerInstance, BundleInstance, bundleContainerId } from '@dontstarve-web/prefab/bundle';
import { addComponent, removeComponent } from '@dontstarve-web/prefab/components';
import type { PlayerWithInventory } from '@dontstarve-web/prefab/player_common';
import type { PrefabEntityManager, PrefabInstance } from '@dontstarve-web/prefab/prefabInstance';
import { Bundler, type BundlerWorld } from '../packages/componets/src/bundler';

export type PlayerBundler = Bundler<ItemEntity, BundleContainerInstance, BundleInstance>;

/**
 * player_common.lua master_postinit AddComponent("bundler"): the player's bundling, its container spawned through the
 * shared manager and parented to the player, its items moved through the player's inventory.
 */
export function bindPlayerBundler(
  player: PlayerWithInventory,
  prefabs: Pick<PrefabEntityManager<string, PrefabInstance>, 'spawnAs'>,
  retain: (dispose: () => void) => void,
): PlayerBundler {
  const inventory = player.components.inventory;
  const world: BundlerWorld<ItemEntity, BundleContainerInstance> = {
    spawnBundlingInst: prefab => prefabs.spawnAs(BundleContainerInstance, prefab, new Vector3()),
    setParent: bundlinginst => player.AddChild(bundlinginst),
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
  retain(() => removeComponent(player, 'bundler'));
  return bundler;
}
