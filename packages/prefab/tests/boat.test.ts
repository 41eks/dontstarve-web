import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal, GameTimeScheduler } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { BindTileMapSize, TileTracker } from '../../componets/src/tileManager';
import { COLLISION } from '../../componets/src/physicsState';
import { BoatInstance, boatPrefabs, BOAT_ID as ID, WalkingPlankInstance } from '../src/boat';
import { BOAT_CONFIG as CONFIG } from '../src/generated/boat.schema';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { WORLD_SCALE } from '../src/tile';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function setup(position: Vector3) {
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const tile = new TileTracker(() => position).tile.value;
  const awake = createSignal(true);
  const scene = new Scene();
  const displays = new PrefabDisplayGroup(scene);
  const scheduler = new GameTimeScheduler();
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: key => createMemo(() => key.get() === tile && awake.get()),
    scheduler,
  });
  const definitions = boatPrefabs({ scheduler, spawnGroundItem: () => undefined });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.boats);
  const requested = (archive: string) =>
    fetch.mock.calls.some(([url]) => String(url).endsWith(`/dst/data/anim/${archive}`));
  return {
    awake,
    scene,
    scheduler,
    definitions,
    prefabs,
    registry,
    requested,
    records: () => registry.exportRecords()[ID] ?? [],
    boat() {
      const [inst] = prefabs.instances(ID);
      if (!(inst instanceof BoatInstance)) {
        throw new Error('Expected a boat in the shared manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      scheduler.dispose();
    },
  };
}

/** The boat's lip and plank, as hull.lua holds them. */
function children(boat: BoatInstance) {
  const lip = boat.components.hull.boat_lip as PrefabInstance;
  const plank = boat.components.hull.plank;
  if (!(plank instanceof WalkingPlankInstance)) {
    throw new Error('Expected the walkingplank on the hull');
  }
  return { lip, plank };
}

let unbindTiles: () => void;
beforeEach(() => {
  unbindTiles = BindTileMapSize(8192);
  vi.stubGlobal('window', new EventTarget());
});
afterEach(() => {
  unbindTiles();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads an imported boat with its idle clip, tags, layering, lip and plank as boat.lua declares them', async () => {
  const raw = JSON.parse(
    await readFile(new URL('../../../public/saves/Cluster_1/Master.json', import.meta.url), 'utf8'),
  );
  raw.players = { local: { ...initialWorld.players.local, shardId: raw.world.shardId } };
  const boats = deserializeSave(JSON.stringify(raw), SAVE_CATALOG).world.entities[ID] as EntitySaveRecord[];
  expect(boats).toHaveLength(9);
  const record = boats.find(boat => (boat.components.health as { health: number }).health < CONFIG.maxHealth)!;
  expect(Object.keys(record.components).sort()).toEqual(['boatphysics', 'boatring', 'health', 'walkableplatform']);
  const context = setup(new Vector3(...record.transform.position));
  try {
    await context.registry.restoreAll({ [ID]: [record] });
    const boat = context.boat();
    expect(boat.status.value).toBe('active');
    // create_common_pre's tags, then walkableplatform's, repairable's and, as the hull is damaged, health's.
    expect(boat.listTags()).toEqual([...CONFIG.tags, 'walkableplatform', 'repairable_wood', 'healthrepairable']);
    expect(Object.keys(boat.components)).toEqual([
      ...CONFIG.components.filter(name => name !== 'repairable'),
      'repairable',
    ]);
    expect(boat.components.health.currenthealth).toBe((record.components.health as { health: number }).health);
    expect(boat.components.walkableplatform.uid).toBe(record.components.walkableplatform!.uid);
    expect(boat.sg.stateName).toBe('idle');
    expect(boat.sprite.sprite.value).toMatchObject({
      clip: { name: CONFIG.clips.idle_full.name, loop: true },
      ground: { renderOrder: 0, flat: true },
      meshOrder: -0.5 + (CONFIG.sortOrder - 3) * 0.01,
    });
    expect(boat.physics.json.value).toMatchObject({
      capsule: { radius: CONFIG.physics.radius, height: CONFIG.physics.height, cylinder: true },
      group: COLLISION.OBSTACLES,
      mask: COLLISION.WORLD | COLLISION.OBSTACLES,
    });
    expect(context.definitions[ID]).toMatchObject({
      assets: { animationArchive: 'boat_test.zip', bank: 'boat_01', buildArchives: ['boat_test.zip'] },
      minimapIcon: 'boat.png',
      skins: CONFIG.skins,
    });

    const { lip, plank } = children(boat);
    expect(lip.entityParent).toBe(boat);
    expect(lip.position.toArray()).toEqual([0, 0, 0]);
    expect(lip.transform.rotation).toBe(CONFIG.lip.rotation);
    expect(lip.listTags()).toEqual([...CONFIG.lip.tags, 'ignoremouseover']);
    expect(lip.persists).toBe(false);
    expect(lip.sprite.sprite.value).toMatchObject({
      clip: { name: CONFIG.lip.clips.lip.name, loop: true },
      ground: { renderOrder: 0, flat: true },
      meshOrder: -1.753,
    });
    expect(plank.entityParent).toBe(boat);
    expect(plank.position.toArray()).toEqual([0, 0, CONFIG.plank.offset[1] * WORLD_SCALE]);
    expect(plank.sg.stateName).toBe('retracted');
    // SetStateGraph's retracted state tags it before the components (inspectable's tag) are added.
    expect(plank.listTags()).toEqual([...CONFIG.plank.tags, 'interactable', 'inspectable']);
    expect(plank.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.plank.clips.plank_idle.name, loop: false });
    expect(Object.keys(plank.components)).toEqual(['lootdropper', 'inspectable', 'hauntable']);
    expect(lip.status.value).toBe('active');
    expect(plank.status.value).toBe('active');

    await prefabDisplay(boat.transform.model)!.artLoaded();
    expect(context.requested('boat_test.zip')).toBe(true);
    expect(context.requested('boat_plank.zip')).toBe(true);
    expect(context.requested('boat_plank_build.zip')).toBe(true);
    expect(context.records()).toEqual([record]);
  } finally {
    context.dispose();
  }
});

