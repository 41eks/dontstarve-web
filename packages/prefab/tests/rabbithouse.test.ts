import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { BindTileMapSize, TileTracker } from '../../componets/src/tileManager';
import { fixedCamera } from '../src/followcamera';
import { RABBITHOUSE_CONFIG } from '../src/generated/rabbithouse.schema';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { RabbitHouseGlowFxInstance, RabbitHouseInstance } from '../src/rabbithouse';
import type { EntitySaveRecord } from '../src/saveRecord';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

const ID = 'rabbithouse';
const CONFIG = RABBITHOUSE_CONFIG;
const YULE = 'rabbithouse_yule';
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** The first imported Caves rabbit house, read by the strict save parser. */
async function importedRecord(): Promise<EntitySaveRecord> {
  const read = async (path: string) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const caves = await read('../../../public/saves/Cluster_1/Caves.json');
  // The cave world with only its rabbit houses, and the template's player (the cluster keeps players in their own files).
  const { world: _world, ...player } = await read('../../../public/saves/initial-world.json');
  const save = {
    ...caves,
    ...player,
    players: { local: { ...player.players.local, shardId: caves.world.shardId } },
    world: { ...caves.world, entities: { [ID]: caves.world.entities[ID] } },
  };
  const records = deserializeSave(JSON.stringify(save), SAVE_CATALOG).world.entities[ID]!;
  expect(records).toHaveLength(52);
  return records[0];
}

/**
 * The scene's buildings registration: the shared manager, PlaceableBuildingPlacement and the building definitions. With
 * `originAsleep`, the tile at the world origin is asleep, so an entity active there would only be by its own tile.
 */
