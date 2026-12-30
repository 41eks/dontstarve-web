import { expect, it, vi } from 'vitest';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { createEmptyEntity } from '../../prefab/src/prefabInstance';
import { type InventoryItemSpec, type ItemEntity } from '../../inventory/src';
import { scheduler } from '../../signals/src';
import { createBuildingContainer } from '../../prefab/src/containers';
import { addComponent } from '../../prefab/src/components';
import { Stewer } from '../src/stewer';
import { BASE_COOK_TIME } from '../src/cooking';
import { performCookAction } from '../../stategraphs/src/cook';
import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { Vector3 } from 'three';
import { testInventoryStore, testItem } from '../../../tests/fixtures/testInventory';

const POT_POSITION = new Vector3(1, 0, 2);

function createPot(startTime = 0) {
  const specs = Object.fromEntries(
    ['twigs', 'red_cap', 'monstermeat', 'log'].map(id => [
      id,
      { name: id, icon: `${id}.tex`, maxStack: 40 } satisfies InventoryItemSpec,
    ]),
  );
  const inventory = testInventoryStore([], specs);
  scheduler.Reset(startTime);
  const { instance: inst } = createEmptyEntity('cookpot');
  inst.setPosition(...POT_POSITION.toArray());
  const container = createBuildingContainer('cookpot', inst);
  inst.components.container = container;
  const containerId = 'world:cookpot:test';
  inventory.registerContainer(containerId, container);
  inst.onRemove(container.ListenForItemEvents());
  const stewer = addComponent(inst, 'stewer', Stewer);
  const tags = { has: (tag: string) => inst.hasTag(tag) };
  return { inst, inventory, container, containerId, components: inst.components, stewer, tags };
}
/** The stewer's three tags. */
const stewerTags = ({ inst }: ReturnType<typeof createPot>) =>
  ['stewer', 'donecooking', 'readytocook'].filter(tag => inst.hasTag(tag));

it('COOK consumes the pot entities and derives another recipe, resuming the task without recreating ingredients', () => {
  const pot = createPot();
  const names = ['twigs', 'red_cap', 'red_cap', 'monstermeat'];
  expect(
    pot.inventory.applySlotChanges(
      names.map((itemId, index) => ({
        slot: { containerId: pot.containerId, slotKey: String(index) },
        itemId,
        delta: 1,
      })),
    ),
  ).toBe(true);
  const entities = pot.container.GetAllItems();
  expect(pot.tags.has('readytocook')).toBe(true);
  const doer = Object.assign(testPlayer(), { userid: 'chef' });
  pot.container.Open(doer);
  expect(pot.tags.has('readytocook')).toBe(false);
  const start = vi.fn(),
    done = vi.fn();
  pot.stewer.onstartcooking = start;
  pot.stewer.ondonecooking = done;
  expect(performCookAction(pot, doer)).toBe(true);
  expect(start).toHaveBeenCalledOnce();
  expect(pot.stewer.product).toBe('kabobs');
  expect(pot.stewer.GetTimeToCook()).toBe(BASE_COOK_TIME * 2);
  expect(pot.container.IsEmpty()).toBe(true);
  expect(pot.container.IsOpen()).toBe(false);
  expect(pot.container.canbeopened).toBe(false);
  expect(entities.every(entity => entity.isRemoved)).toBe(true);
  expect(pot.inventory.exportState().slots.every(slot => slot.item === null)).toBe(true);
  expect(performCookAction(pot, doer)).toBe(true);
  expect(start).toHaveBeenCalledOnce();

  pot.stewer.LongUpdate(3.5);
  const saved = pot.stewer.OnSave();
  expect(saved).toEqual({
    product: 'kabobs',
    // The test items have no perish time, which GetPercent answers as 0.
    product_spoilage: 0.5,
    remainingtime: BASE_COOK_TIME * 2 - 3.5,
    ingredient_prefabs: names,
    chef_id: 'chef',
  });
  const restored = createPot();
  const continued = vi.fn();
  restored.stewer.oncontinuecooking = continued;
  restored.stewer.OnLoad(JSON.parse(JSON.stringify(saved)));
  expect(continued).toHaveBeenCalledOnce();
  expect(restored.container.canbeopened).toBe(false);
  expect(restored.stewer.OnSave()).toEqual(saved);
  restored.stewer.LongUpdate(BASE_COOK_TIME * 2 - 3.5);
  expect(restored.stewer.IsDone()).toBe(true);
  expect(restored.tags.has('donecooking')).toBe(true);
  expect(restored.stewer.GetTimeToCook()).toBe(0);
  pot.stewer.OnRemoveFromEntity();
  restored.stewer.OnRemoveFromEntity();
  expect(stewerTags(pot)).toEqual([]);
});

