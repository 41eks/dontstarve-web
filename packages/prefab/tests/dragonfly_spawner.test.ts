import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { createMemo, createSignal, getWatchWorldContent, scheduler } from '@dontstarve-web/signals';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { dragonflyPrefabs, DRAGONFLY_ID, type DragonflyInstance } from '../src/dragonfly';
import { dragonflySpawnerPrefabs, DRAGONFLY_SPAWNER_ID, DragonflySpawnerInstance } from '../src/dragonfly_spawner';
import { createEmptyEntity, PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { GROUND_COLLISION_GROUP } from '../src/standardcomponents';
import type { EntitySaveRecord } from '../src/saveRecord';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { WORLD_SCALE } from '../src/tile';
import { Update } from '../src/update';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const saved: EntitySaveRecord = {
  id: 'spawner-1',
  transform: { position: [0, 0, 0], rotationY: 0 },
  components: {
    dragonflySpawner: {
      childspawner: {
        childreninside: 1,
        childrenoutside: [],
        spawning: true,
        regening: false,
        queued_spawn: true,
        timetonextspawn: 1,
        timetonextregen: 0,
        emergencychildreninside: 0,
      },
    },
  },
};

function setup(initialAwake: boolean) {
  const scene = new THREE.Scene(),
    awake = createSignal(initialAwake);
  const tickingarea = () => createMemo(() => awake.get());
  const sources = createTestWorldSources();
  const displays = new PrefabDisplayGroup(scene);
  // The game's gravity and ground, src/physics.ts.
  const physics = new PhysicsWorld({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.collisionFilterGroup = GROUND_COLLISION_GROUP;
  physics.addBody(ground);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', { tickingarea, physics });
  const { instance: player, display: playerDisplay } = createEmptyEntity('wilson');
  player.addTag('player');
  player.setPosition(900, 0, 900);
  const registry = new EntityRegistry([], prefabs, () => new THREE.Vector3(12, 0, -6)),
    inventory = createInventoryStore([]);
  prefabs.register(
    dragonflyPrefabs({
      getWatchWorldContent: (key, register) => getWatchWorldContent(key, register, sources),
      fx: { spawn: vi.fn(), shatter: vi.fn(), collapse: vi.fn() } as never,
      player: playerDisplay.model,
      worldEvents: { on: () => () => {} } as never,
      isWalkable: () => true,
      isSurroundedByWater: () => false,
      spawnLoot: () => undefined,
      spawnPrefab: (prefab, at) => prefabs.spawn(prefab, at as THREE.Vector3),
      dropItem: vi.fn(),
      spawnItem: vi.fn(),
    }),
  );
  prefabs.register(
    dragonflySpawnerPrefabs({
      spawnDragonfly: point => prefabs.spawn(DRAGONFLY_ID, point) as DragonflyInstance,
      isPassable: () => true,
    }),
  );
  registry.registerPrefabs(PREFAB_DEFINITIONS.dragonflies);
  registry.registerPrefabs(PREFAB_DEFINITIONS.dragonflySpawners);
  /** The dragonflies' save records, as the save loop exports them. */
  const dragonflies = {
    exportRecords: () => prefabs.exportRecords().filter(({ prefabId }) => prefabId === DRAGONFLY_ID),
    getById: (id: string) => prefabs.get(id),
  };
  const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
  return {
    scheduler,
    physics,
    awake,
    dragonflies,
    prefabs,
    registry,
    inventory,
    /** Saved entities, through the load's restore and post pass; the spawner restored from `record`. */
    async spawner(record: EntitySaveRecord, children: readonly EntitySaveRecord[] = []) {
      await registry.restoreAll({ [DRAGONFLY_ID]: children, [DRAGONFLY_SPAWNER_ID]: [record] });
      const spawner = prefabs.get(record.id);
      if (!(spawner instanceof DragonflySpawnerInstance)) {
        throw new Error('No restored dragonfly_spawner');
      }
      return spawner;
    },
    spawnerRecord: () => prefabs.exportRecords().find(({ prefabId }) => prefabId === DRAGONFLY_SPAWNER_ID)!.record,
    save: () =>
      serializeSave(
        template,
        {
          entities: registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      ),
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      inventory.dispose();
      player.remove();
    },
  };
}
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

it('keeps the saved child queued while asleep and spawns it when the spawner wakes', async () => {
  const s = setup(false);
  try {
    const spawner = await s.spawner(saved);
    await settle();
    expect(spawner.hasTag('CLASSIFIED')).toBe(true);
    expect(
      PREFAB_DEFINITIONS.dragonflySpawners.parseComponents(saved.components, 'dragonfly_spawner', {
        grounded: true,
      } as never),
    ).toEqual(saved.components);
    s.scheduler.advance(10);
    expect(s.dragonflies.exportRecords()).toHaveLength(0);
    s.awake.set(true);
    await settle();
    s.scheduler.advance(0);
    await settle();
    const [child] = s.dragonflies.exportRecords();
    expect(child).toBeDefined();
    expect(child.record.components.knownlocations?.locations.map(location => location.name).sort()).toEqual([
      'home',
      'spawnpoint',
    ]);
    expect(s.spawnerRecord().components.dragonflySpawner?.childspawner).toMatchObject({
      childreninside: 0,
      childrenoutside: [child.record.id],
      queued_spawn: false,
    });
  } finally {
    s.dispose();
  }
});

it('relinks an outside dragonfly after load and regenerates one child after its removal', async () => {
  const first = setup(true);
  let child: EntitySaveRecord;
  let spawner: EntitySaveRecord;
  try {
    await first.spawner(saved);
    await settle();
    first.scheduler.advance(0);
    await settle();
    child = first.dragonflies.exportRecords()[0].record;
    spawner = first.spawnerRecord();
  } finally {
    first.dispose();
  }
  const restored = setup(true);
  try {
    await restored.spawner(spawner, [child]);
    await settle();
    restored.scheduler.advance(10);
    expect(restored.dragonflies.exportRecords()).toHaveLength(1);
    restored.dragonflies.getById(child.id)!.remove();
    expect(
      restored.spawnerRecord().components.dragonflySpawner?.worldsettingstimer?.timers.regen_dragonfly,
    ).toMatchObject({ timeleft: 9600 });
    restored.scheduler.advance(9600 + 10);
    await settle();
    expect(restored.dragonflies.exportRecords()).toHaveLength(1);
    expect(restored.dragonflies.exportRecords()[0].record.id).not.toBe(child.id);
  } finally {
    restored.dispose();
  }
});

it('c_spawn releases the queued child, and c_save and reload keep their linkage; c_give is refused', async () => {
  const first = setup(true);
  let json = '',
    childId = '';
  try {
    expect(
      (await executeDebugCommand(`c_spawn("${DRAGONFLY_SPAWNER_ID}")`, first.inventory, id => first.registry.spawn(id)))
        .ok,
    ).toBe(true);
    expect((await executeDebugCommand(`c_give("${DRAGONFLY_SPAWNER_ID}")`, first.inventory)).ok).toBe(false);
    // fn's StartSpawning: the first spawn tick releases the one child inside.
    first.scheduler.advance(10);
    await settle();
    [
      {
        record: { id: childId },
      },
    ] = first.dragonflies.exportRecords();
    expect(
      (
        await executeDebugCommand('c_save()', first.inventory, undefined, () => {
          json = first.save();
        })
      ).ok,
    ).toBe(true);
  } finally {
    first.dispose();
  }
  const { entities } = deserializeSave(json, SAVE_CATALOG).world;
  expect(entities.dragonfly.map(({ id }) => id)).toEqual([childId]);
  expect(entities.dragonfly_spawner[0]).toMatchObject({
    transform: { position: [12, 0, -6] },
    components: { dragonflySpawner: { childspawner: { childreninside: 0, childrenoutside: [childId] } } },
  });

  const second = setup(true);
  try {
    await second.registry.restoreAll(entities);
    await settle();
    second.scheduler.advance(10);
    // The restored spawner owns the restored child instead of releasing another.
    expect(second.dragonflies.exportRecords().map(({ record }) => record.id)).toEqual([childId]);
    expect(second.registry.exportRecords().dragonfly_spawner).toEqual(entities.dragonfly_spawner);
  } finally {
    second.dispose();
  }
});

it('lands from the sky, and flies home to be released again', async () => {
  const s = setup(true);
  try {
    const spawner = await s.spawner(saved);
    await settle();
    s.scheduler.advance(0);
    await settle();
    const dragonfly = () => s.prefabs.instances(DRAGONFLY_ID).next().value as DragonflyInstance;
    const first = dragonfly();
    expect(first.position.y).toBe(20 * WORLD_SCALE);
    expect(first.sg.stateName).toBe('land');
    expect(first.components.homeseeker?.home).toBe(spawner);
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * 30; i++) {
        s.scheduler.advance(1 / 30);
        Update(1 / 30);
        s.physics.step(1 / 30);
      }
    };
    // 18 units at 15 a second.
    run(0.9);
    expect(first.position.y).toBeGreaterThan(2 * WORLD_SCALE);
    run(0.6);
    expect(first.position.y).toBe(0);
    expect(first.sg.stateName).not.toBe('land');

    // The fight is over: it rises for 6 seconds and is inside again, and the spawner lets it out anew.
    first.Reset(first);
    run(5);
    expect(first.sg.stateName).toBe('flyaway');
    expect(first.position.y).toBeGreaterThan(10 * WORLD_SCALE);
    run(2);
    expect(first.isRemoved).toBe(true);
    run(2);
    await settle();
    expect(dragonfly()).not.toBe(first);
    expect(s.spawnerRecord().components.dragonflySpawner?.worldsettingstimer).toBeUndefined();
  } finally {
    s.dispose();
  }
});
