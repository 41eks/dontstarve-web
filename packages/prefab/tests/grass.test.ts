import { prefabDisplays } from '../../../tests/fixtures/prefabManagerFixture';
import { plantManager } from '../../../tests/fixtures/plantManagerFixture';
import { prefabInstance as lookupPrefabInstance } from '../src/prefabInstance';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import type { InventoryStore } from '../../../src/inventory';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { grassPrefabs, GRASS_ID } from '../src/grass';
import { bindTestWorld, tickWorld, drawn, plantInstance } from '../../../tests/fixtures/worldContentFixture';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('spawns grass through the debug command using its source bank and build, then restores it', async () => {
  const archives = new Map<string, Uint8Array>();
  for (const file of ['grass.zip', 'grass1.zip']) {
    archives.set(file, await readFile(new URL(`../../../public/dst/data/anim/${file}`, import.meta.url)));
  }
  const fetchAsset = vi.fn(async (url: string) => new Response(new Uint8Array(archives.get(url.split('/').pop()!)!)));
  vi.stubGlobal('fetch', fetchAsset);
  vi.stubGlobal('window', new EventTarget());

  const scene = new THREE.Scene();
  const { season } = bindTestWorld();
  const grasses = plantManager(grassPrefabs, scene, {
    spawnGroundItem: () => undefined,
  });
  const registry = new EntityRegistry([], undefined, () => new THREE.Vector3(4, 0, -6));
  registry.register(PREFAB_DEFINITIONS.grasses, {
    restore: (_, record) =>
      drawn(
        grasses.spawn('grass', new THREE.Vector3(...record.transform.position), {
          id: record.id,
          components: {},
        }).transform.model,
      ),
    debugSpawn: (_, position) => drawn(grasses.spawn('grass', position).transform.model),
    exportRecords: () => grasses.exportRecords(),
    update: (dt, quaternion) => tickWorld(prefabDisplays(grasses), dt, quaternion),
    renderEntities: () => grasses.renderEntities,
    dispose: () => grasses.dispose(),
  });

  expect(await executeDebugCommand('c_spawn("grass")', {} as InventoryStore, id => registry.spawn(id))).toEqual({
    ok: true,
    message: '已生成 grass',
  });
  // grass.lua ships the bank in grass.zip and the build in grass1.zip.
  expect([...archives.keys()].sort()).toEqual(
    [...fetchAsset.mock.calls.map(call => String(call[0]).split('/').pop()!)].sort(),
  );

  const [model] = scene.children;
  expect(lookupPrefabInstance(model)?.prefab).toBe(GRASS_ID);
  expect(Object.hasOwn(model.userData, 'instance')).toBe(false);
  expect(model.position.toArray()).toEqual([4, 0, -6]);
  expect(plantInstance(model).sprite.sprite.value.billboard).toBe(true);
  const controller = plantInstance(model).sprite as { currentAnimation: string; update: (dt: number) => void };
  expect(controller.currentAnimation).toBe('idle');
  let mesh: THREE.Mesh | undefined;
  model.traverse(object => {
    if (!mesh && object instanceof THREE.Mesh) {
      mesh = object;
    }
  });
  expect(mesh).toBeDefined();
  expect(mesh!.geometry.getAttribute('position').count).toBeGreaterThan(4);

  tickWorld(prefabDisplays(grasses), 1 / 30, new THREE.Quaternion());
  expect(model.quaternion.x).toBe(0);
  expect([...grasses.renderEntities]).toEqual([{ object: model, footPosition: model.position, cameraDepth: 0 }]);

  const [{ prefabId, record }] = grasses.exportRecords();
  expect(prefabId).toBe(GRASS_ID);
  expect(record.transform).toEqual({ position: [4, 0, -6], rotationY: 0 });
  expect(record.components).toEqual({ witherable: { taskSeconds: expect.any(Number) } });

  const pickable = plantInstance(model).components.pickable;
  expect(pickable.Pick({ giveItem: (id: string, count: number) => id === 'cutgrass' && count === 1 })).toBe(true);
  expect(controller.currentAnimation).toBe('picking');
  for (let i = 0; i < 60; i++) {
    tickWorld(prefabDisplays(grasses), 1 / 30, new THREE.Quaternion());
  }
  expect(controller.currentAnimation).toBe('picked');
  const pickedRecord = grasses.exportRecords().map(({ record }) => record)[0];
  expect(pickedRecord.components.pickable?.picked).toBe(true);
  expect(pickedRecord.components.pickable?.regrowSeconds).toBeCloseTo(1438);
  const pickedRestored = await drawn(grasses.restore('grass', pickedRecord).transform.model);
  expect(plantInstance(pickedRestored).sprite.currentAnimation).toBe('picked');
  expect(plantInstance(pickedRestored).components.pickable.canbepicked).toBe(false);
  expect(plantInstance(pickedRestored).components.pickable.task.remainingSeconds).toBeCloseTo(1438);
  tickWorld(prefabDisplays(grasses), pickable.task.remainingSeconds!, new THREE.Quaternion());
  expect(controller.currentAnimation).toBe('grow');
  expect(pickable.canbepicked).toBe(true);
  for (let i = 0; i < 60; i++) {
    tickWorld(prefabDisplays(grasses), 1 / 30, new THREE.Quaternion());
  }
  expect(controller.currentAnimation).toBe('idle');

  const restored = await drawn(
    grasses.spawn('grass', new THREE.Vector3(...record.transform.position), {
      id: record.id,
      components: {},
    }).transform.model,
  );
  expect(restored.position.toArray()).toEqual([4, 0, -6]);
  expect(lookupPrefabInstance(restored)?.entityId).toBe(record.id);

  season.set({ season: 'winter', progress: 0 });
  expect(pickable.Pick({ giveItem: () => true })).toBe(true);
  expect(pickable.OnSave()).toEqual({ picked: true, paused: true });
  expect(pickable.task.snapshot.value).toEqual({ status: 'stopped' });
  tickWorld(prefabDisplays(grasses), 500, new THREE.Quaternion());
  expect(pickable.canbepicked).toBe(false);
  season.set({ season: 'spring', progress: 0 });
  expect(pickable.task.remainingSeconds).toBe(1080);

  plantInstance(model as THREE.Group).remove();
  expect(pickable.canbepicked).toBe(false);
  expect(pickable.task.snapshot.value).toEqual({ status: 'stopped' });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(model.parent).toBeNull();
  season.set({ season: 'winter', progress: 0 });
  tickWorld(prefabDisplays(grasses), 1080, new THREE.Quaternion());
  expect(pickable.canbepicked).toBe(false);
  expect(pickable.task.snapshot.value).toEqual({ status: 'stopped' });

  registry.dispose();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(scene.children).toHaveLength(0);
});
