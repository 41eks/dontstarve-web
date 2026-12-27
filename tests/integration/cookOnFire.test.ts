import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { InventorySlot, inventorySlotAddress } from '../../packages/inventory/src';
import { INVENTORY_ITEM_SPECS } from '../../src/inventoryItems';
import { CAMPFIRE_ID } from '../../packages/prefab/src/campfire';
import * as sound from '../../packages/prefab/src/sound';
import type { WorldContext } from '../../packages/prefab/src/worldContext';
import { managedBuildings } from '../fixtures/managedBuildings';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
import { wilsonPlayer } from '../fixtures/wilsonPlayer';
import { pickupDoer } from '../fixtures/playerDoer';
import { withEntity } from '../fixtures/entityFixture';
import { bindTestItemWorld, testInventoryStore } from '../fixtures/testInventory';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal('window', new EventTarget());
  const inventory = testInventoryStore(
    [0, 1, 2].map(index => ({ address: inventorySlotAddress(index), slot: new InventorySlot() })),
    INVENTORY_ITEM_SPECS,
  );
  // SpawnPrefab of an item binds its world's spawnItem, as bindItemWorld does: a cookable spawns its product there.
  const { entities } = inventory;
  bindTestItemWorld(entities, {
    isItemPrefab: () => true,
    SpawnPrefab: (prefab, saved) => {
      const inst = entities.constructSaved(prefab, saved);
      inst.BindWorld({ ...inst.worldServices, spawnItem: state => entities.create(state) });
      return inst;
    },
  });
  inventory.add('carrot', 2);
  const carrot = inventory.getEntity(inventorySlotAddress(0))!;
  const doer = pickupDoer(withEntity(new THREE.Group(), 'wilson'), inventory);
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() });
  const buildings = managedBuildings({
    scene: new THREE.Scene(),
    player: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
  } as unknown as WorldContext);
  dispose = () => buildings.dispose();
  const fire = buildings.prefabs.spawn(CAMPFIRE_ID, new THREE.Vector3(3, 0, 4));
  return { inventory, carrot, doer, fire, graph: wilsonPlayer(() => 1).sg };
}

it('cooks one raw food on a fire after the long action and gives the product back', () => {
  const { inventory, carrot, doer, fire, graph } = setup();
  try {
    expect(carrot.hasTag('cookable')).toBe(true);
    expect(collectUseItemActions(carrot, doer, fire, false)).toEqual(['COOK']);
    // A depleted fire offers nothing.
    fire.addTag('fueldepleted');
    expect(collectUseItemActions(carrot, doer, fire, false)).toEqual([]);
    fire.removeTag('fueldepleted');

    expect(graph.pushBufferedAction(createBufferedAction('COOK', { doer, target: fire, invobject: carrot }))).toBe(
      true,
    );
    expect(graph.stateName).toBe('dolongaction');
    scheduler.advance(0.9);
    expect(inventory.get(inventorySlotAddress(0))?.count).toBe(2);
    scheduler.advance(0.2);
    expect(inventory.get(inventorySlotAddress(0))?.count).toBe(1);
    expect(inventory.get(inventorySlotAddress(1))).toMatchObject({ itemId: 'carrot_cooked', count: 1 });
  } finally {
    inventory.dispose();
  }
});

it('returns the ingredient when the cooker refuses it', () => {
  const { inventory, carrot, doer, fire } = setup();
  try {
    fire.addTag('dangerouscooker');
    const act = createBufferedAction('COOK', { doer, target: fire, invobject: carrot });
    expect(act.do()).toBe(false);
    expect(inventory.get(inventorySlotAddress(0))).toMatchObject({ itemId: 'carrot', count: 2 });
    expect(inventory.get(inventorySlotAddress(1))).toBeNull();
  } finally {
    inventory.dispose();
  }
});
