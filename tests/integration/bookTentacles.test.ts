import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { createItemConsoleScene } from '../fixtures/itemConsoleScene';
import { createInventoryStore } from '../fixtures/testInventory';

const ID = 'book_tentacles';
const position = new THREE.Vector3(3, 0, -6);

afterEach(() => {
  vi.unstubAllGlobals();
});

it('spawns and gives On Tentacles through the console and saves the uses it has left', async () => {
  const scene = await createItemConsoleScene(position);
  try {
    const result = await executeDebugCommand(`c_spawn("${ID}"); c_give("${ID}")`, scene.inventory, prefab =>
      scene.registry.spawn(prefab),
    );
    expect(result.ok).toBe(true);
    const ground = scene.world.entities.get(`spawn:${ID}`)!;
    expect(ground.sprite.sprite.value.clip.name).toBe(ID);
    expect(ground.hasTag('book')).toBe(true);
    const given = scene.inventory.FindItem(item => item.prefab === ID)!;
    expect(given.components.finiteuses.GetUses()).toBe(5);
    given.components.finiteuses.use(2);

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
    expect(saved.world.entities[ID]).toEqual(before[ID]);

    ground.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(`spawn:${ID}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.finiteuses?.GetUses()).toBe(5);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(item => item.id === given.id)!;
      expect(kept.prefab).toBe(ID);
      expect(kept.components.finiteuses.GetUses()).toBe(3);
      expect(kept.components.book).toBeDefined();
    } finally {
      restored.dispose();
    }
  } finally {
    scene.dispose();
  }
}, 60_000);
