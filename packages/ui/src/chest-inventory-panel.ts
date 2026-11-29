import type * as THREE from 'three';
import type { DstChestPanelElement } from './chest-panel';
import type { EntitySlots } from './slot/slot-binding';
import {
  buildingContainerDefinition,
  type ContainerButtonAction,
  type StorageBuildingId,
} from '@dontstarve-web/prefab/containers';
import definitions from '@dontstarve-web/prefab/definitions.json' with { type: 'json' };
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { SlotItem } from './slot/slot-model';
import type { GameUiEventMap } from './events';

export const CHEST_SLOT_COUNT = 9;
export const COOK_POT_SLOT_COUNT = 4;

/** The container a panel shows: its address and the slots the panel mirrors. */
export interface ChestPanelContents {
  containerId: string;
  slots: EntitySlots<ItemEntity>;
}

export interface ChestInventoryPanelController {
  open(model: THREE.Object3D, prefab: StorageBuildingId, contents: ChestPanelContents): void;
  close(model: THREE.Object3D): void;
  bindActions(dispatcher: ContainerActionDispatcher): void;
  dispose(): void;
}

/** Dispatch the open container's widget.buttoninfo action through the application. */
export interface ContainerActionDispatcher {
  performContainerAction(model: THREE.Object3D, action: ContainerButtonAction): boolean;
}

export interface ChestInventoryPanelOptions {
  toItem?: (item: ItemEntity) => SlotItem;
  /** The player closed the panel: the owner closes the model's container. */
  closeContainer: (model: THREE.Object3D) => void;
}

export function createChestInventoryPanel(
  element: DstChestPanelElement,
  { toItem, closeContainer }: ChestInventoryPanelOptions,
): ChestInventoryPanelController {
  let openModel: THREE.Object3D | undefined;
  let actions: ContainerActionDispatcher | undefined;
  let openButton: ContainerButtonAction | undefined;
  const pressButton = (event: GameUiEventMap['game:container-button']) => {
    const { containerId } = event.detail;
    if (!openModel || !openButton || element.slotContainer?.id !== containerId) {
      return;
    }
    actions?.performContainerAction(openModel, openButton);
  };
  element.addEventListener('game:container-button', pressButton);

  const close = () => {
    const model = openModel;
    openModel = undefined;
    if (model) {
      closeContainer(model);
    }
  };
  element.addEventListener('game:chest-close', close);

  return {
    bindActions(dispatcher) {
      actions = dispatcher;
    },
    dispose() {
      element.removeEventListener('game:container-button', pressButton);
      element.removeEventListener('game:chest-close', close);
      actions = undefined;
      openModel = undefined;
    },
    open(model, prefab, { containerId, slots }) {
      // One element shows one container at a time.
      if (openModel !== model && element.slotContainer) {
        element.close();
      }
      openModel = model;
      const container = buildingContainerDefinition(prefab);
      openButton = container.button?.action;
      element.open({
        containerId,
        slotCount: container.slotCount,
        columns: container.columns,
        panelArchive: container.panelArchive,
        hudPosition: container.hudPosition,
        slotGrid: container.slotGrid,
        singleItems: container.singleItems,
        slotBackground: container.slotBackground,
        button: container.button,
        title: definitions.animatedBuildings[prefab].buildLabel,
      });
      if (toItem) {
        element.bindContainer(slots, toItem);
      }
    },
    close(model) {
      if (openModel === model) {
        element.close();
      }
    },
  };
}
