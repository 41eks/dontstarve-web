import { Update } from '../../packages/prefab/src/update';
import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import { withEntity } from '../fixtures/entityFixture';
import { pickupDoer } from '../fixtures/playerDoer';
import { readFile } from 'node:fs/promises';
import { prefabDisplay } from '../../packages/display/src';
import { prefabInstance as lookupPrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { performPickupAction } from '../../packages/stategraphs/src/pickup';
import * as THREE from 'three';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ItemWorldFixture, itemAt } from '../fixtures/itemWorldFixture';
import { EventEmitter } from '@dontstarve-web/signals';
import type { WorldEvents } from '../../packages/prefab/src/worldContext';
import { reskinEntity } from '../../packages/prefab/src/reskin_tool';
import { workTargets } from '../fixtures/workTargets';
import { miniMapEntities } from '../../packages/map/src/minimapEntities';

import { inventorySlotAddress } from '../../packages/inventory/src';
import { removeComponent } from '../../packages/prefab/src/components';
import { TrapItem, TRAP_CONFIG } from '../../packages/prefab/src/trap';
import type { TrapSave } from '../../packages/prefab/src/components/trap';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { EntityRegistry } from '../../src/entityRegistry';
import { executeDebugCommand } from '../../src/debugCommands';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { useTestTileMap } from '../fixtures/tileMapFixture';
import { TheSim } from '../../packages/prefab/src/TheSim';

vi.mock('@dontstarve-web/animation/imageAtlas', () => ({
  loadImageAtlas: async () => ({
    require: () => ({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 255]) }),
  }),
}));

// This suite checks save/transfer state on the item prefabs; the item art is never loaded.
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  const scene = new THREE.Scene();
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  });
  const inventory = createPickupInventory();
  const pickup = vi.spyOn(inventory, 'GiveItem');
  const player = withEntity(new THREE.Group(), 'wilson');
  const worldEvents = new EventEmitter<WorldEvents>();
  const manager = new ItemWorldFixture(
    scene,
    new THREE.PerspectiveCamera(),
    { domElement: canvas } as unknown as THREE.WebGLRenderer,
    inventory,
    '/dst/data/anim',
    player,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    worldEvents,
  );
  const doer = pickupDoer(player, inventory);
  const pick = (model: THREE.Object3D) => performPickupAction(itemAt(model), doer);
  return { manager, scene, pickup, pick, player, inventory, canvas, worldEvents };
}

const definition = { itemId: 'log', count: 1, name: 'Log', icon: 'log.tex' };