it('rejects incomplete containers, non-ingredients and another opener without consuming or starting a task', () => {
  const pot = createPot();
  // Two players: the one cooking and another who has the pot open.
  const doer = testPlayer(),
    other = testPlayer();
  expect(performCookAction(pot, doer)).toBe(false);
  const slot = { containerId: pot.containerId, slotKey: '0' };
  expect(pot.inventory.applySlotChanges([{ slot, itemId: 'log', delta: 1 }])).toBe(false);
  pot.inventory.applySlotChanges(
    Array.from({ length: 4 }, (_, index) => ({
      slot: { ...slot, slotKey: String(index) },
      itemId: 'twigs',
      delta: 1,
    })),
  );
  const before = pot.inventory.exportState();
  pot.container.Open(other);
  expect(performCookAction(pot, doer)).toBe(false);
  expect(pot.inventory.exportState()).toEqual(before);
  expect(pot.stewer.IsCooking()).toBe(false);
  pot.container.Close();
  pot.stewer.OnRemoveFromEntity();
  pot.stewer.OnRemoveFromEntity();
  expect(stewerTags(pot)).toEqual([]);
  expect(pot.inventory.exportState()).toEqual(before);
});

it('harvests a saved finished recipe once, uses its output count and reopens the empty pot', () => {
  const pot = createPot();
  const receiver = testPlayer(),
    harvested = vi.fn(),
    learnt = vi.fn();
  Object.assign(receiver, { userid: 'chef' });
  receiver.ListenForEvent('learncookbookrecipe', (_inst, data) => learnt(data));
  const drops: ItemEntity[] = [];
  mockItemSpawner(itemId => {
    const item = testItem({ itemId, count: 1 });
    drops.push(item);
    return item;
  });
  const give = vi.spyOn(receiver.components.inventory, 'GiveItem').mockReturnValue(true);
  pot.stewer.onharvest = harvested;
  expect(pot.stewer.Harvest(receiver)).toBe(false);
  pot.stewer.OnLoad({
    product: 'jellybean',
    done: true,
    chef_id: 'chef',
    ingredient_prefabs: ['royal_jelly', 'berries', 'berries', 'berries'],
  });
  expect(pot.container.canbeopened).toBe(false);
  expect(pot.stewer.Harvest(receiver)).toBe(true);
  expect(give).toHaveBeenCalledExactlyOnceWith(drops[0], POT_POSITION);
  expect([drops[0].prefab, drops[0].components.stackable.stacksize]).toEqual(['jellybean', 3]);
  expect(learnt).toHaveBeenCalledExactlyOnceWith({
    product: 'jellybean',
    ingredients: ['royal_jelly', 'berries', 'berries', 'berries'],
  });
  expect(harvested).toHaveBeenCalledOnce();
  expect(pot.stewer.product).toBeUndefined();
  expect(pot.stewer.IsDone()).toBe(false);
  expect(pot.tags.has('donecooking')).toBe(false);
  expect(pot.container.canbeopened).toBe(true);
  expect(pot.stewer.Harvest(receiver)).toBe(false);
  pot.inventory.applySlotChanges(
    Array.from({ length: 4 }, (_, index) => ({
      slot: { containerId: pot.containerId, slotKey: String(index) },
      itemId: 'twigs',
      delta: 1,
    })),
  );
  expect(performCookAction(pot, testPlayer())).toBe(true);
  const cooking = pot.stewer.OnSave();
  expect(pot.stewer.Harvest(receiver)).toBe(false);
  expect(pot.stewer.OnSave()).toEqual(cooking);
  pot.stewer.OnRemoveFromEntity();

  // Greenstaff calls Harvest without a harvester before removing the pot: the product is launched from it, unlearnt.
  const dismantled = createPot();
  drops.length = 0;
  dismantled.stewer.OnLoad({ product: 'jellybean', done: true });
  expect(dismantled.stewer.Harvest()).toBe(true);
  expect(drops.map(item => [item.prefab, item.components.stackable.stacksize])).toEqual([['jellybean', 3]]);
  expect(learnt).toHaveBeenCalledOnce();
  expect(dismantled.stewer.Harvest()).toBe(false);
  dismantled.stewer.OnRemoveFromEntity();
  dismantled.inventory.dispose();
});

