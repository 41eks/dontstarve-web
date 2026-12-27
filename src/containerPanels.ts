import type { InventoryStore, ItemEntity } from '@dontstarve-web/inventory';
import type { Object3D } from 'three';
import { isStoragePanelId, storagePanelDefinition } from '@dontstarve-web/prefab/containers';
import { prefabInstance } from '@dontstarve-web/prefab/prefabInstance';
import type { PlayerInstance } from '@dontstarve-web/prefab/player_common';
import { createChestInventoryPanel, type GameUiEventMap, type mountGameUi, type SlotItem } from '@dontstarve-web/ui';
import type { PlaceableBuildingInteractionChange, PlaceableBuildingPlacement } from './placeableBuilding';

interface ContainerPanelOptions {
  gameUi: Pick<ReturnType<typeof mountGameUi>, 'chestPanel' | 'cookPotPanel' | 'iceBoxPanel'>;
  inventory: Pick<InventoryStore, 'setStorageAccessible'> & Partial<Pick<InventoryStore, 'getContainer'>>;
  playerEntity: PlayerInstance;
  inventorySlotItem: (entity: ItemEntity) => SlotItem;
}

export function createContainerPanels({
  gameUi: { chestPanel, cookPotPanel, iceBoxPanel },
  inventory,
  playerEntity,
  inventorySlotItem,
}: ContainerPanelOptions) {
  const elements = [chestPanel, cookPotPanel, iceBoxPanel] as const;
  const onPanelClose = ({ detail: { containerId } }: GameUiEventMap['game:chest-close']) =>
    inventory.setStorageAccessible(containerId, false);
  for (const element of elements) {
    element.addEventListener('game:chest-close', onPanelClose);
  }

  const panelOptions = {
    toItem: inventorySlotItem,
    // Close the instance for the doer RUMMAGE opened it with.
    closeContainer: (model: Object3D) => {
      const components = prefabInstance(model)?.components;
      (components?.container ?? components?.container_proxy)?.Close(playerEntity);
    },
  };
  const chest = createChestInventoryPanel(chestPanel, panelOptions);
  const cookPot = createChestInventoryPanel(cookPotPanel, panelOptions);
  const iceBox = createChestInventoryPanel(iceBoxPanel, panelOptions);
  const panels = [chest, cookPot, iceBox];

  return {
    onContainerInteraction({ buildId, model, isOpen, containerId: address }: PlaceableBuildingInteractionChange): void {
      if (!isStoragePanelId(buildId)) {
        return;
      }
      // Furnaces, cook pots and the bundle container share the panel that has a widget button.
      const panel = storagePanelDefinition(buildId).button ? cookPot : buildId === 'icebox' ? iceBox : chest;
      const instance = prefabInstance(model);
      const containerId = address ?? (instance && `world:${buildId}:${String(instance.entityId)}`);
      const container = address ? inventory.getContainer?.(address) : instance?.components.container;
      if (!isOpen) {
        panel.close(model);
      } else if (containerId && container) {
        panel.open(model, buildId, { containerId, slots: container.slots });
      }
      if (containerId) {
        inventory.setStorageAccessible(containerId, isOpen);
      }
    },
    bindActions(dispatcher: Pick<PlaceableBuildingPlacement, 'performContainerAction'>): void {
      for (const panel of panels) {
        panel.bindActions({
          performContainerAction: (model, action) => dispatcher.performContainerAction(model, action, playerEntity),
        });
      }
    },
    dispose(): void {
      for (const element of elements) {
        element.removeEventListener('game:chest-close', onPanelClose);
      }
      for (const panel of panels) {
        panel.dispose();
      }
    },
  };
}
