import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { onSignalChange } from '../../signals/tests/signalChanges';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { inventorySlotAddress } from '../../inventory/src';
import { createSignal } from '../../signals/src';
import type { WorldPerishClock } from '../../componets/src/worldperishclock';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { dstUnitsToWorld } from '../../animation/src/units';
import { addComponent } from '../src/components';
import { TheSim } from '../src/TheSim';
import { createPerishWorld } from '../../../tests/fixtures/perishWorldFixture';
import { Heater } from '../../componets/src/heater';
import { createBuildingContainer } from '../src/containers';
import { createEmptyEntity, prefabInstance } from '../src/prefabInstance';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { HeatRock } from '../src/heatrock';
import type { WorldContext } from '../src/worldContext';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { executeDebugCommand } from '../../../src/debugCommands';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';

import { createInventorySlotItem } from '../../../src/inventorySlotItem';
import { testItem } from '../../../tests/fixtures/testInventory';

let testWorld: ReturnType<typeof bindTestWorld>;
beforeEach(() => {
  testWorld = bindTestWorld();
  testWorld.temperature.set(35);
});
afterEach(() => {
  testWorld.unbind();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const held = inventorySlotAddress(0),
  chilled = { containerId: 'world:icebox:fridge', slotKey: '0' };

it('uses the fridge multiplier while closed, settles the old holder on transfer and releases scheduled updates', () => {
  const inventory = createPickupInventory(),
    world = createPerishWorld(),
    clock = world.perishClock;
  inventory.entities.bindPerishWorld(world);
  const box = createEmptyEntity('icebox').instance;
  box.addTag('fridge');
  const container = createBuildingContainer('icebox', box);
  inventory.registerContainer(chilled.containerId, container);
  inventoryItemWorld(inventory);
  try {
    inventory.add('red_cap', 2);
    const item = inventory.getEntity(held)!,
      perish = item.components.perishable;
    world.advance(3);
    expect(inventory.transfer(held, chilled, 2)).toBe(true);
    expect(perish.timer.value).toMatchObject({ remainingSeconds: 4800 - 3 });
    expect(item.components.inventoryitem.owner?.hasTag?.('fridge')).toBe(true);
    expect(container.IsOpen()).toBe(false);
    world.advance(10);
    expect(perish.timer.value).toMatchObject({ remainingSeconds: 4800 - 6.5 });
    perish.flush();
    expect(perish.timer.value).toMatchObject({ remainingSeconds: 4800 - 8 });
    world.advance(4);
    expect(inventory.transfer(chilled, held, 2)).toBe(true);
    expect(inventory.getEntity(held)).toBe(item);
    expect(perish.timer.value).toMatchObject({ remainingSeconds: 4800 - 8 - 2 });
    world.advance(2);
    perish.flush();
    expect(perish.timer.value).toMatchObject({ remainingSeconds: 4800 - 8 - 2 - 2 });
    item.destroy();
    expect(perish.updateTimer.value).toEqual({ status: 'stopped' });
    const before = perish.timer.value;
    world.advance(20);
    expect(perish.timer.value).toBe(before);
  } finally {
    inventory.dispose();
    clock.dispose();
  }
});

it('stops frozen perishables in a fridge and below zero, with nocool/lowcool using ordinary refrigeration', () => {
  const ambient = createSignal(20),
    world = createPerishWorld(ambient),
    clock = world.perishClock;
  const item = testItem({ itemId: 'frozen_fixture', count: 1, wet: true }, world);
  item.addTag('frozen');
  // Held in an icebox: the item's owner is the icebox itself.
  const fridge = createEmptyEntity('icebox').instance;
  fridge.addTag('fridge');
  item.components.inventoryitem.BindHolder(fridge);
  const perish = item.components.perishable;
  perish.SetPerishTime(100);
  perish.StartPerishing();
  const advance = (dt: number) => {
    world.advance(dt);
    perish.flush();
  };
  try {
    advance(20);
    expect(perish.GetPercent()).toBe(1);
    fridge.addTag('lowcool');
    advance(10);
    expect(perish.GetPercent()).toBeCloseTo(0.935);
    fridge.removeTag('lowcool');
    fridge.addTag('nocool');
    advance(10);
    expect(perish.GetPercent()).toBeCloseTo(0.87);
    ambient.set(-1);
    advance(10);
    expect(perish.GetPercent()).toBeCloseTo(0.87);
    // Exactly zero is outside perishable.lua's frozen ambient branch.
    ambient.set(0);
    advance(10);
    expect(perish.GetPercent()).toBeCloseTo(0.805);
    fridge.removeTag('nocool');
    perish.SetPercent(0);
    advance(10);
    expect(perish.timer.value).toEqual({ status: 'perished' });
  } finally {
    item.destroy();
    clock.dispose();
  }
});

it('cools stones to the source floor, resumes ambient changes outside the fridge and consumes a completed cold cycle once', async () => {
  const inventory = createPickupInventory(),
    ambient = testWorld.temperature;
  const box = createEmptyEntity('icebox').instance;
  box.addTag('fridge');
  inventory.registerContainer(chilled.containerId, createBuildingContainer('icebox', box));
  try {
    inventory.add('heatrock', 1);
    const item = inventory.getEntity(held)!,
      temp = item.components.temperature!,
      rock = item.getComponent<HeatRock>('heatrock')!;
    expect(temp.GetCurrent()).toBe(35);
    inventory.transfer(held, chilled, 1);
    // The container panel's item follows the inst's tile; the slot keeps the same inst.
    const slot = inventory.getContainer(chilled.containerId)!.slots[0],
      slotItem = createInventorySlotItem(inventory)(slot.entity.value!);
    const slotChanged = vi.fn(),
      stopSlot = onSignalChange(slot.entity, slotChanged);
    temp.OnUpdate(15);
    expect(temp.GetCurrent()).toBe(20);
    expect(rock.range.value).toBe(2);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(slotItem.tile!.value.image?.icon).toBe('heat_rock2.tex');
    expect(slotChanged).not.toHaveBeenCalled();
    stopSlot();
    temp.OnUpdate(60);
    expect(temp.GetCurrent()).toBe(0);
    expect(rock.range.value).toBe(1);
    expect(item.lowTemp).toBe(0);
    expect(item.components.fueled!.currentfuel).toBe(100);
    ambient.set(-10);
    temp.OnUpdate(100);
    expect(temp.GetCurrent()).toBe(-10);
    ambient.set(34);
    inventory.transfer(chilled, held, 1);
    temp.OnUpdate(1);
    expect(temp.GetCurrent()).toBe(-5);
    temp.OnUpdate(1); // thaw to zero at 5 degrees/s before the ordinary warming branch
    temp.OnUpdate(0.2); // zero still uses the thaw rate
    for (let second = 0; second < 23; second++) {
      temp.OnUpdate(1);
    }
    expect(temp.GetCurrent()).toBe(24);
    expect(rock.range.value).toBe(2); // strict > ambient - 10
    temp.OnUpdate(0.1);
    expect(rock.range.value).toBe(3);
    expect(item.components.fueled!.currentfuel).toBe(87.5);
    expect(item.lowTemp).toBeUndefined();
    for (let second = 0; second < 20; second++) {
      temp.OnUpdate(1);
    }
    expect(item.components.fueled!.currentfuel).toBe(87.5);
    item.setRemainingFuel(12.5);
    inventory.transfer(held, chilled, 1);
    temp.OnUpdate(100);
    inventory.transfer(chilled, held, 1);
    for (let second = 0; second < 21; second++) {
      temp.OnUpdate(1);
    }
    expect(item.isRemoved).toBe(true);
    expect(inventory.getEntity(held)).toBeNull();
  } finally {
    inventory.dispose();
  }
});

it('honours lowcool, nocool, heater falloff and ignored stones', () => {
  const item = testItem({ itemId: 'heatrock', count: 1 });
  const fridge = createEmptyEntity('icebox').instance;
  fridge.addTag('fridge');
  fridge.addTag('lowcool');
  item.components.inventoryitem.BindHolder(fridge);
  const source = createEmptyEntity('fire').instance;
  addComponent(source, 'heater', Heater).SetHeat(60);
  // Half the 10-unit radius away: 60 * (1 - .5²) = 45.
  source.setPosition(dstUnitsToWorld(5), 0, 0);
  TheSim.BindEnts({
    FindEntities: (_x, _y, _z, _radius, _musttags, canttags = []) =>
      canttags.some(tag => source.hasTag(tag)) ? [] : [source],
    FindFirstEntityWithTag: () => undefined,
  });
  const temp = item.AddTemperature(35);
  try {
    temp.OnUpdate(10);
    expect(temp.GetCurrent()).toBe(30);
    fridge.addTag('nocool');
    temp.OnUpdate(1);
    expect(temp.GetCurrent()).toBe(31);
    expect(temp.externalheaterpower).toBeCloseTo(0.75);
    temp.SetTemperature(40);
    temp.OnUpdate(1);
    expect(temp.GetCurrent()).toBe(40);
    temp.IgnoreTags('heatrock');
    source.addTag('heatrock');
    temp.OnUpdate(1);
    expect(temp.GetCurrent()).toBe(39);
  } finally {
    item.destroy();
    source.remove();
  }
});

it('saves a spawned fridge with skinned cold stones and food through c_save and reloads their state', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const inventory = createPickupInventory(),
    restored = createPickupInventory();
  const ambient = testWorld.temperature,
    perishWorld = createPerishWorld(ambient),
    clock = perishWorld.perishClock;
  inventoryItemWorld(inventory);
  inventoryItemWorld(restored);
  inventory.entities.bindPerishWorld(perishWorld);
  const scene = new THREE.Scene();
  const world = {
    scene,
    player: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    registerContainer: (...args: Parameters<typeof inventory.registerContainer>) =>
      inventory.registerContainer(...args),
    unregisterContainer: (...args: Parameters<typeof inventory.unregisterContainer>) =>
      inventory.unregisterContainer(...args),
    restoreItem: (record: Parameters<typeof inventory.entities.restore>[0]) => inventory.entities.restore(record),
  } as unknown as WorldContext;
  const placement = managedBuildings(world, { consume: () => false });
  const restoredPlacement = managedBuildings(
    {
      ...world,
      registerContainer: (...args: Parameters<typeof restored.registerContainer>) =>
        restored.registerContainer(...args),
      unregisterContainer: (...args: Parameters<typeof restored.unregisterContainer>) =>
        restored.unregisterContainer(...args),
      restoreItem: (record: Parameters<typeof restored.entities.restore>[0]) => restored.entities.restore(record),
    } as unknown as WorldContext,
    { consume: () => false },
  );
  let restoredClock: WorldPerishClock | undefined;
  try {
    const spawn = async (id: string) => {
      if (id !== 'icebox') {
        return false;
      }
      await placement.spawnFromSave('icebox', {
        id: 'fridge',
        transform: { position: [3, 0, -6], rotationY: 0 },
        skinname: 'icebox_crystal',
        components: { building: {}, lunarhailbuildup: { workleft: 2, buildupcurrent: 0.5 } },
      });
      return true;
    };
    expect(
      (await executeDebugCommand('c_spawn("icebox"); c_give("heatrock"); c_give("red_cap", 2)', inventory, spawn)).ok,
    ).toBe(true);
    // Only the building exists: there is no ice box item.
    expect((await executeDebugCommand('c_give("icebox")', inventory)).ok).toBe(false);
    const stone = inventory.getEntity(held)!,
      food = inventory.getEntity(inventorySlotAddress(1))!;
    stone.skinId = 'heatrock_fantasy';
    inventory.configureItem(stone);
    inventory.transfer(held, chilled, 1);
    inventory.transfer(inventorySlotAddress(1), { ...chilled, slotKey: '1' }, 2);
    stone.components.temperature!.OnUpdate(35);
    perishWorld.advance(7);
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
          json = serializeSave(
            template,
            {
              entities: {
                icebox: placement.exportRecords().map(({ record }) => ({
                  ...record,
                  transform: { ...record.transform, position: [...record.transform.position] },
                })),
              },
              inventory: inventory.exportSaved(),
              elapsedSeconds: clock.GetTick().time,
              playerTransform: { position: [0, 0, 0], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const save = deserializeSave(json, SAVE_CATALOG),
      record = save.world.entities.icebox[0];
    expect(record.transform.position).toEqual([3, 0, -6]);
    expect(record.skinname).toBe('icebox_crystal');
    expect(record.components).toMatchObject({ lunarhailbuildup: { workleft: 2, buildupcurrent: 0.5 } });
    const overfull = JSON.parse(json);
    overfull.world.entities.icebox[0].components.lunarhailbuildup.workleft = 4;
    expect(() => deserializeSave(JSON.stringify(overfull), SAVE_CATALOG)).toThrow(/lunarhailbuildup/);
    // A structure's record.skinname names one of its own skins: another prefab's is refused.
    const foreign = JSON.parse(json) as { world: { entities: { icebox: { skinname?: string }[] } } };
    foreign.world.entities.icebox[0].skinname = 'cookpot_candy';
    expect(() => deserializeSave(JSON.stringify(foreign), SAVE_CATALOG)).toThrow('world.entities.icebox[0].skinname');
    const restoredWorld = createPerishWorld(ambient, save.world.elapsedSeconds);
    restoredClock = restoredWorld.perishClock;
    restored.entities.bindPerishWorld(restoredWorld);
    const box = prefabInstance(restoredPlacement.spawnFromSave('icebox', record))!;
    expect([box.skinId, box.AnimState.IsCurrentAnimation('closed')]).toEqual(['icebox_crystal', true]);
    expect(box.components.lunarhailbuildup!.OnSave()).toEqual({ workleft: 2, buildupcurrent: 0.5 });
    const loaded = restored.getEntity(chilled)!;
    expect(loaded.snapshot()).toEqual(stone.snapshot());
    expect(loaded.getComponent<HeatRock>('heatrock')!.range.value).toBe(1);
    // The loaded temperature reaches the stone's range clip, and so its image, through the sprite's effect.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(restored.getStackSpec(loaded.snapshot())).toMatchObject({
      icon: 'heatrock_fantasy1.tex',
      atlas: 'images/inventoryimages2.xml',
    });
    expect(restored.getEntity({ ...chilled, slotKey: '1' })!.snapshot()).toEqual(food.snapshot());
    loaded.components.temperature!.OnUpdate(10);
    expect(loaded.components.temperature!.GetCurrent()).toBe(0);
    expect(loaded.components.fueled!.currentfuel).toBe(100);
    // The saved session ends here: the restored one moves the one game clock past the old world's perish time.
    placement.dispose();
    inventory.dispose();
    restoredWorld.advance(10);
    restored.getEntity({ ...chilled, slotKey: '1' })!.components.perishable.flush();
    expect(restored.getEntity({ ...chilled, slotKey: '1' })!.components.perishable.GetPercent()).toBeCloseTo(
      1 - 8.5 / 4800,
    );
    const invalid = JSON.parse(json);
    invalid.world.entities.icebox[0].components.container.items[1].components.temperature.current = 91;
    expect(() => deserializeSave(JSON.stringify(invalid), SAVE_CATALOG)).toThrow();
  } finally {
    placement.dispose();
    restoredPlacement.dispose();
    inventory.dispose();
    restored.dispose();
    clock.dispose();
    restoredClock?.dispose();
  }
});
