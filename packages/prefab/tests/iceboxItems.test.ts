import { expect, it, vi } from 'vitest';
import { inventorySlotAddress } from '@dontstarve-web/inventory';
import { scheduler } from '@dontstarve-web/signals';
import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { createEmptyEntity } from '../src/prefabInstance';
import { createPerishWorld } from '../../../tests/fixtures/perishWorldFixture';
import { createBuildingContainer } from '../src/containers';
import { getFoodEffects } from '../src/food';

const chilled = (index: number) => ({ containerId: 'world:icebox:box', slotKey: String(index) });

function setup() {
  const inventory = createPickupInventory();
  inventoryItemWorld(inventory);
  const box = createEmptyEntity('icebox').instance;
  box.addTag('fridge');
  inventory.registerContainer('world:icebox:box', createBuildingContainer('icebox', box));
  return inventory;
}

it('stores the foods and icebox_valid items containers.lua accepts, and refuses the rest', () => {
  const inventory = setup();
  const stored = (id: string) => {
    inventory.add(id, 1);
    const from = inventorySlotAddress(0);
    const moved = inventory.transfer(from, chilled(0), 1);
    inventory.getEntity(moved ? chilled(0) : from)!.remove();
    return moved;
  };
  // A meat, a mushroom, the seeds, an item without ground art, a hat, and a tool with inventoryitemtemperature.
  for (const id of [
    'monstermeat',
    'blue_cap',
    'seeds',
    'froglegs',
    'icehat',
    'bat_bosscorpsehat',
    'fumaroleaxe',
    'spoiled_fish',
  ]) {
    expect(stored(id), id).toBe(true);
  }
  // Edible without perishing; neither; perishing and not edible.
  for (const id of ['moonglass', 'yotp_food2', 'log']) {
    expect(stored(id), id).toBe(false);
  }
});

it('sets the values of each fn: edible, the secondary food type and what it spoils into', () => {
  const inventory = setup();
  const make = (id: string) => {
    const item = inventory.entities.create({ itemId: id, count: 1 });
    inventory.configureItem(item);
    return item;
  };
  const meat = make('meat');
  expect([meat.hasTag('edible_MEAT'), meat.hasTag('edible_MONSTER')]).toEqual([true, false]);
  expect(getFoodEffects(make('monstermeat'))).toEqual({ health: -20, hunger: 18.75, sanity: -15 });
  expect(make('monstermeat').hasTag('edible_MONSTER')).toBe(true);
  const fish = make('fishmeat');
  expect([fish.components.perishable.perishtime.value, fish.components.perishable.onperishreplacement]).toEqual([
    1440,
    'spoiled_fish',
  ]);
  expect(make('spoiled_food').hasTag('spoiledfood')).toBe(true);
});

it('keeps the freshness of a stack made with one, and of a saved one', () => {
  const inventory = setup();
  const world = createPerishWorld();
  inventory.entities.bindPerishWorld(world);
  inventory.add('honey', 3);
  world.advance(1920);
  const honey = inventory.getEntity(inventorySlotAddress(0))!;
  honey.components.perishable.flush();
  expect(honey.components.perishable.GetPercent()).toBeCloseTo(0.9);
  const copy = inventory.entities.create(honey.snapshot(false));
  inventory.configureItem(copy);
  expect(copy.components.perishable.GetPercent()).toBeCloseTo(0.9);
  world.dispose();
});

it('turns haunted petals into dark petals with the same count and freshness', () => {
  const inventory = setup();
  const petals = inventory.entities.create({ itemId: 'petals', count: 4, freshnessPercent: 0.6 });
  inventory.configureItem(petals);
  const changed = vi.fn();
  petals.ListenForEvent('despawnedfromhaunt', (_inst, data) => changed(data.newPrefab));
  vi.spyOn(Math, 'random').mockReturnValue(0.4);
  petals.components.hauntable!.DoHaunt(createEmptyEntity('ghost').instance as never);
  vi.restoreAllMocks();
  const evil = changed.mock.calls[0][0];
  expect(evil.prefab).toBe('petals_evil');
  expect(evil.components.stackable.StackSize()).toBe(4);
  expect(evil.components.perishable.GetPercent()).toBeCloseTo(0.6);
  scheduler.advance(0.1);
  expect(petals.isRemoved).toBe(true);
});
