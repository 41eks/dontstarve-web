import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { WORMLIGHT_LESSER_CONFIG, WORMLIGHT_LESSER_ID } from '../../packages/prefab/src/wormlight_lesser';
import { executeDebugCommand } from '../../src/debugCommands';
import { INVENTORY_ITEM_SPECS } from '../../src/inventoryItems';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { createTestArea } from '../fixtures/tileMapFixture';

const position = new THREE.Vector3(3, 0, -6);

async function setup() {
  const unbind = BindTileMapSize(1000);
  const player = new THREE.Group();
  player.position.copy(position);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    player,
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry();
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(
      () => position,
      prefab => `spawn:${prefab}`,
    ),
  );
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  return {
    world,
    inventory,
    registry,
    area,
    fetch,
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('gives the glowing wormlight, keeps its light, edible, fuel and stack state, and round-trips through c_save', async () => {
  const scene = await setup();
  try {
    expect(await executeDebugCommand(`c_give("${WORMLIGHT_LESSER_ID}", 2)`, scene.inventory)).toMatchObject({
      ok: true,
    });
    const item = scene.inventory.getEntity(inventorySlotAddress(0))!;
    expect(item.prefab).toBe(WORMLIGHT_LESSER_ID);
    expect(item.listTags()).toEqual(expect.arrayContaining(['lightbattery', 'vasedecoration', 'light']));
    expect(item.light.peek()).toMatchObject({ intensity: 0.5, falloff: 0.7 });
    expect(item.components.stackable?.stacksize).toBe(2);
    expect(item.components.fuel?.fuelvalue).toBe(WORMLIGHT_LESSER_CONFIG.fuel.fuelvalue);
    expect(item.components.edible?.healthvalue).toBe(WORMLIGHT_LESSER_CONFIG.edible.health);
    expect(item.components.edible?.hungervalue).toBe(WORMLIGHT_LESSER_CONFIG.edible.hunger);
    expect(item.components.edible?.sanityvalue).toBe(WORMLIGHT_LESSER_CONFIG.edible.sanity);
    expect(item.components.perishable?.perishtime.value).toBe(WORMLIGHT_LESSER_CONFIG.perishable.perishTime);
    expect(INVENTORY_ITEM_SPECS[WORMLIGHT_LESSER_ID]?.maxStack).toBe(WORMLIGHT_LESSER_CONFIG.stackSize);

    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: scene.registry.exportRecords(),
              inventory: scene.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(entity => entity.id === item.id)!;
      expect([kept.prefab, kept.components.stackable?.stacksize, kept.components.fuel?.fuelvalue]).toEqual([
        WORMLIGHT_LESSER_ID,
        2,
        WORMLIGHT_LESSER_CONFIG.fuel.fuelvalue,
      ]);
    } finally {
      restored.dispose();
    }
  } finally {
    scene.dispose();
  }
}, 60_000);
