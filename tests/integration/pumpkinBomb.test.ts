import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { PumpkinBombEntity } from '../../packages/prefab/src/pumpkin_bomb';
import { equipmentSlotAddress } from '../../packages/inventory/src';
import { executeDebugCommand } from '../../src/debugCommands';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { createItemConsoleScene } from '../fixtures/itemConsoleScene';
import { createInventoryStore } from '../fixtures/testInventory';

const ID = 'pumpkin_bomb';
const HAND = equipmentSlotAddress('hand');
const position = new THREE.Vector3(3, 0, -6);

afterEach(() => {
  vi.unstubAllGlobals();
});

it('spawns, is given and stacks in the hand, and keeps both through c_save', async () => {
  const scene = await createItemConsoleScene(position);
  try {
    const result = await executeDebugCommand(`c_spawn("${ID}"); c_give("${ID}", 5)`, scene.inventory, prefab =>
      scene.registry.spawn(prefab),
    );
    expect(result.ok).toBe(true);
    const ground = scene.world.entities.get(`spawn:${ID}`)!;
    expect(ground).toBeInstanceOf(PumpkinBombEntity);
    const given = scene.inventory.FindItem(item => item.prefab === ID)!;
    // equipstack: the whole stack goes into the hand.
    expect(scene.inventory.EquipFromInventory(given)).toBe(true);
    expect(scene.inventory.getEntity(HAND)).toBe(given);

    let json = '';
    const entities = scene.registry.exportRecords();
    const save = await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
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
    });
    expect(save.ok).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(saved.world.entities[ID].map(({ transform }) => transform.position)).toEqual([ground.position.toArray()]);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const hand = restored.getEntity(HAND)!;
      expect([hand.id, hand.prefab, hand.components.stackable.StackSize()]).toEqual([given.id, ID, 5]);
      expect(hand.components.complexprojectile).toBeDefined();
    } finally {
      restored.dispose();
    }
  } finally {
    scene.dispose();
  }
}, 60_000);
