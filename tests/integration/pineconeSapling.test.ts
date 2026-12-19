import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { prefabDisplay } from '@dontstarve-web/display';
import { cursorSlotAddress, inventorySlotAddress } from '@dontstarve-web/inventory';
import { EventEmitter } from '@dontstarve-web/signals';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { createDeployMap } from '../../packages/prefab/src/deployMap';
import { EvergreenInstance, evergreenPrefabs } from '../../packages/prefab/src/evergreens';
import { PINECONE_SAPLING_CONFIG as CONFIG } from '../../packages/prefab/src/generated/pinecone_sapling.schema';
import { Locomotor } from '../../packages/prefab/src/locomotor';
import { PineconeSaplingInstance, pineconeSaplingRegistration } from '../../packages/prefab/src/pinecone_sapling';
import { FireFxHost } from '../../packages/prefab/src/treeFire';
import { TurfMap } from '../../packages/prefab/src/turfMap';
import type { WorldEvents } from '../../packages/prefab/src/worldContext';
import type { ActionWorldContext } from '../../packages/stategraphs/src/actionContext';
import { PlayerActionPicker } from '../../packages/stategraphs/src/playeractionpicker';
import { PlayerController } from '../../packages/stategraphs/src/playercontroller';
import { PointerRaycaster } from '../../packages/stategraphs/src/pointerRaycaster';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { registerPrefabFamily } from '../../src/scenePrefabs/registry';
import { createGroundItems } from '../../src/scenePrefabs/services';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea, useTestTileMap } from '../fixtures/tileMapFixture';
import { wilsonPlayer } from '../fixtures/wilsonPlayer';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };

vi.mock('../../packages/prefab/src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {} })),
}));

useTestTileMap(8192);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
  const inventory = createInventoryStore();
  const scene = new THREE.Scene();
  const position = new THREE.Vector3(4, 0, 8);
  const camera = new THREE.PerspectiveCamera();
  const area = createTestArea();
  const content = bindTestWorld(area.query);
  const fire = FireFxHost.create();
  const itemWorld = new ItemWorldFixture(
    scene,
    camera,
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
    {},
    {},
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
  );
  const { prefabs } = itemWorld;
  const registry = new EntityRegistry([], prefabs, () => position);
  const turf = new TurfMap(1024);
  const groundItems = createGroundItems(inventory);
  const register = vi.spyOn(prefabs, 'register');
  const dropLoot = (items: readonly { itemId: string; count: number }[], point: THREE.Vector3) =>
    groundItems.flingLoot(
      items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
      point,
    );
  registerPrefabFamily({ prefabs, registry }, pineconeSaplingRegistration, {
    fire,
    spawnPrefab: (id, point) => prefabs.spawnAs(EvergreenInstance, id, point),
    spawnGroundItem: groundItems.spawnGroundItem,
    dropLoot,
    isOcean: point => turf.isOceanAtWorld(point),
  });
  const assets = register.mock.calls[0][0][CONFIG.prefab].assets;
  register.mockRestore();
  prefabs.register(
    evergreenPrefabs({
      fire,
      camera,
      worldEvents: new EventEmitter<WorldEvents>(),
      spawnPrefab: (id, point) => prefabs.spawn(id, point),
      dropLoot,
    }),
  );
  registry.registerPrefabs(PREFAB_DEFINITIONS.evergreens);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  await area.ready;
  const map = createDeployMap({ turf, ents: prefabs, spawnPrefab: (id, point) => registry.SpawnPrefab(id, point) });
  return {
    assets,
    inventory,
    scene,
    position,
    camera,
    area,
    prefabs,
    registry,
    map,
    sapling(id: string) {
      const inst = prefabs.get(id);
      if (!(inst instanceof PineconeSaplingInstance)) {
        throw new Error(`Missing ${CONFIG.prefab} ${id}`);
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      inventory.dispose();
      itemWorld.dispose();
      fire.dispose();
      content.unbind();
      area.dispose();
    },
  };
}

const idle = { name: CONFIG.clips[CONFIG.initialClip].name, loop: CONFIG.loop };
const template = () => deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);

it('restores the imported pinecone sapling at its tile and restores its art after sleep', async () => {
  const world = await setup();
  try {
    const master = JSON.parse(
      await readFile(new URL('../../public/saves/Cluster_1/Master.json', import.meta.url), 'utf8'),
    );
    const [record] = deserializeSave(
      JSON.stringify({
        ...initialWorld,
        world: { ...master.world, entities: { [CONFIG.prefab]: master.world.entities[CONFIG.prefab] } },
      }),
      SAVE_CATALOG,
    ).world.entities[CONFIG.prefab];
    await world.area.visit(new THREE.Vector3(...record.transform.position));
    await world.registry.restoreAll({ [CONFIG.prefab]: [record] });

    const inst = world.sapling(record.id);
    const display = prefabDisplay(inst.transform.model)!;
    await display.artLoaded();
    expect(inst.status.value).toBe('active');
    expect(inst.sprite.sprite.value.clip).toMatchObject(idle);
    expect(world.assets).toEqual({
      animationArchive: CONFIG.archive,
      buildArchives: [CONFIG.archive],
      bank: CONFIG.bank,
    });
    expect(inst.sprite.sprite.value.appearance.size).toBe(0);
    expect(inst.listTags()).toEqual(
      expect.arrayContaining([...CONFIG.tags, 'DIG_workable', 'canlight', 'waxable', 'needswaxspray']),
    );
    expect(fetch).toHaveBeenCalledWith(`/dst/data/anim/${CONFIG.archive}`);
    expect(inst.GetPersistData()).toEqual(record.components);

    await world.area.visit(new THREE.Vector3());
    expect(inst.status.value).toBe('asleep');
    scheduler.advance(2);
    expect(inst.components.timer.GetTimeLeft(CONFIG.growth.timer)).toBeCloseTo(
      record.components.saplingTimer!.timers.grow.timeleft - 2,
    );
    await world.area.visit(inst.position.clone());
    await display.artLoaded();
    expect(inst.status.value).toBe('active');
    expect(inst.sprite.sprite.value.clip).toMatchObject(idle);
    expect(inst.sprite.sprite.value.queue).toEqual([]);
  } finally {
    world.dispose();
  }
});

