import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Health } from '../../componets/src/health';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { ACTION_FNS } from '../../stategraphs/src/actionfns';
import { collectSceneActions } from '../../stategraphs/src/componentactions';
import { AllPlayers } from '../src/AllPlayers';
import { addComponent } from '../src/components';
import { fixedCamera } from '../src/followcamera';
import { WINONA_BATTERY_LOW_CONFIG } from '../src/generated/winona_battery_low.schema';
import { WINONA_SPOTLIGHT_CONFIG as CONFIG } from '../src/generated/winona_spotlight.schema';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import * as sound from '../src/sound';
import { TheSim } from '../src/TheSim';
import { Update } from '../src/update';
import {
  WINONA_BATTERY_LOW_ID,
  type WinonaBatteryLowInstance,
  type WinonaBatteryLowItem,
} from '../src/winona_battery_low';
import {
  DoBuiltOrDeployed,
  WINONA_SPOTLIGHT_BATTERY_RING_ID,
  WINONA_SPOTLIGHT_HELPER_ID,
  WINONA_SPOTLIGHT_ID,
  WINONA_SPOTLIGHT_LIGHT_ID,
  type WinonaSpotlightInstance,
} from '../src/winona_spotlight';
import { WINONA_SPOTLIGHT_ITEM_ID } from '../src/winona_spotlight_item';
import { WINONA_BATTERY_LOW_ITEM_ID } from '../src/winona_battery_low_item';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { loadSavedInventory } from '../../../src/save/inventoryState';
import { serializeSave } from '../../../src/save/serialize';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const cleanups: (() => void)[] = [];
const UNIT = dstUnitsToWorld(1);

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() });
  const night = bindTestWorld();
  night.cycle.set('night');
  cleanups.push(night.unbind, BindTileMapSize(2 ** 13));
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
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const placement = new PlaceableBuildingPlacement(world, () => true, undefined, prefabs);
  const registry = new EntityRegistry([], prefabs, () => new THREE.Vector3(9, 0, -6));
  registry.register(PREFAB_DEFINITIONS.buildings, {
    restore: (id, record) => placement.spawnFromSave(id, record),
    debugSpawn: (id, position) => placement.spawn(id, position),
    exportRecords: () => placement.exportRecords(),
    dispose: () => placement.dispose(),
  });
  cleanups.push(() => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    inventory.dispose();
  });
  const saveAll = async () => {
    let json = '';
    const result = await executeDebugCommand('c_save()', inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(result.ok).toBe(true);
    return deserializeSave(json, SAVE_CATALOG);
  };
  const save = async () => (await saveAll()).world.entities;
  const only = <Inst extends PrefabInstance>(id: string) => [...prefabs.instances(id)][0] as Inst;
  return {
    awake,
    inventory,
    registry,
    placement,
    prefabs,
    fetch,
    save,
    saveAll,
    only,
    spotlight: () => only<WinonaSpotlightInstance>(WINONA_SPOTLIGHT_ID),
    battery: () => only<WinonaBatteryLowInstance>(WINONA_BATTERY_LOW_ID),
  };
}

const record = (id: string, x: number, components: EntitySaveRecord['components']): EntitySaveRecord => ({
  id,
  transform: { position: [x * UNIT, 0, 0], rotationY: 0 },
  components,
});
/** The heading, the tilt and the light of a spotlight, and which way its head is drawn. */
const look = ({ _headinst: head, _lightinst: light, _lightdir, sprite }: WinonaSpotlightInstance) => ({
  clips: [sprite.currentAnimation, head.sprite.currentAnimation, head.lightshaft.sprite.currentAnimation],
  heading: [_lightdir, head.rotation],
  tilt: head._tilt,
  lit: [light.enabled, light.light.json.value !== undefined && light.light.json.value !== null],
});
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 30; i++) {
    scheduler.advance(1 / 30);
    Update(1 / 30);
  }
};

