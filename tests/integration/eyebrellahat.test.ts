import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { EYEBRELLAHAT_ID } from '../../packages/prefab/src/eyebrellahat';
import { EYEBRELLAHAT_CONFIG } from '../../packages/prefab/src/generated/eyebrellahat.schema';
import { fns_OnUmbrellaRanOut } from '../../packages/prefab/src/player_common';
import { bindWorldContent, createSignal, GetTime, scheduler } from '../../packages/signals/src';
import { executeDebugCommand } from '../../src/debugCommands';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { createItemConsoleScene } from '../fixtures/itemConsoleScene';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { playerStatsFixture } from '../fixtures/playerStatsFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestWorldSources } from '../fixtures/worldContentFixture';

const position = new THREE.Vector3(3, 0, -6);
const { maxFuel } = EYEBRELLAHAT_CONFIG.fueled;

afterEach(() => {
  vi.unstubAllGlobals();
});

it('spawns and gives an eyebrella through the console and saves the fuel and skin it was worn with', async () => {
  const scene = await createItemConsoleScene(position);
  try {
    const result = await executeDebugCommand(
      `c_spawn("${EYEBRELLAHAT_ID}"); c_give("${EYEBRELLAHAT_ID}")`,
      scene.inventory,
      prefab => scene.registry.spawn(prefab),
    );
    expect(result.ok).toBe(true);
    const ground = scene.world.entities.get(`spawn:${EYEBRELLAHAT_ID}`)!;
    expect(ground.sprite.sprite.value.clip.name).toBe(EYEBRELLAHAT_CONFIG.clip);
    expect(EYEBRELLAHAT_CONFIG.tags.every(tag => ground.hasTag(tag))).toBe(true);
    expect(ground.components.fueled?.currentfuel).toBe(maxFuel);
    expect(ground.components.floater?.size).toBe(EYEBRELLAHAT_CONFIG.floater.size);
    expect(ground.components.insulator?.GetInsulation()).toEqual([EYEBRELLAHAT_CONFIG.insulator.insulation, 'summer']);

    const given = scene.inventory.FindItem(item => item.prefab === EYEBRELLAHAT_ID)!;
    given.skinId = 'eyebrellahat_crystal';
    expect(scene.inventory.EquipFromInventory(given)).toBe(true);
    scheduler.advanceTo(GetTime() + 100);
    const worn = scene.inventory.Unequip('head')!;
    expect(scene.inventory.GiveItem(worn)).toBe(true);
    const fuel = worn.components.fueled!.currentfuel;
    expect(fuel).toBeCloseTo(maxFuel - 100, 0);
    scheduler.advanceTo(GetTime() + 100);
    expect(worn.components.fueled!.currentfuel).toBe(fuel);

    let json = '';
    const before = scene.registry.exportRecords();
    const saving = await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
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
    });
    expect(saving.ok).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(saved.world.entities[EYEBRELLAHAT_ID]).toEqual(before[EYEBRELLAHAT_ID]);

    ground.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(`spawn:${EYEBRELLAHAT_ID}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.fueled?.currentfuel).toBe(maxFuel);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(item => item.id === worn.id)!;
      expect([kept.prefab, kept.skinId]).toEqual([EYEBRELLAHAT_ID, 'eyebrellahat_crystal']);
      expect(kept.components.fueled?.currentfuel).toBeCloseTo(fuel, 6);
    } finally {
      restored.dispose();
    }
  } finally {
    scene.dispose();
  }
}, 60_000);

it('keeps its wearer dry and insulated until it is used up, when the next umbrella takes its place', () => {
  const unbind = bindWorldContent({ ...createTestWorldSources(), rainRate: createSignal(1) });
  const inventory = createPickupInventory();
  const player = playerStatsFixture({});
  testPlayer({ entity: player, inventory });
  const moisture = player.components.moisture!;
  player.AddDynamicShadow().SetSize(1.3, 0.6);
  const shadow = () => {
    const { width, height } = player.sprite.sprite.value.shadow!;
    return [width, height];
  };
  const ranOut: unknown[] = [];
  player.ListenForEvent('umbrellaranout', (_inst, data) =>
    ranOut.push([data, inventory.GetEquippedItem('head'), shadow()]),
  );
  player.ListenForEvent('umbrellaranout', fns_OnUmbrellaRanOut);
  try {
    expect(moisture.GetMoistureRate()).toBeGreaterThan(0);
    expect(inventory.IsInsulated()).toBe(false);

    inventory.add(EYEBRELLAHAT_ID, 2);
    const first = inventory.FindItem(item => item.prefab === EYEBRELLAHAT_ID)!;
    expect(inventory.EquipFromInventory(first)).toBe(true);
    const second = inventory.FindItem(item => item.prefab === EYEBRELLAHAT_ID && item !== first)!;
    expect(moisture.GetMoistureRate()).toBe(0);
    expect(moisture.GetWaterproofness()).toBe(1);
    expect(inventory.IsInsulated()).toBe(true);
    expect(shadow()).toEqual([2.2, 1.4]);

    first.components.fueled!.InitializeFuelLevel(2);
    scheduler.advanceTo(GetTime() + 1);
    expect(first.isRemoved).toBe(false);
    scheduler.advanceTo(GetTime() + 1);
    expect(first.isRemoved).toBe(true);
    // eyebrella_perish removes the hat before its wearer hears umbrellaranout.
    expect(ranOut).toEqual([[{ prefab: EYEBRELLAHAT_ID, equipslot: 'head' }, null, [1.3, 0.6]]]);
    expect(inventory.GetEquippedItem('head')).toBe(second);
    expect(shadow()).toEqual([2.2, 1.4]);

    inventory.Unequip('head');
    expect(shadow()).toEqual([1.3, 0.6]);
    expect(moisture.GetMoistureRate()).toBeGreaterThan(0);
    // Off its wearer, a used up hat only removes itself.
    second.components.fueled!.MakeEmpty();
    expect(second.isRemoved).toBe(true);
    expect(ranOut).toHaveLength(1);
  } finally {
    player.remove();
    inventory.dispose();
    unbind();
  }
});