it('puts the lip and plank to sleep with the boat and restores their clips on wake', async () => {
  const position = new Vector3(12, 0, -8);
  const context = setup(position);
  try {
    const saved: EntitySaveRecord = {
      id: 'sleeping-boat',
      // Transform:GetRotation, which savedrotation saves in degrees.
      transform: { position: position.toArray(), rotationY: Math.PI / 4 },
      components: {
        health: { health: 60, maxhealth: CONFIG.maxHealth },
        boatring: { rotationdirection: 0 },
        walkableplatform: { uid: 7 },
        boatphysics: {
          target_rudder_direction_x: 1,
          target_rudder_direction_z: 0,
          boat_rotation_offset: 0,
          velocity_x: 0,
          velocity_z: 0,
        },
        savedrotation: { rotation: 45 },
      },
    };
    await context.registry.restoreAll({ [ID]: [saved] });
    const boat = context.boat();
    const { lip, plank } = children(boat);
    const model = boat.transform.model;
    await prefabDisplay(model)!.artLoaded();
    const before = boat.sprite.sprite.value;
    expect(boat.transform.rotation).toBe(45);

    context.awake.set(false);
    await flush();
    expect([boat.status.value, lip.status.value, plank.status.value]).toEqual(['asleep', 'asleep', 'asleep']);
    expect(model.parent).toBeNull();

    context.awake.set(true);
    await flush();
    await prefabDisplay(model)!.artLoaded();
    expect([boat.status.value, lip.status.value, plank.status.value]).toEqual(['active', 'active', 'active']);
    expect(model.parent).toBe(context.scene);
    expect(boat.sprite.currentAnimation).toBe(CONFIG.clips.idle_full.name);
    expect(boat.sprite.sprite.value.appearance).toEqual(before.appearance);
    expect(lip.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.lip.clips.lip.name, loop: true });
    expect(plank.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.plank.clips.plank_idle.name });
    expect(context.records()).toEqual([saved]);
  } finally {
    context.dispose();
  }
});

it('keeps a c_spawn boat through c_save and a reload, and rejects c_give of the boat', async () => {
  const position = new Vector3(3, 0, -6);
  const first = setup(position),
    second = setup(position),
    inventory = createPickupInventory();
  try {
    expect((await executeDebugCommand('c_spawn("boat")', inventory, prefab => first.registry.spawn(prefab))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand('c_give("boat")', inventory)).ok).toBe(false);
    const spawned = first.boat();
    expect(spawned.sg.stateName).toBe('idle');
    // A new platform takes the manager's next UID; health saves its maximum.
    const before = first.registry.exportRecords();
    expect(before[ID]).toEqual([
      {
        id: spawned.entityId,
        transform: { position: [3, 0, -6], rotationY: 0 },
        components: {
          walkableplatform: { uid: 0 },
          boatring: { rotationdirection: 0 },
          boatphysics: {
            target_rudder_direction_x: 1,
            target_rudder_direction_z: 0,
            boat_rotation_offset: 0,
            velocity_x: 0,
            velocity_z: 0,
          },
          health: { health: CONFIG.maxHealth, maxhealth: CONFIG.maxHealth },
        },
      },
    ]);
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities[ID]!;
    expect(saved).toEqual(before[ID]);
    await second.registry.restoreAll({ [ID]: saved });
    const reloaded = second.boat();
    expect(reloaded.position.toArray()).toEqual([3, 0, -6]);
    expect(reloaded.sg.stateName).toBe('idle');
    expect(reloaded.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_full.name, loop: true });
    expect(reloaded.listTags()).toEqual(spawned.listTags());
    expect(children(reloaded).plank.sg.stateName).toBe('retracted');
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
  }
});