function setup(playerPosition = new THREE.Vector3(), { originAsleep = false } = {}) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene),
    awake = createSignal(true),
    inventory = createInventoryStore();
  const world = {
    scene,
    player: new THREE.Object3D(),
    ground: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    TheCamera: fixedCamera(45),
    renderer: { domElement: new EventTarget() },
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
  } as unknown as WorldContext;
  // Tile keys need the world's map size; without it every position shares one key. Bound before any tracker exists.
  const unbindGrid = originAsleep ? BindTileMapSize(2 ** 13) : undefined;
  const originTile = new TileTracker(() => new THREE.Vector3()).tile.value;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: tile => createMemo(() => awake.get() && !(originAsleep && tile.get() === originTile)),
  });
  const placement = new PlaceableBuildingPlacement(world, () => true, undefined, prefabs);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.register(PREFAB_DEFINITIONS.buildings, {
    restore: (id, record) => placement.spawnFromSave(id, record),
    debugSpawn: (id, position) => placement.spawn(id, position),
    exportRecords: () => placement.exportRecords(),
    dispose: () => placement.dispose(),
  });
  const houses = () => {
    const insts = [...prefabs.instances(ID)];
    for (const inst of insts) {
      expect(inst).toBeInstanceOf(RabbitHouseInstance);
    }
    return insts as RabbitHouseInstance[];
  };
  return {
    scene,
    awake,
    inventory,
    prefabs,
    registry,
    houses,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      inventory.dispose();
      unbindGrid?.();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported house with its Lua clip, tags, components and art, and a yule one with its glow child', async () => {
  const record = await importedRecord();
  // spawner.lua's bunnyman is not ported: the house imports with its building record only.
  expect(record.components).toEqual({ building: {} });
  const { registry, prefabs, dispose } = setup(undefined, { originAsleep: true });
  try {
    const yule: EntitySaveRecord = { ...record, id: 'yule_house', skinname: YULE };
    await registry.restoreAll({ [ID]: [record, yule] });
    const inst = prefabs.get(record.id) as RabbitHouseInstance;
    const json = inst.sprite.sprite.value;
    // fn: PlayAnimation("idle", true) and MakeSnowCoveredPristine's snow override and hidden layer.
    expect(json.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(json.queue).toEqual([]);
    expect(json.appearance.get('layer:snow')).toEqual({ kind: 'layer', layer: 'snow', hidden: true });
    expect(json.skinId).toBeUndefined();
    // Constructor tags in Lua order (MakeObstaclePhysics's blocker first), then the components': inspectable,
    // the burnable's canlight and HAMMER_workable.
    expect([...inst.listTags()].sort()).toEqual([...CONFIG.tags, 'inspectable', 'canlight', 'HAMMER_workable'].sort());
    expect(Object.keys(inst.components).sort()).toEqual([...CONFIG.components].sort());
    expect(inst.components.workable.workleft.value).toBe(CONFIG.workable.workLeft);
    expect(inst.components.spawner.childname).toBe('bunnyman');
    // Configure then CancelSpawning: no spawn is pending, and Light:Enable(false) leaves no light.
    expect(inst.components.spawner.IsSpawnPending()).toBe(false);
    expect(inst.light.json.value).toBeUndefined();
    expect(inst.minimap.icon).toBe(CONFIG.minimapIcon);
    expect(inst.glow_fx).toBeUndefined();
    expect(inst.components.inspectable.GetStatus?.(undefined)).not.toBe('BURNT');

    // oninit on the first tick finds no child to spawn (bunnyman is not ported), and SpawnCheckCaveDay at
    // math.random() clears inittask. The draw is the largest: up to a second and the tick it is rounded up to.
    const started = inst.inittask;
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.999);
    scheduler.advance(1 / 30);
    random.mockRestore();
    expect(inst.inittask).toBeDefined();
    expect(inst.inittask).not.toBe(started);
    scheduler.advance(1);
    expect(inst.inittask).toBeUndefined();
    expect(inst.components.spawner.child).toBeUndefined();

    // SetBank("rabbithouse") / SetBuild("rabbit_house") from anim/rabbit_house.zip, with snow.zip's snow symbol.
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/rabbit_house.zip'));
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/snow.zip'));
    expect(inst.sprite.currentAnimation).toBe('idle');

    // rabbithouse_init_fn of the yule skin: the glow fx child, parented to the house and taking only its glow symbol
    // from the skin build. It stands under the house's transform: the house is away from the asleep origin tile and
    // the glow is active because the house is.
    const skinned = prefabs.get('yule_house') as RabbitHouseInstance;
    expect(skinned.skinId).toBe(YULE);
    const glow = skinned.glow_fx!;
    expect(glow).toBeInstanceOf(RabbitHouseGlowFxInstance);
    expect(glow.prefab).toBe(CONFIG.glow.prefab);
    expect(glow.entityParent).toBe(skinned);
    expect(glow.persists).toBe(false);
    expect([...glow.listTags()]).toEqual([...CONFIG.glow.tags]);
    expect(glow.skinId).toBe(YULE);
    expect(glow.transform.model.parent).toBe(skinned.transform.model);
    expect(skinned.status.value).toBe('active');
    expect(glow.status.value).toBe('active');
    const glowJson = glow.sprite.sprite.value;
    expect(glowJson.clip).toMatchObject({ name: CONFIG.glow.clips.idle.name, loop: true });
    expect(glowJson.lightOverride).toBe(CONFIG.glow.lightOverride);
    expect(skinned.sprite.fx.value.get(CONFIG.glow.prefab)).toMatchObject({ sortLayer: 2 });
    // The glow bank is in the yule skin's archive; its build is the base rabbit_house.
    await prefabDisplay(glow.transform.model)!.artLoaded();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${CONFIG.glow.archive}`));
    expect(glow.sprite.currentAnimation).toBe('idle');

    // OnSave writes the building record; the skin is the record's skinname and the glow child is not saved.
    const saved = registry.exportRecords()[ID];
    expect(saved.map(({ id, components, skinname }) => ({ id, components, skinname }))).toEqual(
      [record, yule].map(({ id, components, skinname }) => ({ id, components, skinname })),
    );
    expect(saved.map(({ transform }) => transform.position)).toEqual([record, yule].map(r => r.transform.position));
  } finally {
    dispose();
  }
});

it('keeps the declared idle and glow through a tile sleep, and loads a burnt yule house without its glow', async () => {
  const record = await importedRecord();
  const { scene, awake, registry, prefabs, dispose } = setup(undefined, { originAsleep: true });
  try {
    await registry.restoreAll({ [ID]: [{ ...record, skinname: YULE }] });
    const inst = prefabs.get(record.id) as RabbitHouseInstance,
      glow = inst.glow_fx!,
      model = inst.transform.model;
    await prefabDisplay(model)!.artLoaded();
    await prefabDisplay(glow.transform.model)!.artLoaded();
    const declared = inst.sprite.sprite.value,
      glowDeclared = glow.sprite.sprite.value;
    awake.set(false);
    await settle();
    expect(inst.status.value).toBe('asleep');
    expect(glow.status.value).toBe('asleep');
    expect(inst.sprite.loaded).toBe(false);
    expect(model.parent).toBeNull();
    awake.set(true);
    await settle();
    await prefabDisplay(model)!.artLoaded();
    await prefabDisplay(glow.transform.model)!.artLoaded();
    expect(model.parent).toBe(scene);
    expect(glow.status.value).toBe('active');
    expect(inst.sprite.sprite.value).toEqual({ ...declared, status: inst.sprite.sprite.value.status });
    expect(glow.sprite.sprite.value).toEqual({ ...glowDeclared, status: glow.sprite.sprite.value.status });
    expect(inst.sprite.currentAnimation).toBe('idle');
    expect(glow.sprite.currentAnimation).toBe('idle');

    // A burnt yule house: the skin's init_fn spawns the glow before OnLoad, whose burnt onburnt
    // (DefaultBurntStructureFn) pushes burntup, and onburntup removes it.
    const burnt: EntitySaveRecord = {
      id: 'burnt_house',
      transform: record.transform,
      skinname: YULE,
      components: { building: { burnt: true } },
    };
    await registry.restoreAll({ [ID]: [burnt] });
    const charred = prefabs.get('burnt_house') as RabbitHouseInstance;
    expect(charred.skinId).toBe(YULE);
    expect(charred.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.burnt.name, loop: true });
    expect(charred.hasTag('burnt')).toBe(true);
    expect(charred.glow_fx).toBeUndefined();
    expect(charred.sprite.fx.value.has(CONFIG.glow.prefab)).toBe(false);
    expect(charred.inittask).toBeUndefined();
    expect(charred.components.burnable).toBeUndefined();
    expect(charred.components.inspectable.GetStatus?.(undefined)).toBe('BURNT');
    await prefabDisplay(charred.transform.model)!.artLoaded();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/dynamic/rabbithouse_yule.zip'));
    expect(registry.exportRecords()[ID].find(entry => entry.id === 'burnt_house')).toEqual(burnt);
  } finally {
    dispose();
  }
});

it(`keeps a c_spawn ${ID} and its skin through c_save and a reload, and refuses c_give`, async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup();
  const { inventory } = first;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, prefab => first.registry.spawn(prefab))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const [spawned] = first.houses();
    expect(spawned.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: true });
    expect(spawned.glow_fx).toBeUndefined();

    // A reskin to the yule skin runs rabbithouse_init_fn: its glow child appears.
    spawned.skinId = YULE;
    const glow = spawned.glow_fx!;
    expect(glow.entityParent).toBe(spawned);

    // onhit plays hit and pushes idle on the house and its glow.
    await prefabDisplay(spawned.transform.model)!.artLoaded();
    await prefabDisplay(glow.transform.model)!.artLoaded();
    spawned.components.workable.WorkedBy({} as never, 1);
    expect(spawned.sprite.sprite.value).toMatchObject({
      clip: { name: CONFIG.clips.hit.name, loop: false },
      queue: [{ name: CONFIG.clips.idle.name, loop: true }],
    });
    expect(glow.sprite.sprite.value).toMatchObject({
      clip: { name: CONFIG.glow.clips.hit.name, loop: false },
      queue: [{ name: CONFIG.glow.clips.idle.name, loop: true }],
    });

    const template = deserializeSave(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
      SAVE_CATALOG,
    );
    let exported = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          exported = serializeSave(
            template,
            {
              entities: { ...template.world.entities, ...first.registry.exportRecords() },
              inventory: inventory.exportSaved(),
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
              elapsedSeconds: 0,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const records = deserializeSave(exported, SAVE_CATALOG).world.entities[ID]!;
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(String(spawned.entityId));
    expect(records[0].transform.position).toEqual([spawned.position.x, 0, spawned.position.z]);
    expect(records[0].skinname).toBe(YULE);
    expect(records[0].components).toEqual({ building: {} });

    await second.registry.restoreAll({ [ID]: records });
    const [restored] = second.houses();
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: true });
    expect(restored.skinId).toBe(YULE);
    expect(restored.glow_fx!.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: true });
    expect(second.registry.exportRecords()[ID]).toEqual(records);

    // Hammered down (4 works): onhammered drops the loot and removes the house with its glow child.
    const restoredGlow = restored.glow_fx!;
    restored.components.workable.WorkedBy({} as never, CONFIG.workable.workLeft);
    expect(restored.isRemoved).toBe(true);
    expect(restoredGlow.isRemoved).toBe(true);
  } finally {
    first.dispose();
    second.dispose();
  }
});
