import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';

import {
  createSignal,
  getWatchWorldContent,
  type GetWatchWorldContent,
  type WorldContentEnvironment,
} from '@dontstarve-web/signals';
import { createEmptyEntity, prefabInstance } from '../../packages/prefab/src/prefabInstance';
import {
  buildingContainerId,
  containerPanelAnchor,
  createBuildingContainer,
} from '../../packages/prefab/src/containers';
import { MakeBuildingContainer } from '../../packages/prefab/src/building';
import { DefaultBurntStructureFn } from '../../packages/prefab/src/standardcomponents';
import type { PrefabWorldContext, WorldContext } from '../../packages/prefab/src/worldContext';
import { withEntity } from '../fixtures/entityFixture';
import { PLAYER_COLLIDER_RADIUS, type PlayerInstance } from '../../packages/prefab/src/player_common';
import { createChestInventoryPanel } from '../../packages/ui/src/chest-inventory-panel';
import type { DstChestPanelElement } from '../../packages/ui/src/chest-panel';
import type { GameUiElements } from '../../packages/ui/src';

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
const player = new THREE.Group();
const canvas = {
  getBoundingClientRect: () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 800,
    width: 800,
    height: 800,
    toJSON: () => ({}),
  }),
};

beforeEach(() => {
  player.clear();
  player.position.set(0, 0, 0);
  camera.position.set(0, 8, 20);
  camera.lookAt(0, 2, 0);
  camera.updateMatrixWorld();
});

it.each(['treasurechest'] as const)(
  'anchors the %s panel above the moving player and keeps it visible through closing',
  async prefab => {
    const element = Object.assign(new EventTarget(), {
      hidden: true,
      isClosing: false,
      slotContainer: undefined as { id: string } | undefined,
      setAnchor: vi.fn(),
      open({ containerId }: { containerId: string }) {
        this.slotContainer = { id: containerId };
      },
      close() {
        this.slotContainer = undefined;
        this.isClosing = true;
        (this as unknown as EventTarget).dispatchEvent(new Event('game:chest-close'));
      },
    });
    // The world republishes player positions; the panel follows that signal instead of a per-frame task.
    const playerpositions = createSignal<THREE.Vector3[]>([]);
    const world = { playerpositions, scheduler: {} } as unknown as WorldContentEnvironment;
    const republish = () => playerpositions.set([player.position.clone()]);
    let opener: ReturnType<typeof prefabInstance>;
    const closeContainer = vi.fn((model: THREE.Object3D) => prefabInstance(model)?.components.container?.Close(opener));
    const controller = createChestInventoryPanel(element as unknown as DstChestPanelElement, {
      camera,
      canvas,
      player,
      closeContainer,
      getWatchWorldContent: (key, registerCleanup, options) =>
        getWatchWorldContent(key, registerCleanup, world, options),
    });
    const { instance, display } = createEmptyEntity(prefab);
    const chest = display.model;
    chest.position.set(10, 0, 0);
    instance.entityId = 'chest';
    opener = prefabInstance(withEntity(player, 'waxwell'))!;
    const container = (instance.components.container = createBuildingContainer(prefab, instance));
    container.Open(opener);
    container.onclosefn = () => controller.close(chest);
    controller.open(chest, prefab, { containerId: buildingContainerId(prefab, 'chest'), slots: container.slots });
    const expected = (x: number) => {
      const point = new THREE.Vector3(x, PLAYER_COLLIDER_RADIUS * 3.6 + 1, 0).project(camera);
      return [(point.x + 1) * 400, (1 - point.y) * 400];
    };
    expect(element.hidden).toBe(false);
    expect(element.setAnchor).toHaveBeenLastCalledWith(...expected(0));
    player.position.x = 3;
    republish();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(element.setAnchor).toHaveBeenLastCalledWith(...expected(3));
    element.close();
    expect(closeContainer).toHaveBeenCalledWith(chest);
    expect(container.IsOpen()).toBe(false);
    expect(element.hidden).toBe(false);
    player.position.x = 4;
    republish();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(element.setAnchor).toHaveBeenLastCalledWith(...expected(4));
    element.isClosing = false;
    republish();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(element.hidden).toBe(true);
    controller.dispose();
    container.dispose();
    opener!.remove();
    instance.remove();
    display.dispose();
  },
);

it('uses the cook pot HUD offset and dispatches its button as the opener', async () => {
  expect(containerPanelAnchor('treasurechest')).toBe('player-top');
  expect(containerPanelAnchor('mushroom_light2')).toBe('building-right');
  class ContainerPanel extends EventTarget {
    hidden = true;
    isClosing = false;
    slotContainer?: { id: string };
    readonly setAnchor = vi.fn();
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
    const playerpositions = createSignal<THREE.Vector3[]>([]);
    const world = {
      playerpositions,
      scheduler: {},
    } as unknown as WorldContentEnvironment;
    const playerEntity = prefabInstance<PlayerInstance>(withEntity(player, 'wilson'))!;
    const { instance, display } = createEmptyEntity('cookpot');
    instance.entityId = 'pot';
    const container = (instance.components.container = createBuildingContainer('cookpot', instance));
    const gameUi = {
      chestPanel: new ContainerPanel(),
      cookPotPanel,
      iceBoxPanel: new ContainerPanel(),
    } as unknown as Pick<GameUiElements, 'chestPanel' | 'cookPotPanel' | 'iceBoxPanel'>;
    const panels = createContainerPanels({
      gameUi,
      view: { camera, player, renderer: { domElement: canvas } as unknown as WorldContext['renderer'] },
      inventory: { setStorageAccessible: vi.fn() },
      playerEntity,
      inventorySlotItem: vi.fn(),
      getWatchWorldContent: (key, registerCleanup, options) =>
        getWatchWorldContent(key, registerCleanup, world, options),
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
      expect(cookPotPanel.hidden).toBe(false);
      camera.position.set(8, 6, 0);
      camera.updateMatrixWorld();
      display.model.visible = false;
      player.position.x = 1;
      playerpositions.set([player.position.clone()]);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(cookPotPanel.setAnchor).not.toHaveBeenCalled();
      expect(cookPotPanel.hidden).toBe(false);

      display.model.visible = true;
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
  const opener = prefabInstance(withEntity(player, 'waxwell'))!;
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