describe('ground item save records', () => {
  it('updates placement from logical movement and tags without forcing visual matrix updates', async () => {
    const { manager, inventory } = setup();
    try {
      const origin = new THREE.Vector3();
      const model = await manager.spawnFromSave('stationary:log', definition, origin);
      await prefabDisplay(model)!.artLoaded();
      const entity = manager.entities.get('stationary:log')!;
      expect(model.position).toBe(entity.transform.position);
      expect(lookupPrefabInstance(model)!.position).toBe(model.position);
      const matrices = vi.spyOn(model, 'updateWorldMatrix');
      const copies = vi.spyOn(model.position, 'copy');
      for (let frame = 0; frame < 10; frame++) {
        manager.update(0.1, new THREE.Quaternion());
      }
      expect(matrices).not.toHaveBeenCalled();
      expect(copies).not.toHaveBeenCalled();
      expect(TheSim.FindEntities(origin.x, origin.y, origin.z, 1)).toEqual([entity]);

      // A thrown inst comes down where its flight ends: the world's spatial index follows its position write.
      entity.transform.setPosition(24, 0, 0);
      entity.PushEvent('on_landed');
      expect(model.position.toArray()).toEqual([24, 0, 0]);
      manager.update(0.1, new THREE.Quaternion());
      expect(matrices).not.toHaveBeenCalled();
      expect(copies).not.toHaveBeenCalled();
      expect(TheSim.FindEntities(origin.x, origin.y, origin.z, 1)).toHaveLength(0);
      expect(
        TheSim.FindEntities(
          entity.transform.position.x,
          entity.transform.position.y,
          entity.transform.position.z,
          1,
        ).map(inst => inst.prefab),
      ).toEqual(['log']);
      matrices.mockClear();
      const turned = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 3);
      manager.update(0.1, turned);
      expect(matrices).not.toHaveBeenCalled();
      manager.update(0.1, turned);
      expect(matrices).not.toHaveBeenCalled();
    } finally {
      manager.dispose();
      inventory.dispose();
    }
  });

  it('restores a thermal stone temperature and unfinished usage cycle with its skin and durability', async () => {
    const original = setup(),
      restored = setup();
    const position = new THREE.Vector3(4, 0, 5);
    const stone = {
      itemId: 'heatrock',
      count: 1,
      name: 'Thermal Stone',
      icon: 'heatrock_fantasy5.tex',
      skinId: 'heatrock_fantasy',
      remainingFuel: 62.5,
      temperature: { current: 66 },
      highTemp: 66,
    };
    try {
      await original.manager.spawnFromSave('thermal-stone', stone, position);
      const record = original.manager.exportRecords()[0];
      // GetSaveRecord: the skin on the record; fueled, temperature and heatrock.lua's highTemp in its data.
      expect(record).toMatchObject({
        id: 'thermal-stone',
        transform: { position: [4, 0, 5] },
        skinname: 'heatrock_fantasy',
        components: { fueled: { fuel: 62.5 }, temperature: { current: 66 }, highTemp: 66 },
      });
      restored.manager.restore('heatrock', record);
      expect(restored.manager.exportRecords()).toEqual([record]);
    } finally {
      original.manager.dispose();
      original.inventory.dispose();
      restored.manager.dispose();
      restored.inventory.dispose();
    }
  });

  it('queries only the requested prefab using live positions without duplicate entries', async () => {
    const { manager, inventory } = setup();
    const position = new THREE.Vector3(8, 0, 9);
    try {
      const unrelated = manager.spawnFromSave('unrelated', { ...definition, itemId: 'ash' }, new THREE.Vector3());
      // SpawnPrefab is synchronous: the inst is queryable at its position as soon as it is restored.
      const model = manager.spawnFromSave('query:log', definition, position);
      const entity = manager.entities.get('query:log')!;
      expect([...manager.iteratePrefabPositions('log')]).toEqual([entity.transform.position]);
      model.removeFromParent(); // A logical ground item remains queryable without attached art.
      expect([...manager.iteratePrefabPositions('log')]).toHaveLength(1);
      const exportRecords = vi.spyOn(manager, 'exportRecords');
      const snapshot = vi.spyOn(entity, 'snapshot');
      const unrelatedEntity = itemAt(unrelated);
      const unrelatedSnapshot = vi.spyOn(unrelatedEntity, 'snapshot');
      const unrelatedTags = vi.spyOn(unrelatedEntity, 'hasTag');
      entity.transform.setPosition(20, 0, -30);
      entity.persists = false; // Lua spatial queries include live, non-persistent entities too.
      expect([...manager.iteratePrefabPositions('log')]).toEqual([entity.transform.position]);
      expect([...manager.iteratePrefabPositions('log')][0]).toBe(entity.transform.position);
      entity.addTag('INLIMBO');
      expect([...manager.iteratePrefabPositions('log')]).toEqual([]);
      entity.removeTag('INLIMBO');
      expect(exportRecords).not.toHaveBeenCalled();
      expect(snapshot).not.toHaveBeenCalled();
      expect(unrelatedSnapshot).not.toHaveBeenCalled();
      expect(unrelatedTags).not.toHaveBeenCalled();
      expect(inventory.GiveItem(entity)).toBe(true);
      expect([...manager.iteratePrefabPositions('log')]).toEqual([]);
      entity.destroy();
      expect([...manager.iteratePrefabPositions('log')]).toEqual([]);
    } finally {
      manager.dispose();
      inventory.dispose();
    }
  });

  it('spawns no inst of a prefab the world does not have', async () => {
    const { manager, inventory } = setup();
    try {
      expect(() =>
        manager.spawnFromSave('unknown', { ...definition, itemId: 'not_an_item' }, new THREE.Vector3()),
      ).toThrow('Unknown prefab');
      expect(manager.entities.get('unknown')).toBeUndefined();
      expect(manager.exportRecords()).toEqual([]);
    } finally {
      manager.dispose();
      inventory.dispose();
    }
  });

  it('spawns ash through scene events, preserves its saved identity and position, and stops listening on disposal', async () => {
    const first = setup(),
      restored = setup();
    try {
      const position = new THREE.Vector3(7, 0, 9);
      first.worldEvents.emit('spawnAsh', position);
      position.set(100, 0, 100);
      await new Promise(resolve => setTimeout(resolve, 0));
      const records = first.manager.exportRecords();
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({ transform: { position: [7, 0, 9] }, components: {} });
      expect(first.manager.exportEntities()).toHaveProperty('ash');
      expect(restored.manager.exportRecords()).toEqual([]);
      restored.manager.restore('ash', records[0]);
      expect(restored.manager.exportRecords()).toEqual(records);
      const spawn = vi.spyOn(first.manager, 'spawnFromSave');
      first.manager.dispose();
      first.worldEvents.emit('spawnAsh', position);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(spawn).not.toHaveBeenCalled();
      expect(restored.manager.exportRecords()).toEqual(records);
    } finally {
      first.manager.dispose();
      restored.manager.dispose();
      first.inventory.dispose();
      restored.inventory.dispose();
    }
  });

  it('places inventory overflow on the ground at once, saved once and restored', async () => {
    const { manager, inventory, player } = setup();
    try {
      const capacity = inventory.GetNumSlots() * inventory.getStackSpec({ itemId: 'log', count: 1 }).maxStack;
      expect(inventory.add('log', capacity)).toBe(true);
      player.position.set(4, 0, 5);
      const entity = inventory.entities.create({ itemId: 'log', count: 1 });
      expect(inventory.GiveItem(entity, new THREE.Vector3(8, 0, 9))).toBe(true);
      // The held stacks' displays leave the scene as their lifecycle effects run; the overflow lies in it.
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(manager.renderEntities).toHaveLength(1);
      expect([...manager.iteratePrefabPositions('log')]).toEqual([entity.transform.position]);
      const records = manager.exportRecords();
      expect(records).toHaveLength(1);
      expect(records[0].id).toBe(entity.id);
      expect(records[0].transform.position).toEqual([4, 0, 5]);
      expect(records[0].components).toEqual({});
      // Its display loading the art adds no other record.
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(manager.exportRecords()).toEqual(records);
      expect([...manager.iteratePrefabPositions('log')]).toEqual([entity.transform.position]);
      expect(inventory.count('log')).toBe(capacity);
      const restored = setup();
      try {
        restored.manager.restore('log', records[0]);
        expect(restored.manager.exportRecords()).toEqual(records);
      } finally {
        restored.manager.dispose();
        restored.inventory.dispose();
      }
    } finally {
      manager.dispose();
      inventory.dispose();
    }
  });

  it('spawns a ground stack synchronously, so it is saved before its art has loaded', () => {
    const { manager } = setup();
    const entity = manager.spawnGroundItem({ ...definition, count: 2 }, new THREE.Vector3(4, 0, 5));
    const records = manager.exportRecords();
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(entity?.id);
    expect(records[0].transform.position).toEqual([4, 0, 5]);
    expect(records[0].components).toEqual({ stackable: { stack: 2 } });
    manager.dispose();
    expect(manager.exportRecords()).toEqual([]);
  });
  it('keeps the entity transform and root through rendering, reskinning, pickup, drop and saves', async () => {
    const { manager, scene, player, inventory, pick } = setup();
    const backpack = {
      itemId: 'backpack',
      count: 1,
      name: 'Backpack',
      icon: 'backpack.tex',
      container: { slotCount: 8, slots: [{ slotKey: '2', item: { entityId: 'bag:log', itemId: 'log', count: 3 } }] },
    };
    const model = await manager.spawnFromSave('bag:position', backpack, new THREE.Vector3(2, 0.25, 3));
    const entity = manager.entities.get('bag:position')!;
    expect(entity).toBeInstanceOf(PrefabInstance);
    expect(lookupPrefabInstance(model)).toBe(entity);
    const position = model.position;
    expect(lookupPrefabInstance(model)!.position).toBe(position);
    expect(entity.transform.position).toBe(position);
    expect(manager.renderEntities[0].footPosition).toBe(position);
    const minimap = entity.MiniMapEntity!;
    const marker = [...miniMapEntities()].find(marker => marker.position === position)!;
    expect(minimap.position).toBe(position);
    expect(marker).toBeDefined();
    model.position.set(12, 0.25, 13);
    // The entities stand on the ground: the saved position drops a height.
    expect(manager.exportRecords()[0].transform.position).toEqual([12, 0, 13]);
    expect(manager.renderEntities[0].footPosition.toArray()).toEqual([12, 0.25, 13]);
    manager.update(0, new THREE.Quaternion());
    expect(entity.transform.position).toBe(position);

    entity.transform.setPosition(20, 0.5, 21);
    expect(reskinEntity(manager.reskinTargets[0])).toBe(true);
    // Reskinning changes the sprite json while the same model keeps the authoritative transform.
    expect(manager.renderEntities[0].object).toBe(model);
    expect(entity.sprite.skinId.value).toBeDefined();
    manager.update(0, new THREE.Quaternion());
    expect(model.position).toBe(position);
    expect(entity.transform.position).toBe(position);
    expect(manager.entities.get(entity.id)).toBe(entity);
    expect([...manager.iteratePrefabPositions('backpack')]).toEqual([entity.transform.position]);
    const saved = manager.exportRecords()[0];
    expect(saved.transform.position).toEqual([20, 0, 21]);
    // container.lua OnSave in the backpack's own record; GetSaveRecord's skinname beside it.
    expect(saved.components.container).toEqual({
      items: { 3: { id: 'bag:log', prefab: 'log', components: { stackable: { stack: 3 } } } },
    });
    expect(saved.skinname).toBe(entity.skinId);
    const restored = setup();
    const restoredModel = restored.manager.restore('backpack', saved);
    expect(restored.manager.entities.get(saved.id)!.transform.position).toBe(restoredModel.position);
    expect(restored.manager.exportRecords()).toEqual([saved]);
    // The restored definition named a skin; once the inst's sprite drops it, the save follows the inst alone.
    expect(saved.skinname).toBeDefined();
    restored.manager.entities.get(saved.id)!.skinId = undefined;
    expect(restored.manager.groundStacks()[0]).not.toHaveProperty('skinId');
    restored.manager.dispose();

    // Input checks current entity coordinates before the next active frame.
    entity.transform.setPosition(30, 0, 31);
    player.position.set(30, 0, 31);
    const equip = vi.spyOn(inventory, 'Equip');
    equip.mockReturnValueOnce(false);
    pick(model);
    expect(manager.exportRecords()[0].transform.position).toEqual([30, 0, 31]);
    pick(model);
    expect(inventory.GetEquippedItem('body')).toBe(entity);
    await vi.waitFor(() => expect(model.parent).toBeNull()); // RemoveFromScene, as the display's lifecycle effect runs.
    expect(manager.exportRecords()).toEqual([]);
    const dropped = vi.fn();
    entity.ListenForEvent('ondropped', dropped);
    inventory.DropItem(entity, true, undefined, new THREE.Vector3(40, 0, 41));
    expect(dropped).toHaveBeenCalledOnce();
    // ReturnToScene: the display mounts the same root again as its lifecycle effect runs.
    await vi.waitFor(() => expect(scene.children).toHaveLength(1));
    const droppedModel = scene.children[0];
    expect(droppedModel).toBe(model);
    expect(droppedModel.position).toBe(position);
    expect(entity.transform.position).toBe(droppedModel.position);
    expect(lookupPrefabInstance(droppedModel)!.position).toBe(droppedModel.position);
    expect(lookupPrefabInstance(droppedModel)).toBe(entity);
    expect(minimap.position).toBe(droppedModel.position);
    expect(marker.position).toBe(droppedModel.position);
    expect(manager.exportRecords()[0].transform.position).toEqual([40, 0, 41]);
    manager.dispose();
  });

  it('flings one entity per loot piece, keeps flight heights out of saves and stops motion on pickup', async () => {
    const { manager, pickup, player, pick } = setup();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      manager.flingLoot([{ ...definition, count: 3 }], new THREE.Vector3(1, 0, 2));
      const models = manager.renderEntities.map(({ object }) => object);
      expect(models).toHaveLength(3);
      expect(manager.groundStacks().map(stack => stack.count)).toEqual([1, 1, 1]);
      // update.lua 270-275: an entity that started updating joins UpdatingEnts after the update it started in.
      Update(0);
      manager.update(0.1, new THREE.Quaternion());
      expect(models.every(model => model.children[0].position.y > 0 && model.position.y === 0)).toBe(true);
      expect(manager.exportRecords().every(record => record.transform.position[1] === 0)).toBe(true);
      const model = models[0];
      player.position.copy(model.position);
      const entity = itemAt(model);
      const position = model.position.clone();
      pick(model);
      expect(pickup).toHaveBeenCalledWith(entity, position);
      await vi.waitFor(() => expect(model.parent).toBeNull());
      // The entity keeps its sprite json in the inventory: dropped again, it starts on the ground.
      expect(entity.sprite.sprite.value.visualHeight ?? 0).toBe(0);
      const pickedUpPosition = model.position.clone();
      manager.update(5, new THREE.Quaternion());
      expect(model.position).toEqual(pickedUpPosition);
      expect(manager.exportRecords()).toHaveLength(2);
      expect(models.slice(1).every(model => model.children[0].position.y === 0)).toBe(true);
      const records = manager.exportRecords();
      manager.update(5, new THREE.Quaternion());
      expect(manager.exportRecords()).toEqual(records);
    } finally {
      manager.dispose();
    }
  });

  it('dispatches prefab events only after successful transfers and distinguishes restore from drop', async () => {
    const { manager, pickup, pick } = setup();
    expect(await manager.drop(definition, new THREE.Vector3(), () => false)).toBe(false);
    expect(() =>
      manager.drop(definition, new THREE.Vector3(), () => {
        throw new Error('transfer failed');
      }),
    ).toThrow('transfer failed');
    // Refused drops make no inst.
    expect(manager.entities.values()).toEqual([]);
    const original = manager.entities.create({ itemId: 'log', count: 1 }),
      events: string[] = [];
    for (const type of ['ondropped', 'onputininventory'] as const) {
      original.ListenForEvent(type, () => events.push(type));
    }
    expect(await manager.drop(definition, new THREE.Vector3(3, 7, 4), () => original)).toBe(true);
    expect(events).toEqual(['ondropped']);
    const model = original.transform.model;
    expect(model.position.toArray()).toEqual([3, 0, 4]);
    pickup.mockReturnValueOnce(false);
    pick(model);
    expect(events).toEqual(['ondropped']);
    expect(manager.exportRecords()).toHaveLength(1);
    pick(model);
    expect(events).toEqual(['ondropped', 'onputininventory']);
    expect(original.isRemoved).toBe(false);
    expect(lookupPrefabInstance(model)).toBe(original);
    expect(manager.exportRecords()).toHaveLength(0);
    // SpawnSaveRecord restores an inst where it was saved, without dropping it.
    const pushed = vi.spyOn(PrefabInstance.prototype, 'PushEvent');
    const restored = manager.spawnFromSave('restored-events', definition, new THREE.Vector3(2, 0.25, 3));
    expect(pushed.mock.calls.map(([name]) => name)).not.toContain('ondropped');
    expect(restored.position.toArray()).toEqual([2, 0, 3]);
    manager.update(0, new THREE.Quaternion());
    expect(manager.exportRecords()[0].transform.position).toEqual([2, 0, 3]);
    manager.dispose();
  });
  it('saves live drops at their ground position and excludes failed drops and picked-up items', async () => {
    const { manager, scene, pickup, pick, player } = setup();
    player.position.set(8, 0, 9);
    expect(await manager.drop(definition, new THREE.Vector3(8, 30, 9), () => false)).toBe(false);
    expect(manager.exportRecords()).toEqual([]);
    expect(await manager.drop(definition, new THREE.Vector3(8, 30, 9), () => true)).toBe(true);
    const [record] = manager.exportRecords();
    expect(record.id).toBe(lookupPrefabInstance(scene.children[0])?.entityId);
    expect(record.transform.position).toEqual([8, 0, 9]);
    expect(record.components).toEqual({});
    record.components.stackable = { stack: 20 };
    expect(manager.groundStacks()[0].count).toBe(1);
    const entity = itemAt(scene.children[0]);
    pick(scene.children[0]);
    expect(pickup).toHaveBeenCalledWith(entity, new THREE.Vector3(8, 0, 9));
    expect(manager.exportRecords()).toEqual([]);
    await vi.waitFor(() => expect(scene.children).toHaveLength(0));
  });

  it("restores a saved player item as the world's prefab inst, so it is drawn once it is dropped", async () => {
    const { manager, scene, inventory } = setup();
    try {
      const address = { containerId: 'player:inventory', slotKey: '0' };
      inventory.replaceState(
        { bufferedBuilds: [], slots: [{ address, item: { itemId: 'flint', count: 2, entityId: 'saved-flint' } }] },
        {},
      );
      const flint = inventory.getEntity(address)!;
      // Held: the manager's own inst, in limbo and out of the scene.
      expect(manager.prefabs.get('saved-flint')).toBe(flint);
      expect(prefabDisplay(flint.transform.model)).toBeDefined();
      expect(flint.inlimbo).toBe(true);
      inventory.DropEverything();
      await vi.waitFor(() => expect(flint.transform.model.parent).toBe(scene));
      expect(flint.inlimbo).toBe(false);
      expect(flint.sprite.sprite.value.clip.none).toBeUndefined();
      expect(manager.exportRecords().map(record => record.id)).toEqual(['saved-flint']);
    } finally {
      manager.dispose();
      inventory.dispose();
    }
  });

  it('splits a dropped butterfly stack into one living entity per butterfly', async () => {
    const { manager, scene, inventory } = setup();
    try {
      expect(inventory.add('butterfly', 3)).toBe(true);
      inventory.DropEverything();
      await new Promise(resolve => setTimeout(resolve, 0));
      await new Promise(resolve => setTimeout(resolve, 0));
      const records = manager.exportRecords();
      expect(manager.groundStacks().map(stack => stack.count)).toEqual([1, 1, 1]);
      expect(new Set(records.map(record => record.id)).size).toBe(3);
      expect(scene.children).toHaveLength(3);
    } finally {
      manager.dispose();
      inventory.dispose();
    }
  });

  it('requires NET for living butterflies and keeps a failed capture in the world', async () => {
    const { manager, scene, pickup, canvas, inventory } = setup();
    const butterfly = { itemId: 'butterfly', count: 1, name: '蝴蝶', icon: 'butterfly.tex' };
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await manager.drop(butterfly, new THREE.Vector3(), () => true);
    const entity = manager.entities.get(lookupPrefabInstance(scene.children[0])!.entityId!)!;
    await prefabDisplay(scene.children[0])!.artLoaded();
    // The brain's priority scatter and Wander's initial wait come first, then the butterfly flies.
    for (let frame = 0; frame < 40; frame++) {
      manager.update(0.1, new THREE.Quaternion());
    }
    expect(entity.transform.position.length()).toBeGreaterThan(0);
    expect(scene.children[0].position.toArray()).toEqual(entity.transform.position.toArray());
    vi.spyOn(THREE.Raycaster.prototype, 'intersectObjects').mockReturnValue([
      { object: scene.children[0] } as THREE.Intersection,
    ]);
    canvas.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, clientX: 50, clientY: 50 }));
    expect(pickup).not.toHaveBeenCalled();
    const [target] = workTargets('NET');
    pickup.mockImplementationOnce(entity => {
      entity.PushEvent('ondropped', undefined);
      return false;
    });
    expect(
      target.work({ components: { inventory } }) &&
        (!!target.entity.components.inventoryitem?.owner || target.entity.isRemoved),
    ).toBe(false);
    expect(target.isValid()).toBe(true);
    expect(manager.exportRecords()).toHaveLength(1);
    expect(
      target.work({ components: { inventory } }) &&
        (!!target.entity.components.inventoryitem?.owner || target.entity.isRemoved),
    ).toBe(true);
    expect(target.isValid()).toBe(false);
    expect(
      target.work({ components: { inventory } }) &&
        (!!target.entity.components.inventoryitem?.owner || target.entity.isRemoved),
    ).toBe(false);
    expect(pickup).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(scene.children).toHaveLength(0));
    expect(manager.exportRecords()).toHaveLength(0);
  });
});

