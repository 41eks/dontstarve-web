import * as THREE from 'three';
import { expect, it, vi } from 'vitest';

import {
  createSignal,
  getWatchWorldContent,
  type GetWatchWorldContent,
  type WorldContentEnvironment,
} from '@dontstarve-web/signals';
import { createEmptyEntity, prefabInstance } from '../../packages/prefab/src/prefabInstance';
import { buildingContainerId, createBuildingContainer } from '../../packages/prefab/src/containers';
import { MakeBuildingContainer } from '../../packages/prefab/src/building';
import { DefaultBurntStructureFn } from '../../packages/prefab/src/standardcomponents';
import type { PrefabWorldContext } from '../../packages/prefab/src/worldContext';
import { withEntity } from '../fixtures/entityFixture';
import type { PlayerInstance } from '../../packages/prefab/src/player_common';
import { createChestInventoryPanel } from '../../packages/ui/src/chest-inventory-panel';
import type { DstChestPanelElement } from '../../packages/ui/src/chest-panel';
import type { GameUiElements } from '../../packages/ui/src';

it('opens the chest at its Lua HUD offset and closes the container when the panel closes', () => {
  class ChestPanel extends EventTarget {
    slotContainer?: { id: string };
    readonly open = vi.fn(({ containerId }: { containerId: string }) => {
      this.slotContainer = { id: containerId };
    });
    close() {
      this.slotContainer = undefined;
      this.dispatchEvent(new Event('game:chest-close'));
    }
  }
  const element = new ChestPanel();
  const { instance, display } = createEmptyEntity('treasurechest');
  const opener = prefabInstance(withEntity(new THREE.Group(), 'waxwell'))!;
  const container = createBuildingContainer('treasurechest', instance);
  const closeContainer = vi.fn(() => container.Close(opener));
  const controller = createChestInventoryPanel(element as unknown as DstChestPanelElement, { closeContainer });
  container.onclosefn = () => controller.close(display.model);
  try {
    instance.entityId = 'chest';
    container.Open(opener);
    controller.open(display.model, 'treasurechest', {
      containerId: buildingContainerId('treasurechest', instance.entityId),
      slots: container.slots,
    });
    expect(element.open).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ hudPosition: { x: 0, y: 200 }, slotCount: 9 }),
    );
    element.close();
    expect(closeContainer).toHaveBeenCalledExactlyOnceWith(display.model);
    expect(container.IsOpen()).toBe(false);
  } finally {
    controller.dispose();
    container.dispose();
    opener.remove();
    instance.remove();
    display.dispose();
  }
});

it('uses the cook pot HUD offset and dispatches its button as the opener', async () => {
  class ContainerPanel extends EventTarget {
    slotContainer?: { id: string };
    bindContainer() {}
    readonly open = vi.fn(({ containerId }: { containerId: string }) => {
      this.slotContainer = { id: containerId };
    });
    close() {
      this.slotContainer = undefined;
    }
  }

  vi.stubGlobal('HTMLElement', EventTarget);
  vi.stubGlobal('document', { baseURI: 'http://game.test/' });
  try {
    const { createContainerPanels } = await import('../../src/containerPanels');
    const cookPotPanel = new ContainerPanel();
    const playerEntity = prefabInstance<PlayerInstance>(withEntity(new THREE.Group(), 'wilson'))!;
    const { instance, display } = createEmptyEntity('cookpot');
    instance.entityId = 'pot';
    const container = createBuildingContainer('cookpot', instance);
    const gameUi = {
      chestPanel: new ContainerPanel(),
      cookPotPanel,
      iceBoxPanel: new ContainerPanel(),
    } as unknown as Pick<GameUiElements, 'chestPanel' | 'cookPotPanel' | 'iceBoxPanel'>;
    const panels = createContainerPanels({
      gameUi,
      inventory: { setStorageAccessible: vi.fn() },
      playerEntity,
      inventorySlotItem: vi.fn(),
    });
    const performContainerAction = vi.fn(() => true);
    panels.bindActions({ performContainerAction });
    try {
      container.Open(playerEntity);
      panels.onContainerInteraction({ buildId: 'cookpot', model: display.model, isOpen: true });
      expect(cookPotPanel.open).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          panelArchive: 'ui_cookpot_1x4.zip',
          columns: 1,
          slotCount: 4,
          hudPosition: { x: 200, y: 0 },
          slotGrid: { x: 0, y: 108, columnSpacing: 0, rowSpacing: 72 },
        }),
      );

      cookPotPanel.dispatchEvent(
        new CustomEvent('game:container-button', { detail: { containerId: 'world:cookpot:pot' } }),
      );
      expect(performContainerAction).toHaveBeenCalledExactlyOnceWith(display.model, 'COOK', playerEntity);
    } finally {
      panels.dispose();
      container.dispose();
      playerEntity.remove();
      instance.remove();
      display.dispose();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it('closes the panel of a burnt building through its container, after dropping the contents', () => {
  const onContainerInteraction = vi.fn();
  const world = {
    playerpositions: createSignal<THREE.Vector3[]>([]),
    scheduler: {},
  } as unknown as WorldContentEnvironment;
  const { instance, display } = createEmptyEntity('treasurechest');
  instance.entityId = 'chest';
  const burnable = { canlight: true };
  (instance.components as { burnable?: unknown }).burnable = burnable;
  const watch: GetWatchWorldContent = (key, registerCleanup, options) =>
    getWatchWorldContent(key, registerCleanup, world, options);
  const container = MakeBuildingContainer(instance, 'treasurechest', {
    onContainerInteraction,
    getWatchWorldContent: watch,
  } as unknown as PrefabWorldContext);
  const opener = prefabInstance(withEntity(new THREE.Group(), 'waxwell'))!;
  container.Open(opener);
  expect(onContainerInteraction).toHaveBeenLastCalledWith(
    expect.objectContaining({ isOpen: true, model: display.model }),
  );
  DefaultBurntStructureFn(instance);
  expect(onContainerInteraction).toHaveBeenLastCalledWith(
    expect.objectContaining({ isOpen: false, model: display.model }),
  );
  expect(burnable.canlight).toBe(false);
  expect(instance.components.container).toBeUndefined();
  opener.remove();
  instance.remove();
  display.dispose();
});