it('keeps world container contents out of the player state, restores around them, and ignores stale container removal', () => {
  const pot = createPot();
  const slot = { containerId: pot.containerId, slotKey: '0' };
  pot.inventory.applySlotChanges([{ slot, itemId: 'twigs', delta: 1 }]);
  const entity = pot.inventory.getEntity(slot);
  expect(pot.inventory.exportState().slots).toEqual([]);
  pot.inventory.replaceState({ slots: [], bufferedBuilds: [] }, {});
  expect(pot.inventory.getEntity(slot)).toBe(entity);
  expect(entity!.components.inventoryitem.slot?.address).toEqual(slot);
  expect(() => pot.inventory.replaceState({ slots: [{ address: slot, item: null }], bufferedBuilds: [] }, {})).toThrow(
    'Invalid or duplicate saved slot',
  );
  const other = createBuildingContainer('cookpot', createEmptyEntity('cookpot').instance);
  expect(() => pot.inventory.registerContainer(pot.containerId, other)).toThrow('Duplicate slot address');
  pot.inventory.unregisterContainer(pot.containerId, other);
  expect(pot.inventory.getEntity(slot)).toBe(entity);
  expect(entity!.isRemoved).toBe(false);
  pot.inventory.unregisterContainer(pot.containerId, pot.container);
  expect(pot.inventory.getEntity(slot)).toBeNull();
  expect(entity!.isRemoved).toBe(true);
  pot.stewer.OnRemoveFromEntity();
});

it('finishes on the scheduler at its deadline, with no update between, and cancels the task when stopped or removed', () => {
  const fill = (pot: ReturnType<typeof createPot>) => {
    pot.inventory.applySlotChanges(
      Array.from({ length: 4 }, (_, index) => ({
        slot: { containerId: pot.containerId, slotKey: String(index) },
        itemId: 'twigs',
        delta: 1,
      })),
    );
    pot.stewer.StartCooking();
    expect(pot.stewer.IsCooking()).toBe(true);
    return pot.stewer.GetTimeToCook();
  };
  const pot = createPot(),
    done = vi.fn(),
    cooktime = fill(pot);
  pot.stewer.ondonecooking = done;
  scheduler.advance(cooktime - 1);
  expect(pot.stewer.GetTimeToCook()).toBeCloseTo(1);
  expect(pot.stewer.IsCooking()).toBe(true);
  expect(done).not.toHaveBeenCalled();
  // One long frame crosses the deadline once.
  scheduler.advance(100);
  expect(done).toHaveBeenCalledOnce();
  expect(pot.stewer.IsDone()).toBe(true);
  expect(pot.stewer.GetTimeToCook()).toBe(0);
  expect(pot.tags.has('donecooking')).toBe(true);

  mockItemSpawner(() => undefined);
  const burnt = createPot(),
    burntDone = vi.fn();
  fill(burnt);
  burnt.stewer.ondonecooking = burntDone;
  burnt.stewer.StopCooking('fire');
  expect(burnt.stewer.IsCooking()).toBe(false);
  scheduler.advance(100);
  expect(burntDone).not.toHaveBeenCalled();

  const removed = createPot(),
    removedDone = vi.fn();
  fill(removed);
  removed.stewer.ondonecooking = removedDone;
  // The task is the entity's, as in the Lua, where removing the component alone leaves it.
  removed.inst.remove();
  scheduler.advance(100);
  expect(removedDone).not.toHaveBeenCalled();
});

it('spoils in the pot from the freshness its ingredients leave it, and saves both halves of that time', () => {
  const pot = createPot();
  // Loaded cooking a product of half fresh ingredients: 1 - (1 - 0.5) * 0.5.
  pot.stewer.OnLoad({ product: 'meatballs', remainingtime: 1, product_spoilage: 0.75 });
  const spoiled = vi.fn(() => {
    pot.stewer.product = pot.stewer.spoiledproduct;
  });
  pot.stewer.onspoil = spoiled;
  pot.stewer.LongUpdate(1 + 600);
  const saved = pot.stewer.OnSave();
  expect(saved).toEqual({
    done: true,
    product: 'meatballs',
    product_spoilage: 0.75,
    spoiltime: 3600,
    remainingtime: 3000,
  });
  const restored = createPot();
  restored.stewer.OnLoad(saved);
  expect(restored.stewer.IsSpoiling()).toBe(true);
  expect(restored.stewer.OnSave()).toEqual(saved);
  let food: ItemEntity;
  mockItemSpawner(itemId => {
    food = testItem({ itemId, count: 1 });
    food.components.perishable!.SetPerishTime(4800);
    return food;
  });
  restored.stewer.Harvest();
  expect(food!.components.perishable!.GetPercent()).toBeCloseTo((0.75 * 3000) / 3600);

  pot.stewer.LongUpdate(3000);
  expect(spoiled).toHaveBeenCalledOnce();
  expect(pot.stewer.OnSave()).toEqual({ done: true, product: 'spoiled_food', product_spoilage: 0.75 });
});