describe('trap', () => {
  useTestTileMap();

  const position = new THREE.Vector3(3, 0, -6);
  function trapAt(manager: ItemWorldFixture, id?: string): TrapItem {
    const trap = id ? manager.prefabs.get(id) : manager.prefabs.instances('trap').next().value;
    if (!(trap instanceof TrapItem)) {
      throw new Error('Expected a trap from the shared manager');
    }
    return trap;
  }

  it('restores world and held traps from the real debug save, including linked bait, uses, skin and catch timer', async () => {
    const source = setup();
    const restored = setup();
    const registry = new EntityRegistry([], source.manager.prefabs, () => position, source.manager.displays);
    const loaded = new EntityRegistry([], restored.manager.prefabs, () => position, restored.manager.displays);
    registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
    loaded.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
    const command = (text: string, save?: () => void) =>
      executeDebugCommand(text, source.inventory, prefab => registry.spawn(prefab), save);
    try {
      expect((await command('c_spawn("trap"); c_spawn("trap"); c_give("trap")')).ok).toBe(true);
      const [ground, caught] = [...source.manager.prefabs.instances('trap')].filter(inst => !inst.inlimbo);
      const armed = trapAt(source.manager, ground.entityId);
      const full = trapAt(source.manager, caught.entityId);
      expect(armed.physics.GetRadius()).toBe(TRAP_CONFIG.physics.radius);
      const held = source.inventory.getEntity(inventorySlotAddress(0)) as TrapItem;
      expect(held).toBeInstanceOf(TrapItem);
      held.components.finiteuses.setUses(5);

      armed.components.inventoryitem.OnDropped();
      const bait = itemAt(source.manager.prefabs.spawn('carrot', position).transform.model);
      expect(source.inventory.GiveItem(bait)).toBe(true);
      const baitAction = createBufferedAction('BAIT', {
        doer: pickupDoer(source.player, source.inventory),
        target: armed,
        invobject: bait,
      });
      expect(baitAction.do()).toBe(true);
      expect(baitAction.do()).toBe(false);
      armed.skinId = 'trap_metal';
      armed.components.finiteuses.setUses(3);
      full.components.trap.OnLoad({ sprung: true, loot: ['rabbit'] });
      full.components.timer.StartTimer('foodspoil', 4);
      scheduler.advance(0.1);

      let json = '';
      expect(
        (
          await command('c_save()', () => {
            json = serializeSave(
              deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
              {
                entities: registry.exportRecords(),
                inventory: source.inventory.exportSaved(),
                elapsedSeconds: 0,
                playerTransform: { position: [3, 0, -6], rotationY: 0 },
              },
              SAVE_CATALOG,
            );
          })
        ).ok,
      ).toBe(true);
      const save = deserializeSave(json, SAVE_CATALOG);
      await loaded.restoreAll(save.world.entities);
      loadSavedInventory(restored.inventory, save, SAVE_CATALOG.recipes);
      scheduler.advance(1 / 30);
      const restoredArmed = trapAt(restored.manager, armed.id);
      const restoredFull = trapAt(restored.manager, full.id);
      const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
      expect(restoredHeld?.id).toBe(held.id);
      expect(restoredHeld?.components.finiteuses.GetUses()).toBe(5);
      expect(restoredArmed.position.toArray()).toEqual(position.toArray());
      expect(restoredArmed.components.finiteuses.GetUses()).toBe(3);
      expect(restoredArmed.components.trap.OnSave().bait).toBe(bait.entityId);
      expect(restoredArmed.components.trap.IsBaited()).toBe(true);
      expect(restoredArmed.hasTag('canbait')).toBe(false);
      expect(restoredFull.components.timer.GetTimeLeft('foodspoil')).toBeCloseTo(3.9 - 1 / 30);
      expect(restoredFull.hasTag('trapsprung')).toBe(true);
      expect(restoredFull.sprite.sprite.value.clip).toMatchObject({ name: 'trap_loop', loop: false });

      restoredArmed.setActive(false);
      expect(restoredArmed.status.value).toBe('asleep');
      restoredArmed.setActive(true);
      expect(restoredArmed.status.value).toBe('active');
      expect(restoredArmed.skinId).toBe('trap_metal');
      expect(restoredArmed.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
      await prefabDisplay(restoredArmed.transform.model)!.artLoaded();
      expect(restoredArmed.sprite.loaded).toBe(true);

      const current = restoredFull.sprite.sprite.value.clip;
      scheduler.advance(TRAP_CONFIG.clipSeconds.trap_loop);
      expect(restoredFull.sg?.stateName).toBe('full');
      expect(restoredFull.sprite.sprite.value.clip).not.toBe(current);
      const check = createBufferedAction('CHECKTRAP', {
        doer: pickupDoer(restored.player, restored.inventory),
        target: restoredFull,
      });
      expect(check.do()).toBe(true);
      scheduler.advance(1 / 30);
      expect(restoredFull.sg?.stateName).toBe('idle');
      expect(restoredFull.components.finiteuses.GetUses()).toBe(7);
      expect(check.do()).toBe(false);
      expect(restored.inventory.getEntity(inventorySlotAddress(1))?.prefab).toBe('rabbit');
    } finally {
      loaded.dispose();
      registry.dispose();
      restored.manager.dispose();
      source.manager.dispose();
      restored.inventory.dispose();
      source.inventory.dispose();
    }
  });

  interface TrapReplay {
    scenario: {
      name: string;
      asleep?: boolean;
      replay?: {
        random: number;
        entities: { id: string; position: [number, number, number]; trappable: boolean; perishTime: number }[];
        steps: (
          | { advance: number }
          | { event: string }
          | { animationDone: 'animover' }
          | { removeTarget: string }
          | { componentCall: ['trap', 'Harvest'] | ['trap', 'OnLoad', TrapSave] | ['finiteuses', 'SetUses', number] }
        )[];
      };
    };
    replay?: {
      secondsPerTick: number;
      operations: { tick: number; kind: string; target: string; name: string; args: unknown[]; returns?: unknown[] }[];
    };
  }

  it.each([
    'awake-catch-and-harvest',
    'awake-safe-disarm',
    'asleep-catch',
    'restore-full-then-empty',
    'target-lost-before-close',
    'last-use-still-delivers-loot',
    'starvation-timer',
  ])('matches the original SGtrap playback and component calls in %s', async name => {
    const snapshot: { recordings: TrapReplay[] } = JSON.parse(
      await readFile(new URL('../../tools/profile/snapshots/trap.json', import.meta.url), 'utf8'),
    );
    const recording = snapshot.recordings.find(entry => entry.scenario.name === name);
    const input = recording?.scenario.replay;
    const replay = recording?.replay;
    if (!input || !replay) {
      throw new Error(`Missing trap replay ${name}`);
    }
    const { manager, inventory } = setup();
    try {
      vi.spyOn(Math, 'random').mockReturnValue(input.random);
      const targets = new Map(
        input.entities.map(target => {
          const at = new THREE.Vector3(...target.position).multiplyScalar(WORLD_SCALE).add(position);
          const entity = itemAt(manager.prefabs.spawn('rabbit', at).transform.model);
          entity.addTag('canbetrapped');
          removeComponent(entity, 'lootdropper');
          entity.components.inventoryitem.trappable = target.trappable;
          entity.components.perishable!.OnLoad({ time: target.perishTime, paused: true });
          return [target.id, entity];
        }),
      );
      const trap = manager.prefabs.spawnAs(TrapItem, 'trap', position);
      const graph = trap.sg!;
      const component = trap.components.trap;
      const {} = manager;
      trap.setActive(!recording.scenario.asleep);
      expect(trap.IsAsleep()).toBe(recording.scenario.asleep === true);
      const states = [{ name: graph.stateName, tick: 0 }];
      const calls: [string, unknown[], unknown[]][] = [
        ['transition', [graph.stateName], []],
        ['PlayAnimation', [trap.sprite.sprite.value.clip.name, false], []],
      ];
      const goToState = graph.goToState.bind(graph);
      vi.spyOn(graph, 'goToState').mockImplementation((state, ...args) => {
        calls.push(['transition', [state], []]);
        goToState(state, ...args);
      });
      graph.onNewState(({ name }) => states.push({ name, tick: scheduler.now / replay.secondsPerTick }));
      const plays = [['PlayAnimation', trap.sprite.sprite.value.clip.name, false]];
      const play = trap.AnimState.PlayAnimation.bind(trap.AnimState);
      vi.spyOn(trap.AnimState, 'PlayAnimation').mockImplementation((clip, loop = false) => {
        plays.push(['PlayAnimation', clip, loop]);
        calls.push(['PlayAnimation', [clip, loop], []]);
        play(clip, loop);
      });
      const push = vi.spyOn(trap.AnimState, 'PushAnimation');
      const pushEvent = trap.PushEvent.bind(trap);
      // The snapshot supplies the engine's animover signal explicitly. Preserve the real playback but mirror that input.
      vi.spyOn(trap, 'PushEvent').mockImplementation((event, ...data) => {
        if (event !== 'animover' && event !== 'animqueueover') {
          pushEvent(event, ...data);
        }
      });
      vi.spyOn(trap.SoundEmitter!, 'PlaySound').mockImplementation(() => undefined);

      function trace<Args extends unknown[], Result>(name: string, run: (...args: Args) => Result) {
        return (...args: Args): Result => {
          const entry: [string, unknown[], unknown[]] = [name, args, []];
          calls.push(entry);
          const result = run(...args);
          entry[2] = result === undefined ? [] : [result];
          return result;
        };
      }
      const spring = trace('DoSpring', component.DoSpring.bind(component));
      vi.spyOn(component, 'DoSpring').mockImplementation(spring);
      const startTimer = trap.components.timer.StartTimer.bind(trap.components.timer);
      vi.spyOn(trap.components.timer, 'StartTimer').mockImplementation((timer, duration, ...args) => {
        calls.push(['StartTimer', [timer, duration], []]);
        const started = startTimer(timer, duration, ...args);
        expect(started).toBe(true);
        return started;
      });
      const use = trap.components.finiteuses.use.bind(trap.components.finiteuses);
      vi.spyOn(trap.components.finiteuses, 'use').mockImplementation(amount => {
        calls.push(['Use', [amount], []]);
        return use(amount);
      });
      const remove = trap.remove.bind(trap);
      vi.spyOn(trap, 'remove').mockImplementation(() => {
        calls.push(['Remove', [], []]);
        return remove();
      });
      trap.ListenForEvent('harvesttrap', () => calls.push(['harvesttrap', [], []]));
      const spawn = manager.prefabs.spawn.bind(manager.prefabs);
      vi.spyOn(manager.prefabs, 'spawn').mockImplementation((id, point, ...args) => {
        const loot = spawn(id, point, ...args);
        calls.push(['SpawnPrefab', [id], [{ entity: loot.prefab }]]);
        expect(loot.position.toArray()).toEqual(position.toArray());
        return loot;
      });

      let tick = 0;
      for (const step of input.steps) {
        if ('advance' in step) {
          tick += step.advance;
          scheduler.advanceTo(tick * replay.secondsPerTick);
        } else if ('event' in step) {
          trap.PushEvent(step.event);
        } else if ('animationDone' in step) {
          const clip = trap.sprite.sprite.value.clip.name;
          expect(clip).toBe(
            graph.stateName === 'sprung' ? TRAP_CONFIG.clips.trap_pre.name : TRAP_CONFIG.clips.trap_loop.name,
          );
          pushEvent(step.animationDone);
        } else if ('removeTarget' in step) {
          targets.get(step.removeTarget)!.remove();
        } else if (step.componentCall[1] === 'OnLoad') {
          component.OnLoad(step.componentCall[2]);
        } else if (step.componentCall[1] === 'SetUses') {
          trap.components.finiteuses.setUses(step.componentCall[2]);
        } else {
          component.Harvest();
        }
      }
      const expected = replay.operations.filter(
        operation => operation.kind === 'transition' && operation.name !== 'init',
      );
      expect(states.map(state => state.name)).toEqual(expected.map(state => state.name));
      states.forEach((state, index) => expect(Math.abs(state.tick - expected[index].tick)).toBeLessThanOrEqual(1.0001));
      expect(plays).toEqual(
        replay.operations
          .filter(op => op.target === 'AnimState' && op.name === 'PlayAnimation')
          .map(op => [op.name, op.args[0], op.args[1] === true]),
      );
      expect(push).not.toHaveBeenCalled();
      const expectedCalls = replay.operations.flatMap(({ kind, target, name, args, returns }) => {
        if (kind === 'transition' && name !== 'init') {
          return [['transition', [name], []]];
        }
        if (target === 'AnimState' && name === 'PlayAnimation') {
          return [[name, [args[0], args[1] === true], []]];
        }
        if (kind === 'functionCall' && name === 'DoSpring') {
          return [[name, args.slice(1), returns]];
        }
        if (kind === 'functionCall' && (name === 'StartTimer' || name === 'Use')) {
          return [[name, args.slice(1, name === 'Use' ? 2 : 3), returns]];
        }
        if (
          (target === 'inst' && name === 'Remove') ||
          (target === 'inst' && kind === 'event' && name === 'harvesttrap')
        ) {
          return [[name, args, []]];
        }
        if (target === 'global' && name === 'SpawnPrefab') {
          expect(returns).toEqual([args[1]]);
          return [[name, [args[0]], [{ entity: args[0] }]]];
        }
        return [];
      });
      expect([...calls]).toEqual(expectedCalls);
      expect(trap.isRemoved).toBe(name === 'last-use-still-delivers-loot');
    } finally {
      manager.dispose();
      inventory.dispose();
    }
  });
});
