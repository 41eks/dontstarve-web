import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { GetTime, scheduler } from '../../packages/signals/src';
import { MOLEHAT_CONFIG } from '../../packages/prefab/src/generated/molehat.schema';
import { MOLEHAT_ID } from '../../packages/prefab/src/molehat';
import { executeDebugCommand } from '../../src/debugCommands';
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
    inventory,
    '/dst/data/anim',
    player,
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry([], undefined, () => position);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(prefab => `spawn:${prefab}`),
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
  return {
    world,
    inventory,
    registry,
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

it('spawns and gives a mole hat through the console and saves the fuel it burned while worn', async () => {
  const scene = await setup();
  try {
    const result = await executeDebugCommand(
      `c_spawn("${MOLEHAT_ID}"); c_give("${MOLEHAT_ID}")`,
      scene.inventory,
      prefab => scene.registry.spawn(prefab),
    );
    expect(result.ok).toBe(true);
    const ground = scene.world.entities.get(`spawn:${MOLEHAT_ID}`)!;
    expect(ground.sprite.sprite.value.clip.name).toBe(MOLEHAT_CONFIG.clip);
    expect(MOLEHAT_CONFIG.tags.every(tag => ground.hasTag(tag))).toBe(true);
    expect(ground.components.fueled?.currentfuel).toBe(MOLEHAT_CONFIG.fueled.maxFuel);

    const given = scene.inventory.FindItem(item => item.prefab === MOLEHAT_ID)!;
    expect(scene.inventory.EquipFromInventory(given)).toBe(true);
    scheduler.advanceTo(GetTime() + 100);
    const worn = scene.inventory.Unequip('head')!;
    expect(scene.inventory.GiveItem(worn)).toBe(true);
    const fuel = worn.components.fueled!.currentfuel;
    expect(fuel).toBeCloseTo(MOLEHAT_CONFIG.fueled.maxFuel - 100, 0);

    let json = '';
    const before = scene.registry.exportRecords();
    expect(
      (
        await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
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
    expect(saved.world.entities[MOLEHAT_ID]).toEqual(before[MOLEHAT_ID]);

    ground.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(`spawn:${MOLEHAT_ID}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.fueled?.currentfuel).toBe(MOLEHAT_CONFIG.fueled.maxFuel);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(item => item.id === worn.id)!;
      expect(kept.prefab).toBe(MOLEHAT_ID);
      expect(kept.components.fueled?.currentfuel).toBeCloseTo(fuel, 6);
      expect(kept.hasTag('nightvision')).toBe(true);
    } finally {
      restored.dispose();
    }
  } finally {
    scene.dispose();
  }
}, 60_000);
