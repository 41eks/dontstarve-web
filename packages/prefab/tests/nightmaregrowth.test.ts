import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import {
  nightmareGrowthPrefabs,
  NightmareGrowthCrackInstance,
  type NightmareGrowthInstance,
} from '../src/nightmaregrowth';
import { PrefabEntityManager, prefabInstance, type PrefabInstance } from '../src/prefabInstance';
import { addComponent } from '../src/components';
import { createEmptyEntity } from '../src/prefabInstance';
import { WORLD_SCALE } from '../src/standardcomponents';
import { Workable } from '../../componets/src/workable';
import { createMemo, createSignal, type TileStateQuery } from '../../signals/src';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(random = () => 0.25, tickingarea?: TileStateQuery) {
  const scene = new THREE.Scene(),
    scheduler = new GameTimeScheduler(),
    physics = new CANNON.World(),
    inventory = createInventoryStore([]);
  const collapses: unknown[] = [];
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', { physics, tickingarea });
  prefabs.register(
    nightmareGrowthPrefabs({
      scheduler,
      random,
      fx: { collapse: (size, position) => void collapses.push([size, position.x, position.z]) },
      spawnPrefab: (prefab, position) => prefabs.spawnAs(NightmareGrowthCrackInstance, prefab, position),
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => new THREE.Vector3(9, 0, -6));
  registry.registerPrefabs(PREFAB_DEFINITIONS.nightmareGrowths);
  const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
  const save = async () => {
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            template,
            {
              entities: registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: { position: [0, 0, 0], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    return deserializeSave(json, SAVE_CATALOG).world.entities;
  };
  // inst._crack: a separate, unsaved entity rather than a parented child.
  const crackOf = (growth: NightmareGrowthInstance) => growth._crack;
  return {
    scene,
    scheduler,
    inventory,
    prefabs,
    registry,
    save,
    crackOf,
    collapses,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      inventory.dispose();
      scheduler.dispose();
    },
  };
}

it('c_spawn draws the growth and spawns its nonpersistent ground crack next frame; c_save reloads the crack rotation', async () => {
  const s = setup();
  let entities;
  try {
    expect((await executeDebugCommand('c_spawn("nightmaregrowth")', s.inventory, id => s.registry.spawn(id))).ok).toBe(
      true,
    );
    const [
      {
        record: { id },
      },
    ] = s.prefabs.exportRecords();
    const growth = s.prefabs.get(id) as NightmareGrowthInstance;
    expect(growth.listTags()).toEqual(['ancient_text', 'blocker', 'sanityaura', 'inspectable']);
    expect(growth.components.sanityaura.aura).toBeCloseTo(-100 / 7.5);
    expect((await executeDebugCommand('c_give("nightmaregrowth")', s.inventory)).ok).toBe(false);
    expect(growth.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
    // SpawnCrack destroys what can be worked nearby.
    const boulder = createEmptyEntity('boulder').instance;
    s.prefabs.track(boulder);
    boulder.addTag('boulder');
    boulder.setPosition(9 + 3 * WORLD_SCALE, 0, -6);
    const workable = addComponent(boulder, 'workable', Workable);
    workable.SetWorkAction('MINE');
    workable.SetWorkLeft(5);
    expect(growth.minimap.icon).toBe('nightmaregrowth.png');
    expect(growth.physicsBody).toBeDefined();
    // DoTaskInTime(0, SpawnCrack).
    expect(s.crackOf(growth)).toBeUndefined();
    s.scheduler.advance(0);
    expect([workable.GetWorkLeft(), s.collapses]).toEqual([0, [['small', 9 + 3 * WORLD_SCALE, -6]]]);
    const crack = s.crackOf(growth)!;
    expect(crack.prefab).toBe('nightmaregrowth_crack');
    expect(crack.entityParent).toBeUndefined();
    expect(s.scene.children.map(model => prefabInstance(model))).toContain(crack);
    expect(crack.persists).toBe(false);
    expect(crack.listTags()).toEqual(expect.arrayContaining(['FX', 'NOCLICK', 'DECOR']));
    expect(crack.sprite.sprite.value).toMatchObject({ ground: { flat: true }, meshOrder: -0.5 });
    expect(crack.GetRotation()).toBe(90);
    await prefabDisplay(crack.transform.model)!.artLoaded();
    expect(crack.sprite.currentAnimation).toBe('crack_idle');
    // Only a viewer wearing an ancient_reader reads a line, which is then saved.
    const reader = { components: { inventory: { EquipHasTag: () => true } } };
    const { inspectable } = growth.components;
    expect(inspectable.descriptionfn!({ components: {} } as never)).toBeUndefined();
    expect(growth.storyprogress).toBeUndefined();
    expect(inspectable.descriptionfn!(reader as never)).toBeTruthy();
    entities = await s.save();
    expect(entities.nightmaregrowth).toEqual([
      expect.objectContaining({
        id,
        transform: { position: [9, 0, -6], rotationY: 0 },
        components: { nightmareGrowth: { crackRotation: 90, storyprogress: 1 } },
      }),
    ]);
    expect(entities.nightmaregrowth_crack).toBeUndefined();
    growth.remove();
    expect(crack.isRemoved).toBe(true);
  } finally {
    s.dispose();
  }

  const restored = setup(() => 0.75);
  try {
    await restored.registry.restoreAll({ nightmaregrowth: entities.nightmaregrowth });
    const growth = restored.prefabs.get(entities.nightmaregrowth[0].id) as NightmareGrowthInstance;
    // A save taken before the pending SpawnCrack keeps the loaded rotation.
    expect(restored.prefabs.exportRecords()[0].record.components.nightmareGrowth).toEqual({
      crackRotation: 90,
      storyprogress: 1,
    });
    restored.scheduler.advance(0);
    expect(restored.crackOf(growth)!.GetRotation()).toBe(90);
    expect(restored.prefabs.exportRecords()).toHaveLength(1);
  } finally {
    restored.dispose();
  }
});

it('loads without a rotation, and tile sleep keeps the clips, the crack and the saved fields', async () => {
  const awake = createSignal(true);
  const s = setup(
    () => 0.5,
    () => createMemo(() => awake.get()),
  );
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    const record = {
      id: 'growth',
      transform: { position: [0, 0, 0] as [number, number, number], rotationY: 0 },
      components: { nightmareGrowth: { storyprogress: 4 } },
    };
    await s.registry.restoreAll({ nightmaregrowth: [record] });
    const growth = s.prefabs.get('growth') as NightmareGrowthInstance;
    expect(growth.sprite.sprite.value).toMatchObject({ clip: { name: 'idle', loop: false }, billboard: true });
    s.scheduler.advance(0);
    const crack = s.crackOf(growth)!;
    expect(crack.GetRotation()).toBe(180);
    awake.set(false);
    await settle();
    expect([growth.status.value, crack.status.value]).toEqual(['asleep', 'asleep']);
    expect(s.prefabs.exportRecords()[0].record.components).toEqual({
      nightmareGrowth: { crackRotation: 180, storyprogress: 4 },
    });
    awake.set(true);
    await settle();
    await prefabDisplay(crack.transform.model)!.artLoaded();
    expect([growth.status.value, crack.status.value]).toEqual(['active', 'active']);
    expect([growth.sprite.currentAnimation, crack.sprite.currentAnimation]).toEqual(['idle', 'crack_idle']);
    expect(crack.sprite.sprite.value).toMatchObject({ ground: { flat: true }, meshOrder: -0.5 });
  } finally {
    s.dispose();
  }
});
