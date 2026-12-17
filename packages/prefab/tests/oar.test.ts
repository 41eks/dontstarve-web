import { readFile } from 'node:fs/promises';
import { AnimState } from '@dontstarve-web/animation/animState';
import { ItemEntity, type ItemEntityFactory } from '@dontstarve-web/inventory';
import { PrefabDisplayGroup, SpriteResources, prefabDisplay } from '@dontstarve-web/display';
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
import { bindTestItemWorld } from '../../../tests/fixtures/testInventory';
import { ComponentUpdates } from '../../componets/src/componentUpdates';
import { BindTileMapSize, TileTracker } from '../../componets/src/tileManager';
import { itemPrefabs } from '../src/itemPrefabs';
import { OAR_ID, OarInstance } from '../src/oar';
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
  const inventory = createPickupInventory();
  const sprites = new SpriteResources('/dst/data/anim');
  function newItem(prefab: string): ItemEntity;
  function newItem<Entity extends ItemEntity>(prefab: string, factory: ItemEntityFactory<Entity>): Entity;
  function newItem(prefab: string, factory?: ItemEntityFactory): ItemEntity {
    const state = { itemId: prefab, count: 1 };
    return factory ? inventory.entities.construct(state, factory) : inventory.entities.construct(state);
  }
  const oarDefinition = itemPrefabs(
    {
      newItem,
      spawnItem: state => inventory.entities.create(state),
      restoreItem: record => inventory.entities.restore(record),
      isInventoryItem: prefab => inventory.hasItemSpec(prefab),
      configureItem: entity => {
        inventory.entities.adopt(entity);
        inventory.configureItem(entity);
      },
      sprites,
      animationBaseUrl: '/dst/data/anim',
      butterflyWorld: {},
      firefliesWorld: {},
      scheduler,
      componentUpdates,
      fire,
      map: { isOceanAtPoint: () => ocean, isPassableAtPoint: () => true },
      spawnGroundItem: () => undefined,
    },
    {},
  )[OAR_ID];
  prefabs.register({ [OAR_ID]: oarDefinition });
  bindTestItemWorld(inventory.entities, {
    isItemPrefab: prefab => PREFAB_DEFINITIONS.groundItems.prefabIds.includes(prefab),
    SpawnPrefab: (prefab, saved) => prefabs.spawnAs(ItemEntity, prefab, new Vector3(), saved),
  });
  const registry = new EntityRegistry([], prefabs, () => position);
  const groundItems = PREFAB_DEFINITIONS.groundItems;
  registry.registerPrefabs({
    ...groundItems,
    prefabIds: groundItems.prefabIds.filter(id => id === OAR_ID),
    debugSpawnIds: groundItems.debugSpawnIds.filter(id => id === OAR_ID),
  });
  return {
    awake,
    oarDefinition,
    inventory,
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
      inventory.dispose();
      displays.dispose();
      sprites.dispose();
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
    expect(inst.listTags()).toEqual(
      expect.arrayContaining([
        'allow_action_on_impassable',
        'edible_WOOD',
        'inspectable',
        'weapon',
        'canlight',
        'BURNABLE_fuel',
      ]),
    );
    expect(inst.sprite.sprite.value).toMatchObject({ clip: idle, queue: [], billboard: true });
    expect(world.oarDefinition.assets).toMatchObject({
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

it('round-trips c_spawn and c_give oars through c_save across ground and equipment slots', async () => {
  const position = new Vector3(3, 0, -6);
  const first = setup(position);
  const second = setup(position);
  const { inventory } = first;
  try {
    expect((await executeDebugCommand('c_spawn("oar")', inventory, prefab => first.registry.spawn(prefab))).ok).toBe(
      true,
    );
    const inst = first.oar();
    expect(inst.GetPersistData()).toEqual({});
    inst.components.finiteuses.setUses(339);
    inst.components.finiteuses.OnUsedAsItem('ROW_FAIL', { hasTag: tag => tag === 'master_crewman' });
    inst.components.inventoryitemmoisture.OnLoad({ moisture: 67, wet: true });
    inst.skinId = 'oar_invisible';

    expect((await executeDebugCommand('c_give("oar")', inventory)).ok).toBe(true);
    expect((await executeDebugCommand('c_give("oar", 2)', inventory)).ok).toBe(true);
    const given = inventory.FindItem(item => item.prefab === OAR_ID)!;
    expect(given).toBe(first.oar(given.id));
    expect(given.components.finiteuses.GetUses()).toBe(500);
    const heldBefore = Object.values(inventory.exportSaved().inventory.items);
    expect(heldBefore).toHaveLength(3);
    expect(heldBefore.every(record => record.components.stackable === undefined)).toBe(true);
    given.skinId = 'oar_swamp';
    given.components.inventoryitemmoisture?.OnLoad({ wet: true, moisture: 81 });
    given.components.finiteuses.setUses(448.5);
    const anim = new AnimState();
    const events = vi.fn();
    const wearer = {
      hasTag: () => false,
      getPosition: () => position,
      PushEvent: events,
      AddChild() {},
      RemoveChild() {},
      OpenEquipmentView: () => ({
        AnimState: anim,
        presentation: {},
        PushEvent: events,
        Retain: () => () => {},
        close: () => {},
      }),
    };
    inventory.bindActor(wearer);
    const heldOverride = vi.spyOn(anim, 'OverrideItemSkinSymbol');
    expect(inventory.EquipFromInventory(given)).toBe(true);
    expect(heldOverride).toHaveBeenCalledWith(
      'swap_object',
      'dynamic/oar_swamp.zip',
      'swap_oar',
      given.id,
      'swap_oar.zip',
    );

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
    const decoded = deserializeSave(json, SAVE_CATALOG);
    const player = decoded.players.local;
    const saved = decoded.world.entities[OAR_ID]!;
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
    second.inventory.loadSaved(player.inventory, player.builder.bufferedBuilds, SAVE_CATALOG.recipes);
    const equipped = second.inventory.GetEquippedItem('hand')!;
    expect(equipped).toBe(second.oar(given.id));
    expect(equipped.GetSaveRecord()).toMatchObject({
      id: given.id,
      skinname: 'oar_swamp',
      components: { finiteuses: { uses: 448.5 }, inventoryitemmoisture: { moisture: 81, wet: true } },
    });
    expect(equipped.GetIsWet()).toBe(true);
    expect(second.inventory.FindItem(item => item.prefab === OAR_ID)?.components.finiteuses.GetUses()).toBe(500);

    loaded.components.finiteuses.use(326.5);
    expect(loaded.isRemoved).toBe(true);
    expect(second.registry.exportRecords()[OAR_ID] ?? []).toEqual([]);
    second.inventory.DropItem(equipped, position);
    expect(second.registry.exportRecords()[OAR_ID]).toEqual([
      {
        id: given.id,
        transform: { position: [3, 0, -6], rotationY: 0 },
        skinname: 'oar_swamp',
        components: { finiteuses: { uses: 448.5 }, inventoryitemmoisture: { moisture: 81, wet: true } },
      },
    ]);
    expect(second.inventory.GiveItem(equipped)).toBe(true);
    expect(second.inventory.entities.get(given.id)).toBe(equipped);
  } finally {
    first.dispose();
    second.dispose();
  }
});
