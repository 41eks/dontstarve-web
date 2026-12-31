import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import { createBufferedAction } from '../../stategraphs/src/actionfns';
import { Sanity } from '../../componets/src/sanity';
import { addComponent } from '../src/components';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { collectEquippedItemActions } from '../../stategraphs/src/componentactions';
import { Group, PerspectiveCamera, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ItemEntity, HandSlot, equipmentSlotAddress, inventorySlotAddress } from '../../inventory/src';
import { deconstructionLoot } from '../src/staff';
import { INVENTORY_ITEM_SPECS } from '../../../src/inventoryItems';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { TreasureChestInstance } from '../src/treasurechest';
import { buildingContainerId } from '../src/containers';
import type { PrefabWorldContext } from '../src/worldContext';
import { createInventoryStore, testInventoryStore, testItem } from '../../../tests/fixtures/testInventory';
import { scheduler } from '@dontstarve-web/signals';

/** A staff lying in the world: the entity the greenstaff casts on. */
function target(itemId = 'opalstaff', remainingUses = 50): ItemEntity {
  const entity = testItem({ itemId, count: 1, remainingUses });
  entity.configure(INVENTORY_ITEM_SPECS[itemId]);
  entity.setPosition(12, 0, 0);
  return entity;
}

describe('greenstaff source deconstruction', () => {
  it('uses the opal deconstruction recipe, condition rounding and precious gem exception', () => {
    const opal = target('opalstaff', 1),
      yellow = target('yellowstaff', 20);
    expect(deconstructionLoot(opal)).toEqual([
      { itemId: 'nightmarefuel', count: 1 },
      { itemId: 'livinglog', count: 1 },
      { itemId: 'opalpreciousgem', count: 1 },
    ]);
    expect(deconstructionLoot(yellow)).toEqual([
      { itemId: 'nightmarefuel', count: 4 },
      { itemId: 'livinglog', count: 2 },
    ]);
    expect(deconstructionLoot({ prefab: 'wall_stone_item', hasTag: () => false, components: {} })).toEqual([
      { itemId: 'cutstone', count: 1 },
    ]);
    opal.destroy();
    yellow.destroy();
  });

  it('gives back the items of a recipe that also costs health, and nothing for what cannot be taken apart', () => {
    const loot = (prefab: string) => deconstructionLoot({ prefab, hasTag: () => false, components: {} });
    // Ingredient(CHARACTER_INGREDIENT.HEALTH, 40) is paid by the builder, not by the heart.
    expect(loot('reviver').map(({ itemId }) => itemId)).toEqual(['cutgrass', 'spidergland']);
    // Its no_deconstruction stands in a config that holds a function.
    expect(loot('wormwood_carrat')).toEqual([]);
  });

  it('selects recipe targets and commits removal, cost and final equipment depletion through the store', async () => {
    const slot = equipmentSlotAddress('hand');
    const inventory = testInventoryStore([{ address: slot, slot: new HandSlot() }], INVENTORY_ITEM_SPECS);
    const spawn = vi.fn();
    inventory.replaceState(
      { bufferedBuilds: [], slots: [{ address: slot, item: { itemId: 'greenstaff', count: 1, remainingUses: 1 } }] },
      {},
    );
    const entity = inventory.getEntity(slot)!;
    mockSpawnPrefab(spawn);
    const opal = target();
    const event = vi.fn();
    opal.ListenForEvent('ondeconstructstructure', event);
    // The caster is the player inst, whose sanity pays the cast.
    const doer = testPlayer();
    const doDelta = vi.spyOn(addComponent(doer, 'sanity', Sanity, 200), 'DoDelta');
    expect(entity.hasTag('castonrecipes')).toBe(true);
    expect(entity.hasTag('castontargets')).toBe(false);
    expect(collectEquippedItemActions(entity, undefined, opal, true)).toEqual(['CASTSPELL']);
    const livinglog = testItem({ itemId: 'livinglog', count: 1 });
    expect(collectEquippedItemActions(entity, undefined, livinglog, true)).toEqual([]);
    livinglog.destroy();
    const action = createBufferedAction('CASTSPELL', { doer, target: opal, invobject: entity, pos: opal.position });
    expect(action.target).toBe(opal);
    expect(action.do()).toBe(true);
    // staff.lua SpawnLootPrefab: one SpawnPrefab per piece, at the target.
    expect(spawn.mock.calls.map(([prefab]) => prefab)).toEqual([
      ...Array(4).fill('nightmarefuel'),
      ...Array(2).fill('livinglog'),
      'opalpreciousgem',
    ]);
    expect(spawn.mock.calls.every(([, position]) => position.equals(opal.position))).toBe(true);
    expect(event).toHaveBeenCalledWith(opal, doer);
    expect(opal.isRemoved).toBe(true);
    expect(doDelta).toHaveBeenCalledExactlyOnceWith(-20);
    expect(inventory.getEntity(slot)).toBeNull();
    expect(inventory.handEquipment.value).toBeNull();
    inventory.dispose();
  });

  it('casts from the world item prefab onto a chest and drops its original contents with the recipe loot', () => {
    const inventory = createInventoryStore();
    const items = new ItemWorldFixture(
      new Scene(),
      new PerspectiveCamera(),
      undefined,
      inventory,
      '/dst/data/anim',
      new Group(),
    );
    const chest = new TreasureChestInstance({
      scheduler: scheduler,
      registerContainer: (...args: Parameters<typeof inventory.registerContainer>) =>
        inventory.registerContainer(...args),
      unregisterContainer: (...args: Parameters<typeof inventory.unregisterContainer>) =>
        inventory.unregisterContainer(...args),
    } as unknown as PrefabWorldContext);
    chest.entityId = 'deconstruction-chest';
    chest.setPosition(9, 0, 6);
    const chestId = buildingContainerId('treasurechest', String(chest.entityId));
    const chestSlot = { containerId: chestId, slotKey: '0' };
    const hand = equipmentSlotAddress('hand');
    const bag = inventorySlotAddress(0);
    const doer = testPlayer({ inventory });
    chest.SetPersistData({});
    try {
      inventory.replaceState(
        {
          bufferedBuilds: [],
          slots: [
            { address: hand, item: { itemId: 'greenstaff', count: 1, remainingUses: 2 } },
            { address: bag, item: { itemId: 'twigs', count: 2 } },
          ],
        },
        {},
      );
      inventory.setStorageAccessible(chestId, true);
      expect(inventory.transfer(bag, chestSlot, 2)).toBe(true);
      const staff = inventory.getEntity(hand)!;
      const twigs = inventory.getEntity(chestSlot)!;
      const deconstructed = vi.fn();
      chest.ListenForEvent('ondeconstructstructure', deconstructed);

      expect(collectEquippedItemActions(staff, undefined, chest, true)).toEqual(['CASTSPELL']);
      expect(createBufferedAction('CASTSPELL', { doer, invobject: staff, target: chest }).do()).toBe(true);
      expect(deconstructed).toHaveBeenCalledExactlyOnceWith(chest, doer);
      expect(chest.isRemoved).toBe(true);
      expect(inventory.getContainer(chestId)).toBeUndefined();
      expect(twigs.isRemoved).toBe(false);
      expect(twigs.components.inventoryitem.owner).toBeNull();
      expect(twigs.position.equals(chest.position)).toBe(true);
      expect(
        items
          .groundStacks()
          .map(({ itemId, count }) => [itemId, count])
          .sort(),
      ).toEqual([
        ['boards', 1],
        ['boards', 1],
        ['boards', 1],
        ['twigs', 2],
      ]);
      // Each board is thrown up and out (SpawnLootPrefab's Physics:SetVel), in the world its staff is in.
      const boards = items.prefabs
        .exportRecords()
        .map(({ record }) => items.prefabs.get(record.id) as unknown as ItemEntity)
        .filter(item => item.prefab === 'boards');
      expect(boards.map(board => board.components.inventoryphysics?.flying)).toEqual([true, true, true]);
      expect(boards.every(board => board.worldServices === staff.worldServices)).toBe(true);
      expect(staff.components.finiteuses.remaining).toBe(1);
    } finally {
      inventory.dispose();
      chest.remove();
      items.dispose();
    }
  });

  it('revalidates buffered targets and held identity without consuming or removing anything', async () => {
    const entity = target('greenstaff', 5);
    const spawn = vi.fn();
    mockSpawnPrefab(spawn);
    const opal = target(),
      doer = testPlayer();
    const doDelta = vi.spyOn(addComponent(doer, 'sanity', Sanity, 200), 'DoDelta');
    let held = true;
    const action = createBufferedAction(
      'CASTSPELL',
      { doer, target: opal, invobject: entity, pos: opal.position },
      () => held,
    );
    held = false;
    expect(action.do()).toBe(false);
    held = true;
    opal.addTag('INLIMBO');
    expect(action.do()).toBe(false);
    expect(spawn).not.toHaveBeenCalled();
    expect(doDelta).not.toHaveBeenCalled();
    expect(entity.components.finiteuses.percent.value).toBe(1);
    expect(opal.isRemoved).toBe(false);
    entity.destroy();
    opal.destroy();
  });
});
