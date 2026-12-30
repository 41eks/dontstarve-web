import { SpawnPrefab } from '../src/SpawnPrefab';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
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
import { WalkablePlatformManager } from '../../componets/src/walkableplatform';
import { BoatInstance, boatPrefabs, BOAT_ID as ID, BOAT_ITEM_ID, WalkingPlankInstance } from '../src/boat';
import { createDeployMap } from '../src/deployMap';
import { TurfMap, WORLD_TILES, type TurfTileSave } from '../src/turfMap';
import { inventorySlotAddress } from '../../inventory/src';
import { INVENTORY_ITEM_SPECS } from '../../../src/inventoryItems';
import { BOAT_CONFIG as CONFIG } from '../src/generated/boat.schema';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { WORLD_SCALE } from '../src/tile';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { TheWorld } from '../src/TheWorld';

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
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: key => createMemo(() => key.get() === tile && awake.get()),
  });
  const walkableplatformmanager = TheWorld.AddComponent('walkableplatformmanager', new WalkablePlatformManager());
  worldMap({ IsVisualGroundAtPoint: x => x < 0 });
  const definitions = boatPrefabs({ spawnGroundItem: () => undefined });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.boats);
  const requested = (archive: string) =>
    fetch.mock.calls.some(([url]) => String(url).endsWith(`/dst/data/anim/${archive}`));
  return {
    awake,
    scene,
    definitions,
    walkableplatformmanager,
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
  // SetEntitiesOnPlatform breaks a boat over land, so none of the imported ones may be.
  const map = new TurfMap(raw.world.map.generator.options.size, raw.world.map.tiles);
  expect(
    boats.filter(
      ({
        transform: {
          position: [x, , z],
        },
      }) => map.IsVisualGroundAtPoint(x, 0, z),
    ),
  ).toEqual([]);
  expect(Object.keys(record.components).sort()).toEqual(['boatphysics', 'boatring', 'health', 'walkableplatform']);
  const context = setup(new Vector3(...record.transform.position));
  try {
    await context.registry.restoreAll({ [ID]: [record] });
    const boat = context.boat();
    expect(boat.status.value).toBe('active');
    // create_common_pre's tags, then walkableplatform's, health's replica tag, repairable's and, as the hull is
    // damaged, health's.
    expect(boat.listTags()).toEqual([
      ...CONFIG.tags,
      'walkableplatform',
      '_health',
      'repairable_wood',
      'healthrepairable',
    ]);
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

it('deploys a c_give boat kit on open water into a placed boat, and refuses land and another boat', async () => {
  const position = new Vector3(66, 0, 6);
  const context = setup(position),
    inventory = createPickupInventory();
  // Land for cols -10..-1, ocean for cols 0..9: IsSurroundedByWater needs ocean 5.2 DST units around the point.
  const tiles: TurfTileSave[] = Array.from({ length: 200 }, (_, i) => ({
    col: Math.floor(i / 20),
    row: (i % 20) - 10,
    tileId: WORLD_TILES.OCEAN_COASTAL,
  }));
  const map = createDeployMap({
    turf: new TurfMap(240, tiles),
    ents: context.prefabs,
  });
  const deployer = { position: new Vector3(54, 0, 6), PushEvent: vi.fn() };
  try {
    // boat.lua item_fn: not stackable.
    expect(INVENTORY_ITEM_SPECS[BOAT_ITEM_ID]).toMatchObject({ maxStack: 1, icon: 'boat_item.tex' });
    expect((await executeDebugCommand(`c_give("${BOAT_ITEM_ID}")`, inventory)).ok).toBe(true);
    const kit = inventory.getEntity(inventorySlotAddress(0))!;
    const deployable = kit.components.deployable!;
    expect(kit.listTags()).toEqual(
      expect.arrayContaining(['boatbuilder', 'deploykititem', 'usedeployspacingasoffset']),
    );
    expect(deployable).toMatchObject({
      mode: 'CUSTOM',
      usegridplacer: false,
      spacing: 4 * WORLD_SCALE,
      placer: {
        bank: 'boat_01',
        build: 'boat_test',
        animation: CONFIG.clips.idle_full.name,
        ground: { depthOffset: true },
      },
    });
    expect(kit.components.fuel).toMatchObject({ fuelvalue: 180, fueltype: 'BURNABLE' });
    // The shore: the boat would overhang land.
    expect(deployable.CanDeploy(new Vector3(6, 0, 6), map)).toBe(false);
    expect(deployable.CanDeploy(position, map)).toBe(true);

    // A boat already in the water loads the boat art, so the placed boat draws its transitions rather than settling them.
    expect(SpawnPrefab(ID, new Vector3(66, 0, -24))).toBeInstanceOf(BoatInstance);
    const [loadedBoat] = context.prefabs.instances(ID);
    await prefabDisplay(loadedBoat!.transform.model)!.artLoaded();
    expect(deployable.Deploy(position, deployer, map)).toBe(true);
    expect(kit.isRemoved).toBe(true);
    expect(deployer.PushEvent).toHaveBeenCalledWith('deployitem', { prefab: BOAT_ITEM_ID });
    const boat = [...context.prefabs.instances(ID)].find(inst => inst !== loadedBoat) as BoatInstance;
    const { lip, plank } = children(boat);
    expect(boat.position.toArray()).toEqual(position.toArray());
    expect(boat.sg.stateName).toBe('place');
    expect(boat.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.place.name, loop: false });
    // hull:OnDeployed: the lip plays place_lip, then loops lip; the plank shows and plays plank_place 1.25 s later.
    expect(lip.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.lip.clips.place_lip.name, loop: false });
    expect(lip.sprite.sprite.value.queue).toEqual([{ name: CONFIG.lip.clips.lip.name, loop: true }]);
    expect(plank.IsVisible()).toBe(false);
    scheduler.advance(1.25);
    expect(plank.IsVisible()).toBe(true);
    expect(plank.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.plank.clips.plank_place.name, loop: false });
    scheduler.advance(CONFIG.clips.place.frames / 30);
    expect(boat.sg.stateName).toBe('idle');
    expect(boat.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_full.name, loop: true });

    // A second kit may not overlap the placed boat's platform, but may go beyond it.
    expect((await executeDebugCommand(`c_give("${BOAT_ITEM_ID}")`, inventory)).ok).toBe(true);
    const secondKit = inventory.getEntity(inventorySlotAddress(0))!;
    const second = secondKit.components.deployable!;
    expect(second.CanDeploy(new Vector3(86, 0, 6), map)).toBe(false);
    expect(second.CanDeploy(new Vector3(66, 0, 36), map)).toBe(true);
    // The placed boat saves as any boat does.
    expect(context.records().filter(record => record.id === boat.entityId)).toEqual([
      expect.objectContaining({
        transform: { position: position.toArray(), rotationY: 0 },
        components: expect.objectContaining({ health: { health: CONFIG.maxHealth, maxhealth: CONFIG.maxHealth } }),
      }),
    ]);

    // A skinned kit deploys its linked boat skin (the kit skin's build) and reskins the plank to match; hull.lua saves
    // the plank skin, which hull:LoadPostPass restores.
    secondKit.skinId = 'boat_nautical_item';
    expect(second.Deploy(new Vector3(66, 0, 36), deployer, map)).toBe(true);
    const skinned = [...context.prefabs.instances(ID)].find(inst => inst.skinId !== undefined) as BoatInstance;
    expect(skinned.skinId).toBe('boat_nautical');
    expect(children(skinned).plank.skinId).toBe('walkingplank_nautical');
    await prefabDisplay(skinned.transform.model)!.artLoaded();
    expect(context.requested(CONFIG.plank.skins.walkingplank_nautical)).toBe(true);
    const before = context.records().filter(record => record.id === skinned.entityId);
    expect(before).toEqual([
      expect.objectContaining({
        skinname: 'boat_nautical',
        components: expect.objectContaining({ hull: { plank_skinname: 'walkingplank_nautical' } }),
      }),
    ]);
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: { [ID]: before },
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [66, 0, 36], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities[ID]!;
    expect(saved).toEqual(before);
    const reloaded = setup(new Vector3(66, 0, 36));
    try {
      await reloaded.registry.restoreAll({ [ID]: saved });
      const restored = reloaded.boat();
      expect(restored.skinId).toBe('boat_nautical');
      expect(children(restored).plank.skinId).toBe('walkingplank_nautical');
      expect(reloaded.records()).toEqual(saved);
    } finally {
      reloaded.dispose();
    }
  } finally {
    context.dispose();
  }
});