it('loads pointing where it did, with its tags, art, head and light, lights the player again and sleeps with its tile', async () => {
  const s = setup();
  const player = testPlayer({ position: { x: 0, y: 0, z: 12 * UNIT } }) as unknown as PrefabInstance;
  addComponent(player, 'health', Health, 150);
  await s.registry.restoreAll({
    [WINONA_SPOTLIGHT_ID]: [
      record('lamp', 0, { building: {}, winonaSpotlight: { lightdir: 90, lightdist: 14, ranged: true } }),
    ],
    [WINONA_BATTERY_LOW_ID]: [record('cell', 5, { building: {}, fueled: { fuel: 90 } })],
  });
  const inst = s.spotlight();
  expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'HAMMER_workable']));
  expect(inst.minimap.icon).toBe(CONFIG.minimap.icon);
  expect(s.battery().minimap.icon).toBe(WINONA_BATTERY_LOW_CONFIG.minimap.icon);
  expect(inst.MAX_RANGE).toBe(CONFIG.rangeUpgraded.max);
  expect(look(inst)).toEqual({
    clips: ['idle', 'idle', 'light_shimmer'],
    heading: [90, expect.closeTo(90)],
    tilt: 3,
    lit: [false, false],
  });
  // The generator finds it once both are there, and it turns to the player.
  run(2);
  const lit = { heading: [-90, expect.closeTo(-90, 1)], tilt: 2, lit: [true, true] };
  expect(look(inst)).toMatchObject(lit);
  expect(inst._lightinst.getPosition().z).toBeCloseTo(12 * UNIT, 1);
  await prefabDisplay(inst.transform.model)!.artLoaded();
  await vi.waitFor(() => {
    expect(s.fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${CONFIG.archive}`));
  });

  s.awake.set(false);
  await settle();
  const { _headinst: head } = inst;
  expect([inst, head, head.lightshaft].map(({ status }) => status.value)).toEqual(['asleep', 'asleep', 'asleep']);
  expect(look(inst).lit).toEqual([false, false]);
  s.awake.set(true);
  await settle();
  expect([inst, head, head.lightshaft].map(({ status }) => status.value)).toEqual(['active', 'active', 'active']);
  run(2);
  expect(look(inst)).toMatchObject(lit);

  // Neither the head nor the light is saved, and both go with it.
  expect(s.prefabs.exportRecords().map(({ prefabId }) => prefabId)).toEqual(
    expect.arrayContaining([WINONA_SPOTLIGHT_ID, WINONA_BATTERY_LOW_ID]),
  );
  expect(s.prefabs.exportRecords()).toHaveLength(2);
  const { _lightinst: light } = inst;
  inst.remove();
  expect([head.isRemoved, head.lightshaft.isRemoved, light.isRemoved]).toEqual([true, true, true]);
  expect([...s.prefabs.instances(WINONA_SPOTLIGHT_LIGHT_ID)]).toEqual([]);
});

it('c_spawn and c_save round-trip both machines, their skins and the item; c_give takes only the item', async () => {
  const first = setup();
  for (const id of [WINONA_SPOTLIGHT_ID, WINONA_BATTERY_LOW_ID]) {
    const spawned = await executeDebugCommand(`c_spawn("${id}")`, first.inventory, id => first.registry.spawn(id));
    expect(spawned).toMatchObject({ ok: true });
    expect((await executeDebugCommand(`c_give("${id}")`, first.inventory)).ok).toBe(false);
  }
  expect((await executeDebugCommand(`c_give("${WINONA_SPOTLIGHT_ITEM_ID}")`, first.inventory)).ok).toBe(true);
  first.battery().components.fueled!.SetPercent(0.5);
  const inst = first.spotlight();
  inst._lightdir = -30;
  inst._engineerid = 'winona';
  inst._heated = true;
  first.prefabs.spawn(WINONA_SPOTLIGHT_ID, new THREE.Vector3(60, 0, 0), undefined, 'winona_spotlight_spike');
  const burnt = first.prefabs.spawn(WINONA_SPOTLIGHT_ID, new THREE.Vector3(90, 0, 0)) as WinonaSpotlightInstance;
  burnt.components.burnable!.onburnt!(burnt);
  const { [WINONA_SPOTLIGHT_ID]: saved = [], [WINONA_BATTERY_LOW_ID]: cells = [] } = await first.save();
  expect(saved.map(({ skinname, components }) => [skinname, components])).toEqual([
    [undefined, { building: {}, winonaSpotlight: { lightdir: -30, heated: true, engineerid: 'winona' } }],
    ['winona_spotlight_spike', { building: {} }],
    [undefined, { building: { burnt: true } }],
  ]);
  expect(cells.map(({ components }) => components)).toEqual([{ building: {}, fueled: { fuel: 90 } }]);

  const second = setup();
  await second.registry.restoreAll({ [WINONA_SPOTLIGHT_ID]: saved, [WINONA_BATTERY_LOW_ID]: cells });
  const loaded = [...second.prefabs.instances(WINONA_SPOTLIGHT_ID)] as WinonaSpotlightInstance[];
  expect(loaded.map(inst => [inst.entityId, inst.getPosition().toArray(), inst.skinId])).toEqual(
    saved.map(({ id, transform, skinname }) => [id, transform.position, skinname]),
  );
  expect(loaded.map(look)).toMatchObject([
    { clips: ['idle', 'idle', 'light_shimmer_heat'], heading: [-30, expect.closeTo(-30)] },
    { clips: ['idle', 'idle', 'light_shimmer'] },
    { clips: ['burnt', 'idle', 'light_shimmer'] },
  ]);
  expect(loaded.map(inst => inst._headinst.skinId)).toEqual([undefined, 'winona_spotlight_spike', undefined]);
  expect(loaded[0]._engineerid).toBe('winona');
  expect(second.battery().components.fueled!.currentfuel).toBe(90);
});

it('a folded generator is fuelled in the inventory, and c_save keeps its fuel by type', async () => {
  const first = setup();
  cleanups.push(() => items.dispose());
  // nitre's fuel is its prefab's.
  const items = inventoryItemWorld(first.inventory);
  const ids = [WINONA_BATTERY_LOW_ITEM_ID, 'nitre'];
  for (const id of ids) {
    expect((await executeDebugCommand(`c_give("${id}")`, first.inventory)).ok).toBe(true);
  }
  const held = (inventory: typeof first.inventory, id: string) =>
    inventory.FindItem(({ prefab }) => prefab === id) as WinonaBatteryLowItem;
  const item = held(first.inventory, WINONA_BATTERY_LOW_ITEM_ID);
  expect(item.listTags()).toEqual(expect.arrayContaining(['portableitem', 'deployable', 'CHEMICAL_fueled']));
  item.components.fueled!.SetPercent(0.25);
  const doer = testPlayer({ inventory: first.inventory });
  const act = (fuel: ItemEntity) => ({ action: 'ADDFUEL', doer, target: item, invobject: fuel }) as never;
  expect(ACTION_FNS.ADDFUEL.fn(act(held(first.inventory, 'nitre')))).toBe(true);
  expect(item.components.fueled!.currentfuel).toBe(135);
  expect(held(first.inventory, 'nitre')).toBeNull();
  // Nightmare fuel takes a skill no character has.
  await executeDebugCommand('c_give("nightmarefuel")', first.inventory);
  expect(ACTION_FNS.ADDFUEL.fn(act(held(first.inventory, 'nightmarefuel')))).toBe(false);
  expect(item.components.fueled!.currentfuel).toBe(135);

  item.SetPersistData({ fueled: { fuel: 100 }, winonaBatteryLow: { nightmare: 40 } });
  const levels = ({ _chemical_level, _nightmare_level, components }: WinonaBatteryLowItem) => [
    components.fueled!.currentfuel,
    _chemical_level,
    _nightmare_level,
  ];
  expect(levels(item)).toEqual([100, 60, 40]);
  const saved = await first.saveAll();
  const second = setup();
  loadSavedInventory(second.inventory, saved, SAVE_CATALOG.recipes);
  expect(levels(held(second.inventory, WINONA_BATTERY_LOW_ITEM_ID))).toEqual([100, 60, 40]);
});

it('takes the skills of whoever wires up to it once its engineer is gone, and folds no more once burnt', () => {
  const s = setup();
  const cell = s.prefabs.spawn(WINONA_BATTERY_LOW_ID, new THREE.Vector3(5 * UNIT, 0, 0)) as WinonaBatteryLowInstance;
  const winona = testPlayer({ prefab: 'winona' }) as unknown as PrefabInstance & { userid?: string };
  addComponent(winona, 'health', Health, 150);
  const build = (doer: PrefabInstance) => {
    const lamp = s.prefabs.spawn(WINONA_SPOTLIGHT_ID, new THREE.Vector3()) as WinonaSpotlightInstance;
    DoBuiltOrDeployed(lamp, doer, 22, 'meta4/winona_spotlight/deploy');
    run(16 / 30);
    lamp.remove();
  };
  cell._efficiency = 2;
  cell._engineerid = winona.userid = 'winona';
  const other = testPlayer() as unknown as PrefabInstance;
  addComponent(other, 'health', Health, 150);
  build(other);
  expect(cell._efficiency).toBe(2);
  AllPlayers.splice(AllPlayers.indexOf(winona as never), 1);
  build(other);
  expect([cell._efficiency, cell._engineerid]).toEqual([0, undefined]);

  expect(cell.components.portablestructure).toBeDefined();
  cell.components.burnable!.onburnt!(cell);
  expect(cell.components.portablestructure).toBeUndefined();
});

it('unfolds before it is wired, head and all', () => {
  const s = setup();
  s.prefabs.spawn(WINONA_BATTERY_LOW_ID, new THREE.Vector3(5 * UNIT, 0, 0));
  const inst = s.prefabs.spawn(WINONA_SPOTLIGHT_ID, new THREE.Vector3()) as WinonaSpotlightInstance;
  DoBuiltOrDeployed(inst, undefined, 22, 'meta4/winona_spotlight/deploy');
  expect(look(inst).clips.slice(0, 2)).toEqual(['place', 'place']);
  expect([inst.hasTag('NOCLICK'), inst.components.circuitnode.IsConnected()]).toEqual([true, false]);
  run(16 / 30);
  expect([inst.hasTag('NOCLICK'), inst.components.circuitnode.IsConnected()]).toEqual([false, true]);
  run(1);
  expect(look(inst).clips.slice(0, 2)).toEqual(['idle', 'idle']);
});

it('only a portable engineer folds it, and not while it burns', () => {
  const s = setup();
  const inst = s.prefabs.spawn(WINONA_SPOTLIGHT_ID, new THREE.Vector3()) as WinonaSpotlightInstance;
  const doer = testPlayer();
  const actions = () => collectSceneActions(inst as never, doer as never, true);
  expect(actions()).not.toContain('DISMANTLE');
  doer.addTag('portableengineer');
  expect(actions()).toContain('DISMANTLE');
  inst.components.burnable!.Ignite();
  expect(actions()).not.toContain('DISMANTLE');
  expect(ACTION_FNS.DISMANTLE.fn({ action: 'DISMANTLE', doer, target: inst } as never)).toBe(false);
  inst.components.burnable!.Extinguish();
  const spawn = vi.spyOn(TheSim, 'SpawnPrefab');
  expect(ACTION_FNS.DISMANTLE.fn({ action: 'DISMANTLE', doer, target: inst } as never)).toBe(true);
  expect([inst.isRemoved, inst._headinst.isRemoved]).toEqual([true, true]);
  expect(spawn.mock.calls.map(([prefab]) => prefab)).toEqual([WINONA_SPOTLIGHT_ITEM_ID]);
});

it('is placed as the ring of its light with the small ring and itself on top, and shows the rings of the placed ones', async () => {
  const s = setup();
  s.prefabs.spawn(WINONA_SPOTLIGHT_ID, new THREE.Vector3());
  s.placement.begin(WINONA_SPOTLIGHT_ID);
  const { instance } = (s.placement as unknown as { managed: { placer: { instance: PrefabInstance } } }).managed.placer;
  const linked = instance.components.placer!.linked as unknown as PrefabInstance[];
  expect(instance.sprite.sprite.value).toMatchObject({ clip: { name: 'idle' }, ground: { flat: true } });
  expect(linked.map(({ sprite }) => sprite.sprite.value.clip?.name)).toEqual([
    CONFIG.batteryRing.clips.idle_small.name,
    CONFIG.helper.ghostClip,
  ]);
  s.placement.cancel();
  expect([instance, ...linked].map(({ isRemoved }) => isRemoved)).toEqual([true, true, true]);

  const inst = s.spotlight();
  inst.components.deployhelper.StartHelper(WINONA_SPOTLIGHT_ID, {} as never);
  const helper = s.only<PrefabInstance>(WINONA_SPOTLIGHT_HELPER_ID);
  const ring = s.only<PrefabInstance>(WINONA_SPOTLIGHT_BATTERY_RING_ID);
  expect(inst.helper).toBe(helper);
  inst.components.deployhelper.StopHelper();
  expect([helper.isRemoved, ring.isRemoved]).toEqual([true, true]);
});
