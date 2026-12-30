import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { inventorySlotAddress, type InventoryStore } from '../../inventory/src';
import { addComponent } from '../../prefab/src/components';
import { configureHatEntity } from '../../prefab/src/hats';
import { configureHeatRockEntity } from '../../prefab/src/heatrock';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { createPlayerPrefab } from '../../../tests/fixtures/playerVisual';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testItem } from '../../../tests/fixtures/testInventory';
import { playerStatsFixture } from '../../../tests/fixtures/playerStatsFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { Temperature } from '../src/temperature';

let world: ReturnType<typeof bindTestWorld>;
beforeEach(() => {
  world = bindTestWorld();
});
afterEach(() => {
  world.unbind();
});

/** The application's store as the player's component, which it is attached as and not constructed. */
const boundInventory = (inventory: InventoryStore) =>
  function () {
    return inventory;
  } as unknown as new () => InventoryStore;

function player(current: number, inventory?: InventoryStore) {
  const inst = playerStatsFixture({});
  if (inventory) {
    addComponent(inst, 'inventory', boundInventory(inventory));
  }
  const temperature = addComponent(inst, 'temperature', Temperature);
  temperature.SetTemperature(current);
  return { inst, temperature, health: inst.components.health! };
}

it('freezes and overheats a player, who loses health to each cause and announces the crossing', () => {
  world.temperature.set(-20);
  const { inst, temperature, health } = player(0.5);
  const events = vi.fn();
  for (const event of ['startfreezing', 'stopfreezing', 'startoverheating', 'stopoverheating'] as const) {
    inst.ListenForEvent(event, () => events(event));
  }
  const DoDelta = vi.spyOn(health, 'DoDelta');
  temperature.OnUpdate(1);
  expect(temperature.GetCurrent()).toBe(-0.5);
  expect(temperature.IsFreezing()).toBe(true);
  expect(DoDelta).toHaveBeenLastCalledWith(-1.25, true, 'cold');
  // An invincible player, as in a tent, keeps its temperature and health.
  health.SetInvincible(true);
  temperature.OnUpdate(10);
  expect(temperature.GetCurrent()).toBe(-0.5);
  expect(DoDelta).toHaveBeenCalledOnce();
  health.SetInvincible(false);
  world.temperature.set(90);
  temperature.SetTemperature(69.5);
  temperature.OnUpdate(1);
  expect(temperature.IsOverheating()).toBe(true);
  expect(DoDelta).toHaveBeenLastCalledWith(-1.25, true, 'hot');
  // A ghost's SetTemp holds it until its respawn.
  temperature.SetTemp(35);
  temperature.OnUpdate(10);
  expect(temperature.GetCurrent()).toBe(35);
  temperature.SetTemp();
  temperature.OnUpdate(1);
  expect(temperature.GetCurrent()).toBe(36);
  expect(events.mock.calls.flat()).toEqual(['startfreezing', 'stopfreezing', 'startoverheating', 'stopoverheating']);
  inst.remove();
});

it('slows cooling by worn insulation, is warmed by a carried hot stone and chilled by moisture', () => {
  world.temperature.set(0);
  const inventory = createPickupInventory();
  const { inst, temperature } = player(30, inventory);
  try {
    temperature.OnUpdate(1);
    expect(temperature.GetCurrent()).toBe(29);
    const hat = testItem({ itemId: 'winterhat', count: 1 });
    configureHatEntity(hat);
    expect(inventory.Equip(hat)).toBe(true);
    expect(temperature.GetInsulation()).toEqual([120, 0]);
    temperature.OnUpdate(1);
    expect(temperature.GetCurrent()).toBeCloseTo(28.8); // 30 / (30 + 120)
    inventory.add('heatrock', 1);
    const stone = inventory.getEntity(inventorySlotAddress(0))!;
    configureHeatRockEntity(stone);
    stone.components.temperature!.SetTemperature(60);
    temperature.SetTemperature(20);
    temperature.OnUpdate(1);
    expect(temperature.GetCurrent()).toBe(21); // -20 + (60 - 20) * 2.1 > 0
    stone.remove();
    inst.components.moisture!.SetPercent(1);
    expect(temperature.GetMoisturePenalty()).toBe(-30);
    world.cycle.set('night');
    expect(temperature.GetInsulation()).toEqual([120, 120]);
  } finally {
    inst.remove();
    inventory.dispose();
  }
});

it('shivers while freezing and wipes its brow while overheating, in a character made by its prefab', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const { instance, display } = await createPlayerPrefab('/dst/data/anim', new World(), {});
  const temperature = instance.components.temperature!;
  const enter = (current: number, state: 'idle' | 'funnyidle') => {
    temperature.SetTemperature(current);
    instance.sg.goToState(state);
    return instance.sprite.currentAnimation;
  };
  try {
    expect(temperature.usespawnlight).toBe(true);
    expect([enter(35, 'idle'), enter(-1, 'idle'), enter(71, 'idle')]).toEqual([
      'idle_loop',
      'idle_shiver_pre',
      'idle_hot_pre',
    ]);
    expect([enter(4, 'funnyidle'), enter(61, 'funnyidle')]).toEqual(['idle_shiver_pre', 'idle_hot_pre']);
  } finally {
    instance.remove();
    display.dispose();
    vi.unstubAllGlobals();
  }
});
