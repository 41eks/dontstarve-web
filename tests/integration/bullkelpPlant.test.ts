import { testPicker } from '../fixtures/pickerFixture';
import { readFile } from 'node:fs/promises';
import { Body, ContactEquation, Sphere, World } from 'cannon-es';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { strFromU8, unzipSync } from 'fflate';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { bullkelpPlantRegistration, BullkelpPlantInstance } from '../../packages/prefab/src/bullkelp_plant';
import { BULLKELP_PLANT_CONFIG as CONFIG } from '../../packages/prefab/src/generated/bullkelp_plant.schema';
import { PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { FireFxHost } from '../../packages/prefab/src/treeFire';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { registerPrefabFamily } from '../../src/scenePrefabs/registry';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { createClusterSaveZip } from '../../src/save/download';
import { serializeSave } from '../../src/save/serialize';
import { createPickupInventory } from '../fixtures/pickupFixture';

const ID = CONFIG.prefab;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const spawnPosition = new Vector3(120, 0, -80);

let unbindMap: () => void;
beforeEach(() => {
  unbindMap = BindTileMapSize(2 ** 13);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  unbindMap();
  vi.unstubAllGlobals();
});

function setup() {
  const scene = new Scene();
  const displays = new PrefabDisplayGroup(scene);
  const fire = FireFxHost.create();
  const active = createSignal(true);
  const ground = createSignal(false);
  const physics = new World();
  const originTile = new TileTracker(() => new Vector3()).tile.value;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics,
    tickingarea: tile => createMemo(() => active.get() && tile.get() !== originTile),
  });
  const registry = new EntityRegistry([], prefabs, () => spawnPosition);
  const world = {
    fire,
    map: { IsVisualGroundAtPoint: () => ground.value, IsOceanAtPoint: () => !ground.value },
    spawnGroundItem: vi.fn(() => undefined),
  };
  registerPrefabFamily({ prefabs, registry }, bullkelpPlantRegistration, world);
  return {
    active,
    ground,
    spawnGroundItem: world.spawnGroundItem,
    physics,
    definition: bullkelpPlantRegistration.create(world)[ID],
    prefabs,
    registry,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      fire.dispose();
    },
  };
}

function getPlant(value: PrefabInstance | undefined): BullkelpPlantInstance {
  if (!(value instanceof BullkelpPlantInstance)) {
    throw new Error('The bullkelp plant is missing');
  }
  return value;
}

function expectLoop(inst: BullkelpPlantInstance, name: 'idle' | 'picked'): void {
  const plant = inst.sprite.sprite.value;
  const leaves = inst.underwater.sprite.sprite.value;
  expect(plant.clip).toMatchObject({ name, loop: true });
  expect(leaves.clip).toMatchObject({ name, loop: true });
  expect(plant.queue).toEqual([]);
  expect(leaves.queue).toEqual([]);
  expect(plant.frame).toBe(leaves.frame);
  expect(plant.frame).toBeGreaterThanOrEqual(0);
  expect(plant.frame).toBeLessThan(CONFIG.clips[name].frames);
}

async function importedPlant(): Promise<EntitySaveRecord> {
  const cluster = new URL('../../public/saves/Cluster_1/', import.meta.url);
  const text = await readFile(new URL('Master.json', cluster), 'utf8');
  const { session } = JSON.parse(text) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(text, SAVE_CATALOG, player).world.entities[ID]![0];
}

