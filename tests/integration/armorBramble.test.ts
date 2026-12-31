import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { ARMORBRAMBLE, ARMOR_BRAMBLE_ID } from '../../packages/prefab/src/armor_bramble';
import { executeDebugCommand } from '../../src/debugCommands';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { createItemConsoleScene } from '../fixtures/itemConsoleScene';
import { createInventoryStore } from '../fixtures/testInventory';

const position = new THREE.Vector3(3, 0, -6);

afterEach(() => {
  vi.unstubAllGlobals();
});

it('spawns and gives a bramble husk through the console, wears it down and saves its condition', async () => {
  const scene = await createItemConsoleScene(position);
  try {
    const result = await executeDebugCommand(
      `c_spawn("${ARMOR_BRAMBLE_ID}"); c_give("${ARMOR_BRAMBLE_ID}")`,
      scene.inventory,
      prefab => scene.registry.spawn(prefab),
    );
    expect(result.ok).toBe(true);
    const ground = scene.world.entities.get(`spawn:${ARMOR_BRAMBLE_ID}`)!;
    expect(ground.sprite.sprite.value.clip.name).toBe('anim');
    expect(ground.hasTag('bramble_resistant')).toBe(true);
    expect(ground.components.fuel?.fuelvalue).toBe(180);
    expect(ground.components.burnable).toBeDefined();

    const given = scene.inventory.FindItem(item => item.prefab === ARMOR_BRAMBLE_ID)!;
    expect(scene.inventory.EquipFromInventory(given)).toBe(true);
    expect(scene.inventory.EquipHasTag('bramble_resistant')).toBe(true);
    // 0.8 of the hit wears the husk.
    expect(scene.inventory.ApplyDamage(100)).toBeCloseTo(20, 6);
    const worn = scene.inventory.Unequip('body')!;
    expect(scene.inventory.GiveItem(worn)).toBe(true);
    expect(worn.components.armor!.condition.value).toBeCloseTo(ARMORBRAMBLE - 80, 6);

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
    expect(saved.world.entities[ARMOR_BRAMBLE_ID]).toEqual(before[ARMOR_BRAMBLE_ID]);

    ground.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(`spawn:${ARMOR_BRAMBLE_ID}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.armor?.condition.value).toBe(ARMORBRAMBLE);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(item => item.id === worn.id)!;
      expect(kept.prefab).toBe(ARMOR_BRAMBLE_ID);
      expect(kept.components.armor?.condition.value).toBeCloseTo(ARMORBRAMBLE - 80, 6);
    } finally {
      restored.dispose();
    }
  } finally {
    scene.dispose();
  }
}, 60_000);
