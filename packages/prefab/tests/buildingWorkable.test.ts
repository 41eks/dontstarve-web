import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { entityOf } from '../../../tests/fixtures/entityFixture';
import { MakeSmallBurnable } from '../src/standardcomponents';
import { fixedCamera } from '../src/followcamera';
import { createSignal } from '../../signals/src';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { prefabInstance } from '../src/prefabInstance';
import type { WorldContext } from '../src/worldContext';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { workTargets } from '../../../tests/fixtures/workTargets';
import { testItem, testRestoreItem } from '../../../tests/fixtures/testInventory';
import { SAVE_CATALOG } from '../../../src/save/catalog';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
vi.mock('../src/sound', () => ({ PlaySound: vi.fn(() => ({ stop: vi.fn() })) }));

it('restores container contents, drops their live entities at the building foot and finishes on work two', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const inventory = createPickupInventory();
  const scene = new THREE.Scene(),
    dropLoot = vi.fn(),
    dropped: unknown[] = [];
  const dropItem = inventory.DropItem;
  // The store's drops, each the inst inventoryitem:OnDropped sets down.
  vi.spyOn(inventory, 'DropItem').mockImplementation(function (this: typeof inventory, ...args) {
    dropped.push(args[0]);
    return dropItem.apply(this, args);
  });
  const world = {
    scene,
    player: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    TheCamera: fixedCamera(45),
    renderer: { domElement: new EventTarget() } as unknown as THREE.WebGLRenderer,
    dropLoot,
    registerContainer: (id, container) => inventory.registerContainer(id, container),
    unregisterContainer: (id, container) => inventory.unregisterContainer(id, container),
    spawnItem: testItem,
    restoreItem: testRestoreItem,
  } as WorldContext;
  const placement = managedBuildings(world, { consume: () => false });
  try {
    const model = await placement.spawnFromSave('icebox', {
      id: 'icebox',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: {
        building: {},
        container: {
          items: {
            1: {
              id: 'stored_food',
              prefab: 'seeds',
              components: { stackable: { stack: 3 }, perishable: { time: 0.6 * SAVE_CATALOG.items.seeds.perishTime! } },
            },
          },
        },
      },
    });
    const target = workTargets('HAMMER')[0],
      address = { containerId: 'world:icebox:icebox', slotKey: '0' };
    const item = inventory.getEntity(address)!;
    const before = item.snapshot();
    target.work();
    expect(target.entity.hasTag('HAMMER_workable')).toBe(true);
    expect(target.entity.components.workable!.GetWorkLeft()).toBe(1);
    expect(inventory.getEntity(address)).toBeNull();
    expect(dropped).toEqual([item]);
    expect(item.snapshot()).toEqual(before);
    expect(item.transform.position.toArray()).toEqual([3, 0, -6]);
    expect(dropLoot).not.toHaveBeenCalled();
    target.work();
    target.work();
    expect(target.entity.hasTag('HAMMER_workable')).toBe(false);
    await vi.waitFor(() => expect(model.parent).toBeNull());
    expect(placement.exportRecords()).toEqual([]);
    expect(dropLoot.mock.calls.flatMap(([items]) => items)).toEqual([
      { itemId: 'goldnugget', count: 1 },
      { itemId: 'gears', count: 1 },
      { itemId: 'cutstone', count: 1 },
    ]);
    expect(dropLoot.mock.calls.every(([, position]) => position.equals(new THREE.Vector3(3, 0, -6)))).toBe(true);
    expect(item.isRemoved).toBe(false);
  } finally {
    placement.dispose();
    inventory.dispose();
  }
});

