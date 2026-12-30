import { readFile } from 'node:fs/promises';
import { prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { inventoryItemWorld, ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import initial from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { getFoodEffects } from '../src/food';

const DAY = 480;

afterEach(() => vi.unstubAllGlobals());

it('cooks the egg, frog legs, trunks and moon cap into their product, with half the lost freshness back', () => {
  const inventory = createPickupInventory();
  inventoryItemWorld(inventory);
  const cook = (itemId: string) => {
    const raw = inventory.entities.create({ itemId, count: 1, freshnessPercent: 0.5 });
    inventory.configureItem(raw);
    return raw.components.cookable!.Cook(undefined, undefined) as unknown as ItemEntity;
  };
  // The product, its health, hunger and sanity while fresh, and its perish time.
  for (const [raw, product, health, hunger, sanity, days] of [
    ['bird_egg', 'bird_egg_cooked', 0, 12.5, 0, 6],
    ['froglegs', 'froglegs_cooked', 1, 12.5, 0, 10],
    ['trunk_summer', 'trunk_cooked', 40, 75, 0, 15],
    ['trunk_winter', 'trunk_cooked', 40, 75, 0, 15],
    ['moon_cap', 'moon_cap_cooked', 0, -12.5, -10, 10],
  ] as const) {
    const cooked = cook(raw);
    expect(cooked.prefab, raw).toBe(product);
    expect(getFoodEffects(cooked), raw).toEqual({ health, hunger, sanity });
    const { perishable } = cooked.components;
    expect([perishable.perishtime.value, perishable.onperishreplacement], raw).toEqual([days * DAY, 'spoiled_food']);
    expect(perishable.GetPercent(), raw).toBeCloseTo(0.75);
    expect(cooked.hasTag('cookable'), raw).toBe(false);
  }
});

function itemWorld() {
  const inventory = createPickupInventory();
  const manager = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    { domElement: new EventTarget() } as unknown as THREE.WebGLRenderer,
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
  );
  return { inventory, manager };
}

it('spawns, gives, saves and restores the cooked foods with their freshness', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) =>
      new Response(await readFile(new URL(`../../../public${new URL(url, 'http://test').pathname}`, import.meta.url))),
  );
  const world = itemWorld();
  const registry = new EntityRegistry([], undefined, () => new THREE.Vector3(3, 0, 4));
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.manager.registration(id => `debug:${id}`),
  );
  const ids = ['bird_egg_cooked', 'froglegs_cooked', 'moon_cap_cooked', 'trunk_cooked'];
  try {
    for (const id of ids) {
      const spawned = await executeDebugCommand(`c_spawn("${id}")`, world.inventory, name => registry.spawn(name));
      expect(spawned.ok, spawned.message).toBe(true);
    }
    const given = await executeDebugCommand('c_give("trunk_cooked", 2)', world.inventory);
    expect(given.ok, given.message).toBe(true);
    for (const entity of world.manager.entities.values()) {
      entity.components.perishable.SetPercent(0.6);
    }
    const entities = registry.exportRecords();
    const saved = deserializeSave(
      serializeSave(
        deserializeSave(JSON.stringify(initial), SAVE_CATALOG),
        {
          entities,
          inventory: world.inventory.exportSaved(),
          elapsedSeconds: 10,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      ),
      SAVE_CATALOG,
    );
    expect(saved.world.entities).toEqual(entities);
    const restored = itemWorld();
    try {
      const models = restored.manager.restoreEntities(saved.world.entities);
      await Promise.all(models.map(model => prefabDisplay(model)!.artLoaded()));
      for (const model of models) {
        expect(model.children.length).toBeGreaterThan(0);
      }
      const items = [...restored.manager.entities.values()];
      expect(items.map(item => item.prefab).sort()).toEqual(ids);
      for (const item of items) {
        expect(item.position.toArray()).toEqual([3, 0, 4]);
        expect(item.components.perishable.GetPercent()).toBeCloseTo(0.6);
      }
    } finally {
      restored.manager.dispose();
      restored.inventory.dispose();
    }
  } finally {
    registry.dispose();
    world.manager.dispose();
    world.inventory.dispose();
  }
});