it('saves and reloads spawned and cursor-planted pinecone saplings, and drops the remaining cone stack', async () => {
  const world = await setup();
  const plantPoint = new THREE.Vector3(9, 0, 12);
  const dropPoint = new THREE.Vector3(10, 0, 12);
  const actor = wilsonPlayer();
  const doer = testPlayer({ entity: actor, inventory: world.inventory, map: world.map, position: plantPoint });
  const actionWorld = {
    scene: world.scene,
    player: actor.transform.model,
    camera: world.camera,
    ground: new THREE.Group(),
    renderer: {
      domElement: Object.assign(new EventTarget(), {
        getBoundingClientRect: () => ({ x: 0, y: 0, width: 100, height: 100 }),
      }),
    },
  } as unknown as ActionWorldContext;
  const picker = new PlayerActionPicker(new PointerRaycaster(actionWorld));
  const locomotor = new Locomotor({ position: actor.position, velocity: new THREE.Vector3() });
  const controller = new PlayerController(
    { ...actionWorld, mouseActions: picker },
    actor.sg,
    locomotor,
    world.inventory.handEquipment,
    doer as never,
  );
  let restored: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    const command = (text: string) => executeDebugCommand(text, world.inventory, id => world.registry.spawn(id));
    expect((await command(`c_spawn("${CONFIG.prefab}"); c_give("pinecone", 3)`)).ok).toBe(true);
    expect((await command(`c_give("${CONFIG.prefab}")`)).ok).toBe(false);
    expect(world.inventory.transfer(inventorySlotAddress(0), cursorSlotAddress(), 3)).toBe(true);
    const held = world.inventory.GetActiveItem()!;
    const pointer = { clientX: 50, clientY: 50 };
    const groundPoint = vi.spyOn(picker.pointer, 'groundPoint').mockReturnValue(plantPoint);
    expect(picker.getMouseActions(pointer).right).toMatchObject({ action: 'DEPLOY', invobject: held });
    expect(controller.OnControl('SECONDARY', true, pointer)).toBe(true);
    locomotor.update(6, 1 / 30);
    // The deploy commits on a frame of the player's graph, on the same clock as the saplings' growth.
    let plantedAt: number | undefined;
    for (let frame = 0; frame < 10; frame++) {
      scheduler.advance(1 / 30);
      if (plantedAt === undefined && world.registry.exportRecords()[CONFIG.prefab].length === 2) {
        plantedAt = scheduler.now;
      }
    }
    const afterPlant = world.registry.exportRecords()[CONFIG.prefab];
    expect(afterPlant).toHaveLength(2);
    expect(afterPlant[1].transform.position).toEqual(plantPoint.toArray());
    expect(world.inventory.GetActiveItem()).toBe(held);
    expect(held.components.stackable.stacksize).toBe(2);
    scheduler.advance(1 / 30);

    groundPoint.mockReturnValue(dropPoint);
    expect(picker.getMouseActions(pointer).left).toMatchObject({ action: 'DROP', invobject: held });
    expect(controller.OnControl('PRIMARY', true, pointer)).toBe(true);
    expect(controller.bufferedAction?.action).toBe('DROP');
    actor.setPosition(dropPoint.x, 0, dropPoint.z);
    locomotor.update(6, 1 / 30);
    scheduler.advance(10 / 30);
    expect(world.inventory.GetActiveItem()?.id).toBeUndefined();
    expect(held.position.toArray()).toEqual(dropPoint.toArray());
    expect(held.components.stackable.stacksize).toBe(2);

    scheduler.advance(30);
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', world.inventory, undefined, () => {
          json = serializeSave(
            template(),
            {
              entities: world.registry.exportRecords(),
              inventory: world.inventory.exportSaved(),
              elapsedSeconds: scheduler.now,
              playerTransform: { position: plantPoint.toArray(), rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    // The spawned sapling grew since time 0, the planted one since its deploy.
    const growing = [scheduler.now, scheduler.now - plantedAt!];
    saved.world.entities[CONFIG.prefab].forEach((record, index) => {
      const timer = record.components.saplingTimer!.timers.grow;
      expect(timer.initial_time).toBeGreaterThanOrEqual(CONFIG.growth.base - CONFIG.growth.random);
      expect(timer.initial_time).toBeLessThanOrEqual(CONFIG.growth.base + CONFIG.growth.random);
      expect(timer.timeleft).toBeCloseTo(timer.initial_time - growing[index]);
    });

    restored = await setup();
    await restored.registry.restoreAll(saved.world.entities);
    expect(restored.registry.exportRecords()).toEqual(saved.world.entities);
    const planted = restored.sapling(afterPlant[1].id);
    expect(planted.sprite.sprite.value.clip).toMatchObject(idle);
    scheduler.advance(planted.components.timer.GetTimeLeft(CONFIG.growth.timer)!);
    expect(planted.isRemoved).toBe(true);
    const grown = [...restored.prefabs.instances(CONFIG.growPrefab)].find(tree => tree.position.equals(plantPoint));
    expect(grown).toBeInstanceOf(EvergreenInstance);
    expect(grown?.components.growable?.GetStage()).toBe(1);
  } finally {
    controller.dispose();
    picker.dispose();
    actor.remove();
    restored?.dispose();
    world.dispose();
  }
});