it('restores the source save with both Lua banks, the ripple symbol and the attached leaf display', async () => {
  const record = await importedPlant();
  const world = setup();
  try {
    expect(record.components).toEqual({ pickable: { caninteractwith: true } });
    await world.registry.restoreAll({ [ID]: [record] });
    const inst = getPlant(world.prefabs.get(record.id));
    const { underwater } = inst;
    expectLoop(inst, 'idle');
    expect(inst.listTags()).toEqual(['kelp', 'inspectable', 'pickable', 'canlight']);
    expect(inst.minimap.icon).toBe(CONFIG.minimapIcon);
    expect(inst.physics.json.value).toMatchObject({
      capsule: { radius: CONFIG.physics.radius, height: 0 },
      group: CONFIG.physics.group,
      mass: CONFIG.physics.mass,
      friction: CONFIG.physics.friction,
      damping: CONFIG.physics.damping,
      restitution: CONFIG.physics.restitution,
      mask: CONFIG.physics.mask.reduce((mask, group) => mask | group, 0),
    });
    expect(inst.sprite.sprite.value).toMatchObject({ depthOffset: true });
    expect(inst.sprite.sprite.value.appearance.get('archive-symbol:water_ripple')).toEqual({
      kind: 'archive-symbol',
      symbol: 'water_ripple',
      archive: 'swimming_ripple.zip',
      sourceSymbol: 'water_ripple',
    });
    const colour = inst.sprite.sprite.value.colour!;
    expect(colour).toEqual([colour[0], colour[0], colour[0]]);
    expect(colour[0]).toBeGreaterThanOrEqual(CONFIG.shade.min);
    expect(colour[0]).toBeLessThan(CONFIG.shade.min + CONFIG.shade.span);
    expect(inst.components.pickable.product).toBe(CONFIG.pickable.product);
    expect(inst.components.pickable.regentime).toBe(CONFIG.pickable.regrowTime);
    expect(inst.components.pickable.picksound).toBe(CONFIG.pickable.sound);
    expect(inst.components.burnable?.burntime).toBe(CONFIG.burnable.burnTime);

    expect(underwater.prefab).toBe(CONFIG.leaves.prefab);
    expect(underwater.entityParent).toBe(inst);
    expect(underwater.persists).toBe(false);
    expect(underwater.listTags()).toEqual(['DECOR']);
    expect(underwater.sprite.sprite.value.background).toBe(true);
    expect([inst.status.value, underwater.status.value]).toEqual(['active', 'active']);
    const parentDisplay = prefabDisplay(inst.transform.model)!;
    const leafDisplay = prefabDisplay(underwater.transform.model)!;
    await parentDisplay.artLoaded();
    expect(underwater.transform.model.parent).toBe(inst.transform.model);
    expect(parentDisplay.drawnInstanced).toBe(true);
    expect(leafDisplay.drawnInstanced).toBe(true);
    for (const archive of [CONFIG.archive, CONFIG.ripple.archive, CONFIG.leaves.archive]) {
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${archive}`));
    }
    expect(world.definition.assets).toMatchObject({
      bank: 'bullkelp',
      animationArchive: 'bullkelp.zip',
      buildArchives: ['bullkelp.zip', 'swimming_ripple.zip'],
    });
    expect([...world.prefabs.instances(CONFIG.leaves.prefab)]).toEqual([]);

    const body = inst.physicsBody!;
    expect(body.shapes).toEqual([expect.any(Sphere)]);
    expect(body.boundingRadius).toBeCloseTo(dstUnitsToWorld(CONFIG.physics.radius));
    body.velocity.set(1, 0, -1);
    world.physics.step(1 / 60);
    expect(body.position.x).toBeGreaterThan(record.transform.position[0]);
    expect(inst.position.toArray()).toEqual([body.position.x, 0, body.position.z]);
  } finally {
    world.dispose();
  }
});

it('restores the picked loop and ripple after the plant and its leaf sleep by tile', async () => {
  const world = setup();
  try {
    const saved: EntitySaveRecord = {
      id: 'picked-bullkelp',
      transform: { position: [120, 0, -80], rotationY: 0 },
      components: { pickable: { picked: true, regrowSeconds: 513, caninteractwith: true } },
    };
    world.active.set(false);
    await world.registry.restoreAll({ [ID]: [saved] });
    const inst = getPlant(world.prefabs.get(saved.id));
    const { underwater } = inst;
    const display = prefabDisplay(inst.transform.model)!;
    const leafDisplay = prefabDisplay(underwater.transform.model)!;
    await settle();
    expect([inst.status.value, underwater.status.value]).toEqual(['asleep', 'asleep']);
    expect(fetch).not.toHaveBeenCalled();
    world.active.set(true);
    await display.artLoaded();
    expectLoop(inst, 'picked');
    const appearance = inst.sprite.sprite.value.appearance;

    world.active.set(false);
    await settle();
    expect([inst.status.value, underwater.status.value]).toEqual(['asleep', 'asleep']);
    expect([display.drawnInstanced, leafDisplay.drawnInstanced]).toEqual([false, false]);
    world.active.set(true);
    await display.artLoaded();
    expect([inst.status.value, underwater.status.value]).toEqual(['active', 'active']);
    expect([display.drawnInstanced, leafDisplay.drawnInstanced]).toEqual([true, true]);
    expectLoop(inst, 'picked');
    expect(inst.sprite.sprite.value.appearance).toEqual(appearance);
    expect(world.registry.exportRecords()).toEqual({ [ID]: [saved] });

    scheduler.advance(513);
    for (const entity of [inst, underwater]) {
      expect(entity.sprite.sprite.value.clip).toMatchObject({ name: 'grow', loop: false });
      expect(entity.sprite.sprite.value.queue).toEqual([{ name: 'idle', loop: true }]);
    }

    // A subsequent collision on visual ground runs CheckBeached after the staggered delay.
    world.ground.set(true);
    const other = new Body();
    inst.physicsBody!.dispatchEvent({
      type: 'collide',
      body: other,
      contact: new ContactEquation(inst.physicsBody!, other),
    });
    expect([inst.status.value, underwater.status.value]).toEqual(['active', 'active']);
    scheduler.advance(CONFIG.beach.delay.min + CONFIG.beach.delay.span);
    expect(world.spawnGroundItem).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: CONFIG.pickable.product, count: 1 }),
      spawnPosition,
    );
    expect([inst.status.value, underwater.status.value]).toEqual(['removed', 'removed']);
  } finally {
    world.dispose();
  }
});

it('runs c_spawn, harvest and c_save through the real command and restores the exported picked plant', async () => {
  const world = setup();
  const reload = setup();
  const inventory = createPickupInventory();
  try {
    expect((await executeDebugCommand('c_spawn("bullkelp_plant")', inventory, id => world.registry.spawn(id))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand('c_give("bullkelp_plant")', inventory)).ok).toBe(false);
    const inst = getPlant([...world.prefabs.instances(ID)][0]);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(inst.components.pickable.Pick(testPicker())).toBe(true);
    expect(world.spawnGroundItem).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: CONFIG.pickable.product, count: 1 }),
      spawnPosition,
    );
    for (const entity of [inst, inst.underwater]) {
      expect(entity.sprite.sprite.value.clip).toMatchObject({ name: 'picking', loop: false });
      expect(entity.sprite.sprite.value.queue).toEqual([{ name: 'picked', loop: true }]);
    }
    scheduler.advance(40);

    let zip: Uint8Array | undefined;
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, async () => {
          const json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: world.registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 40,
              playerTransform: { position: [120, 0, -80], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
          zip = await createClusterSaveZip(json, 'forest');
        })
      ).ok,
    ).toBe(true);
    const entries = unzipSync(zip!);
    const text = strFromU8(entries['Cluster_1/Master.json']);
    const { session } = JSON.parse(text) as { session: { playerFile: string } };
    const { player } = JSON.parse(strFromU8(entries[`Cluster_1/${session.playerFile}`])) as { player: unknown };
    const { entities } = deserializeSave(text, SAVE_CATALOG, player).world;
    expect(entities).toEqual({
      [ID]: [
        {
          id: inst.entityId,
          transform: { position: [120, 0, -80], rotationY: 0 },
          components: {
            pickable: { picked: true, regrowSeconds: CONFIG.pickable.regrowTime - 40, caninteractwith: true },
          },
        },
      ],
    });
    await reload.registry.restoreAll(entities);
    const restored = getPlant(reload.prefabs.get(String(inst.entityId)));
    expect(restored.position.toArray()).toEqual([120, 0, -80]);
    expectLoop(restored, 'picked');
    expect(reload.registry.exportRecords()).toEqual(entities);
    await prefabDisplay(restored.transform.model)!.artLoaded();
  } finally {
    inventory.dispose();
    reload.dispose();
    world.dispose();
  }
}, 20_000);
