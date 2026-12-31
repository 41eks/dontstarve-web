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

const ID = 'willow_ember';
const position = new THREE.Vector3(3, 0, -6);

afterEach(() => {
  vi.unstubAllGlobals();
});

it('spawns and gives embers through the console, and saves the ones carried', async () => {
  const scene = await createItemConsoleScene(position);
  try {
    const result = await executeDebugCommand(`c_spawn("${ID}"); c_give("${ID}", 8)`, scene.inventory, prefab =>
      scene.registry.spawn(prefab),
    );
    expect(result.ok).toBe(true);
    const ground = scene.world.entities.get(`spawn:${ID}`)!;
    expect(ground.hasTag('willow_ember')).toBe(true);
    // toground: it fades away in a day and is not saved, unlike an ember in the pocket.
    expect(ground.persists).toBe(false);
    const given = scene.inventory.FindItem(item => item.prefab === ID)!;
    expect(given.persists).toBe(true);
    expect(given.components.stackable.StackSize()).toBe(8);

    let json = '';
    const entities = scene.registry.exportRecords();
    expect(
      (
        await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities,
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
    expect(saved.world.entities[ID] ?? []).toEqual([]);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(item => item.id === given.id)!;
      expect(kept.prefab).toBe(ID);
      expect(kept.components.stackable.StackSize()).toBe(8);
    } finally {
      restored.dispose();
    }
  } finally {
    scene.dispose();
  }
}, 60_000);