it('burns a chest through shared components, drops its live contents and restores the burnt instance', () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const inventory = createPickupInventory(),
    dropped: unknown[] = [];
  const dropItem = inventory.DropItem;
  // The store's drops, each the inst inventoryitem:OnDropped sets down.
  vi.spyOn(inventory, 'DropItem').mockImplementation(function (this: typeof inventory, ...args) {
    dropped.push(args[0]);
    return dropItem.apply(this, args);
  });
  const world = {
    scene: new THREE.Scene(),
    player: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    TheCamera: fixedCamera(45),
    renderer: { domElement: new EventTarget() } as unknown as THREE.WebGLRenderer,
    registerContainer: (id, container) => inventory.registerContainer(id, container),
    unregisterContainer: (id, container) => inventory.unregisterContainer(id, container),
    spawnItem: testItem,
    restoreItem: testRestoreItem,
  } as WorldContext;
  const placement = managedBuildings(world, { consume: () => false });
  let restored: ReturnType<typeof managedBuildings> | undefined;
  try {
    const model = placement.spawnFromSave('treasurechest', {
      id: 'burning-chest',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: {
        building: {},
        container: {
          items: {
            1: {
              id: 'stored-seeds',
              prefab: 'seeds',
              components: { stackable: { stack: 3 }, perishable: { time: 0.6 * SAVE_CATALOG.items.seeds.perishTime! } },
            },
          },
        },
      },
    });
    const inst = prefabInstance(model)!;
    const item = inventory.getEntity({ containerId: 'world:treasurechest:burning-chest', slotKey: '0' })!;
    const before = item.snapshot(),
      burnable = inst.components.burnable!;
    const dispose = vi.spyOn(burnable, 'OnRemoveFromEntity');
    expect(burnable.inst).toBe(inst);
    burnable.Ignite();
    expect(inst.sprite.fx.value.size).toBe(1);
    placement.update(10);
    expect(inst.hasTag('burnt')).toBe(true);
    expect(inst.components.workable!.GetWorkLeft()).toBe(1);
    expect(inst.components.container).toBeUndefined();
    expect(inst.components.burnable).toBeUndefined();
    expect(inst.components.propagator).toBeUndefined();
    expect(inst.sprite.fx.value.size).toBe(0);
    expect(dropped).toEqual([item]);
    expect(item.snapshot()).toEqual(before);
    expect(item.transform.position.toArray()).toEqual([3, 0, -6]);
    const record = placement.exportRecords()[0].record;
    expect(record).toMatchObject({ id: 'burning-chest', components: { building: { burnt: true } } });
    placement.dispose();
    expect(dispose).toHaveBeenCalledOnce();

    restored = managedBuildings(world, { consume: () => false });
    const loaded = prefabInstance(restored.spawnFromSave('treasurechest', record))!;
    expect(loaded.entityId).toBe(inst.entityId);
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(loaded.hasTag('burnt')).toBe(true);
    expect(loaded.components.workable!.GetWorkLeft()).toBe(1);
    expect(loaded.components.container).toBeUndefined();
    expect(restored.exportRecords()[0].record).toEqual(record);
    // A burnt record that still lists items: Container:OnLoad runs first, so the prefab's onload drops them.
    const stocked = prefabInstance(
      restored.spawnFromSave('treasurechest', {
        id: 'stocked-burnt',
        transform: { position: [8, 0, 1], rotationY: 0 },
        components: {
          building: { burnt: true },
          container: { items: { 1: { id: 'saved-log', prefab: 'log', components: { stackable: { stack: 2 } } } } },
        },
      }),
    )!;
    expect(stocked.components.container).toBeUndefined();
    const saved = inventory.entities.get('saved-log')!;
    expect(saved.components.inventoryitem.owner).toBeNull();
    expect(saved.transform.position.toArray()).toEqual([8, 0, 1]);
  } finally {
    placement.dispose();
    restored?.dispose();
    inventory.dispose();
  }
});

it('finishes a standard structure burn on the default deadline and removes its burnable', () => {
  const inst = entityOf(new THREE.Group(), 'structure', ['structure']);
  const scheduler = new GameTimeScheduler();
  const burntup = vi.fn();
  inst.ListenForEvent('burntup', burntup);
  inst.BindScheduler(scheduler);
  const burnable = MakeSmallBurnable(inst, undefined, undefined, true);
  try {
    burnable.Ignite();
    scheduler.advance(9);
    expect(burnable.IsBurning()).toBe(true);
    expect(inst.persists).toBe(true);
    expect(burntup).not.toHaveBeenCalled();
    scheduler.advance(1);
    expect(inst.hasTag('burnt')).toBe(true);
    expect(inst.components.burnable).toBeUndefined();
    expect(burntup).toHaveBeenCalledOnce();
  } finally {
    inst.remove();
    scheduler.dispose();
  }
});
