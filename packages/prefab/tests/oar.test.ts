import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal, GameTimeScheduler } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { ComponentUpdates } from '../../componets/src/componentUpdates';
import { BindTileMapSize, TileTracker } from '../../componets/src/tileManager';
import { OAR_ID, OarInstance, oarPrefabs } from '../src/oar';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { FireFxHost } from '../src/treeFire';

const idle = { name: 'idle', loop: false };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function setup(position: Vector3, ocean = false) {
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const awake = createSignal(true);
  const tile = new TileTracker(() => position).tile.value;
  const displays = new PrefabDisplayGroup(new Scene());
  const scheduler = new GameTimeScheduler();
  const componentUpdates = new ComponentUpdates();
  const fire = FireFxHost.create('/dst/data/anim', componentUpdates);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: key => createMemo(() => key.get() === tile && awake.get()),
    scheduler,
  });
  const definitions = oarPrefabs({
    scheduler,
    componentUpdates,
    fire,
    map: { isOceanAtPoint: () => ocean, isPassableAtPoint: () => true },
    spawnGroundItem: () => undefined,
  });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.oars);
  return {
    awake,
    definitions,
    registry,
    update: () => componentUpdates.update(0),
    requested: (archive: string) => fetch.mock.calls.some(([url]) => url.endsWith(`/dst/data/anim/${archive}`)),
    oar(id?: string): OarInstance {
      const inst = id === undefined ? [...prefabs.instances(OAR_ID)][0] : prefabs.get(id);
      if (!(inst instanceof OarInstance)) {
        throw new Error('Expected an oar in the shared prefab manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      fire.dispose();
      componentUpdates.dispose();
      scheduler.dispose();
    },
  };
}

let unbindTiles: () => void;
beforeEach(() => {
  unbindTiles = BindTileMapSize(8192);
  vi.stubGlobal('window', new EventTarget());
});
afterEach(() => {
  unbindTiles();
  vi.unstubAllGlobals();
});

it('restores the imported oar with the Lua bank, non-looping clip, tags, and components', async () => {
  const raw = JSON.parse(
    await readFile(new URL('../../../public/saves/Cluster_1/Master.json', import.meta.url), 'utf8'),
  );
  raw.players = { local: { ...initialWorld.players.local, shardId: raw.world.shardId } };
  const records = deserializeSave(JSON.stringify(raw), SAVE_CATALOG).world.entities[OAR_ID] as EntitySaveRecord[];
  expect(records).toHaveLength(8);
  const record = records.find(({ components }) => components.inventoryitemmoisture?.wet)!;
  const world = setup(new Vector3(...record.transform.position));
  try {
    await world.registry.restoreAll({ [OAR_ID]: [record] });
    const inst = world.oar(record.id);
    expect(inst.listTags()).toEqual([
      'allow_action_on_impassable',
      'edible_WOOD',
      'inspectable',
      'weapon',
      'canlight',
      'BURNABLE_fuel',
    ]);
    expect(inst.sprite.sprite.value).toMatchObject({ clip: idle, queue: [], billboard: true });
    expect(world.definitions.oar.assets).toMatchObject({
      animationArchive: 'oar.zip',
      buildArchives: ['oar.zip'],
      bank: 'oar',
    });
    expect(inst.components.floater).toMatchObject({ size: 'small', xscale: 0.68, do_bank_swap: false });
    expect(inst.components.edible).toMatchObject({ foodtype: 'WOOD', healthvalue: 0, hungervalue: 0 });
    expect(inst.components.weapon).toMatchObject({ damage: 17, attackwear: 25 });
    expect(inst.components.oar).toMatchObject({ force: 0.3, max_velocity: 2 });
    expect(inst.components.propagator.flashpoint).toBeGreaterThanOrEqual(5);
    expect(inst.components.propagator.flashpoint).toBeLessThanOrEqual(10);
    expect(inst.components.propagator.propagaterange).toBeGreaterThanOrEqual(3);
    expect(inst.components.propagator.propagaterange).toBeLessThanOrEqual(5);
    expect(inst.components.propagator.heatoutput).toBeGreaterThanOrEqual(3);
    expect(inst.components.propagator.heatoutput).toBeLessThanOrEqual(5);
    expect(inst.components.equippable.equipslot).toBe('hand');
    expect(inst.components.burnable.burntime).toBe(10);
    expect(inst.components.fuel.fuelvalue).toBe(45);
    expect(inst.components.finiteuses.total.value).toBe(500);
    expect(inst.components.finiteuses.GetConsumption('ROW_FAIL')).toBe(25);
    expect(inst.GetPersistData()).toEqual({
      inventoryitemmoisture: { wet: true, moisture: 100 },
      finiteuses: { uses: 478 },
    });
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(world.requested('oar.zip')).toBe(true);
  } finally {
    world.dispose();
  }
});

it('restores a floating oar and its ripples when the tile wakes', async () => {
  const position = new Vector3(3, 0, -6);
  const world = setup(position, true);
  try {
    const record: EntitySaveRecord = {
      id: 'sleeping-oar',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: { finiteuses: { uses: 250 } },
      skinname: 'oar_swamp',
    };
    await world.registry.restoreAll({ [OAR_ID]: [record] });
    const inst = world.oar(record.id);
    const display = prefabDisplay(inst.transform.model)!;
    world.update();
    const before = inst.sprite.sprite.value;
    const effects = [...inst.sprite.fx.value].map(([id, fx]) => {
      if (!fx.display) {
        throw new Error(`Expected a display for ${id}`);
      }
      return { id, display: fx.display, sprite: fx.sprite, sortLayer: fx.sortLayer };
    });
    expect(effects.map(({ id, sortLayer, sprite }) => [id, sortLayer, sprite.sprite.value.clip])).toMatchObject([
      ['float_fx_front', 2, { name: 'idle_front_small', loop: true }],
      ['float_fx_back', 0, { name: 'idle_back_small', loop: true }],
    ]);
    const effectState = () => effects.map(({ sprite }) => [sprite.sprite.value.status, sprite.loaded]);
    await display.artLoaded();
    await Promise.all(effects.map(({ display }) => display.artLoaded()));
    expect(effectState()).toEqual([
      ['active', true],
      ['active', true],
    ]);
    world.awake.set(false);
    await settle();
    expect(inst.status.value).toBe('asleep');
    expect(inst.sprite.loaded).toBe(false);
    expect(effectState()).toEqual([
      ['asleep', false],
      ['asleep', false],
    ]);
    world.awake.set(true);
    await settle();
    await display.artLoaded();
    await Promise.all(effects.map(({ display }) => display.artLoaded()));
    expect(effectState()).toEqual([
      ['active', true],
      ['active', true],
    ]);
    expect(inst.sprite.loaded).toBe(true);
    expect(inst.sprite.sprite.value).toMatchObject({
      status: 'active',
      clip: idle,
      skinId: 'oar_swamp',
      appearance: before.appearance,
    });
    expect(world.requested('oar.zip')).toBe(true);
    expect(world.requested('dynamic/oar_swamp.zip')).toBe(true);
    expect(world.requested('float_fx.zip')).toBe(true);
    expect(world.registry.exportRecords()[OAR_ID]).toEqual([
      { ...record, components: { ...record.components, inventoryitemmoisture: { moisture: 75, wet: true } } },
    ]);
  } finally {
    world.dispose();
  }
});

it('round-trips a c_spawn oar through c_save and rejects c_give', async () => {
  const position = new Vector3(3, 0, -6);
  const first = setup(position);
  const second = setup(position);
  const inventory = createPickupInventory();
  try {
    expect((await executeDebugCommand('c_spawn("oar")', inventory, prefab => first.registry.spawn(prefab))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand('c_give("oar")', inventory)).ok).toBe(false);
    const inst = first.oar();
    expect(inst.GetPersistData()).toEqual({});
    inst.components.finiteuses.SetUses(339);
    inst.components.finiteuses.OnUsedAsItem('ROW_FAIL', { hasTag: tag => tag === 'master_crewman' });
    inst.components.inventoryitemmoisture.OnLoad({ moisture: 67, wet: true });
    inst.skinId = 'oar_invisible';

    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: first.registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities[OAR_ID]!;
    expect(saved).toEqual([
      {
        id: inst.entityId,
        transform: { position: [3, 0, -6], rotationY: 0 },
        skinname: 'oar_invisible',
        components: { finiteuses: { uses: 326.5 }, inventoryitemmoisture: { moisture: 67, wet: true } },
      },
    ]);
    await second.registry.restoreAll({ [OAR_ID]: saved });
    const loaded = second.oar(inst.entityId);
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(loaded.sprite.sprite.value).toMatchObject({ clip: idle, skinId: 'oar_invisible' });
    expect(loaded.components.finiteuses.GetUses()).toBe(326.5);
    expect(loaded.GetIsWet()).toBe(true);
    expect(second.registry.exportRecords()[OAR_ID]).toEqual(saved);
    await prefabDisplay(loaded.transform.model)!.artLoaded();
    expect(second.requested('dynamic/oar_invisible.zip')).toBe(true);
    loaded.components.finiteuses.Use(326.5);
    expect(loaded.isRemoved).toBe(true);
    expect(second.registry.exportRecords()[OAR_ID] ?? []).toEqual([]);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});
