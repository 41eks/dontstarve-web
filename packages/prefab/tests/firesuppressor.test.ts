import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { fixedCamera } from '../src/followcamera';
import { FIRESUPPRESSOR_CONFIG as CONFIG } from '../src/generated/firesuppressor.schema';
import {
  FIRESUPPRESSOR_GLOW_ID,
  FIRESUPPRESSOR_HELPER_ID,
  FIRESUPPRESSOR_ID,
  type FireSuppressorInstance,
} from '../src/firesuppressor';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import * as sound from '../src/sound';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { scheduler } from '../../componets/src/gameTimeScheduler';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const cleanups: (() => void)[] = [];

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
  cleanups.push(BindTileMapSize(2 ** 13));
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
  const only = <Inst extends PrefabInstance>(id: string) => [...prefabs.instances(id)][0] as Inst;
  const save = async () => {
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
    return deserializeSave(json, SAVE_CATALOG).world.entities;
  };
  return {
    awake,
    inventory,
    registry,
    placement,
    prefabs,
    fetch,
    save,
    only,
    inst: () => only<FireSuppressorInstance>(FIRESUPPRESSOR_ID),
  };
}

const record = (fuel: number, ison: boolean): EntitySaveRecord => ({
  id: 'flingo',
  transform: { position: [3, 0, 6], rotationY: 0 },
  components: { building: {}, fueled: { fuel }, machine: { ison } },
});
/** Its meter's symbol, and what lights it. */
const look = (inst: FireSuppressorInstance) => ({
  clip: inst.sprite.currentAnimation,
  loop: inst.sprite.sprite.value.clip?.loop ?? false,
  meter: inst._fuellevel,
  glow: [inst._glow.sprite.currentAnimation, inst._glow._ison],
  lit: inst.light.json.value !== undefined && inst.light.json.value !== null,
});

it('loads switched on or off, with its tags, components, art, glow and meter, and keeps them through a tile sleep', async () => {
  const s = setup();
  await s.registry.restoreAll({ [FIRESUPPRESSOR_ID]: [record(1200, true)] });
  const inst = s.inst();
  // Either kind of fuel can be added (ADDFUEL): what burns, and nitre.
  const tags = [...CONFIG.tags, 'turnedon', 'HAMMER_workable', 'BURNABLE_fueled', 'CHEMICAL_fueled'];
  expect(inst.listTags()).toEqual(expect.arrayContaining(tags));
  expect(Object.keys(inst.components)).toEqual(
    expect.arrayContaining(['machine', 'fueled', 'firedetector', 'wateryprotection']),
  );
  expect(inst.minimap.icon).toBe(CONFIG.minimap.icon);
  expect(inst.deploySmartRadius).toBe(dstUnitsToWorld(CONFIG.deployRadius));
  // SetWarningLevelLight(inst, 0): the glow fades in at swap_glow. Half of the fuel is the 5th of 10 sections.
  scheduler.advance(1);
  const on = { clip: 'idle_on_loop', loop: false, meter: 5, glow: ['green', true], lit: true };
  expect(look(inst)).toEqual(on);
  expect(inst._glow.prefab).toBe(FIRESUPPRESSOR_GLOW_ID);
  expect(inst._glow._fade).toBe(1);
  await prefabDisplay(inst.transform.model)!.artLoaded();
  await prefabDisplay(inst._glow.transform.model)!.artLoaded();
  await vi.waitFor(() => {
    for (const archive of [CONFIG.archive, CONFIG.meter.archive, CONFIG.glow.archive]) {
      expect(s.fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${archive}`));
    }
  });

  s.awake.set(false);
  await settle();
  expect([inst.status.value, inst._glow.status.value]).toEqual(['asleep', 'asleep']);
  s.awake.set(true);
  await settle();
  expect([inst.status.value, inst._glow.status.value]).toEqual(['active', 'active']);
  expect(look(inst)).toEqual(on);
  const { fueled, machine } = inst.GetPersistData();
  // It burnt fuel for the second it ran.
  expect([fueled!.fuel, machine]).toEqual([expect.closeTo(1199, 0), { ison: true }]);
  // Its glow is not saved, and goes with it.
  expect(s.prefabs.exportRecords().map(({ prefabId }) => prefabId)).toEqual([FIRESUPPRESSOR_ID]);
  const glow = inst._glow;
  inst.remove();
  expect(glow.isRemoved).toBe(true);
});

it('watches for an emergency once loaded switched off, unless it is out of fuel', async () => {
  for (const [fuel, watching] of [
    [2314, true],
    [0, false],
  ] as const) {
    const s = setup();
    await s.registry.restoreAll({ [FIRESUPPRESSOR_ID]: [record(fuel, false)] });
    const inst = s.inst();
    scheduler.advance(1);
    expect(look(inst)).toMatchObject({ clip: 'idle_off', loop: true, glow: ['green', false], lit: false });
    expect(inst.components.firedetector.emergencyBurnt !== undefined).toBe(watching);
    expect(inst.components.fueled.currentfuel).toBe(fuel);
    s.registry.dispose();
  }
});

it('c_spawn and c_save round-trip the fuel, the switch and the skin of a placed one; c_give is refused', async () => {
  const first = setup();
  const spawned = await executeDebugCommand(`c_spawn("${FIRESUPPRESSOR_ID}")`, first.inventory, id =>
    first.registry.spawn(id),
  );
  expect(spawned).toMatchObject({ ok: true });
  expect((await executeDebugCommand(`c_give("${FIRESUPPRESSOR_ID}")`, first.inventory)).ok).toBe(false);
  const { components } = first.inst();
  components.fueled.SetPercent(0.25);
  components.machine.TurnOff();
  first.prefabs.spawn(FIRESUPPRESSOR_ID, new THREE.Vector3(30, 0, 0), undefined, 'firesuppressor_robot');
  const { [FIRESUPPRESSOR_ID]: saved = [] } = await first.save();
  // The fuel first: machine.lua OnLoad runs TurnOff, which asks whether there is any.
  expect(Object.keys(saved[0].components!)).toEqual(['building', 'fueled', 'machine']);
  expect(saved.map(({ skinname, components }) => [skinname, components])).toEqual([
    [undefined, { building: {}, fueled: { fuel: 600 }, machine: { ison: false } }],
    ['firesuppressor_robot', { building: {}, machine: { ison: true } }],
  ]);

  const second = setup();
  await second.registry.restoreAll({ [FIRESUPPRESSOR_ID]: saved });
  scheduler.advance(1);
  const loaded = [...second.prefabs.instances(FIRESUPPRESSOR_ID)] as FireSuppressorInstance[];
  expect(loaded.map(inst => [inst.entityId, inst.getPosition().toArray(), inst.skinId])).toEqual(
    saved.map(({ id, transform, skinname }) => [id, transform.position, skinname]),
  );
  expect(loaded[0].components.fueled.currentfuel).toBe(600);
  expect(loaded.map(look)).toMatchObject([
    { clip: 'idle_off', meter: 3, lit: false },
    { clip: 'idle_on_loop', meter: 10, lit: true },
  ]);
});

it('is placed as the ring of its range with itself on top, and shows the ring of the placed ones near it', async () => {
  const s = setup();
  await s.registry.restoreAll({ [FIRESUPPRESSOR_ID]: [record(1200, true)] });
  s.placement.begin(FIRESUPPRESSOR_ID);
  const { instance } = (s.placement as unknown as { managed: { placer: { instance: PrefabInstance } } }).managed.placer;
  const [linked] = instance.components.placer!.linked as unknown as PrefabInstance[];
  expect(instance.sprite.sprite.value).toMatchObject({
    clip: { name: 'idle' },
    ground: { flat: true },
    lightOverride: 1,
  });
  expect(linked.sprite.sprite.value).toMatchObject({ clip: { name: 'idle_off' }, lightOverride: 1 });
  s.placement.cancel();
  expect([instance.isRemoved, linked.isRemoved]).toEqual([true, true]);

  const inst = s.inst();
  inst.components.deployhelper.StartHelper(FIRESUPPRESSOR_ID, {} as never);
  const helper = s.only<PrefabInstance>(FIRESUPPRESSOR_HELPER_ID);
  expect(helper).toBe(inst.helper);
  expect(helper.sprite.sprite.value).toMatchObject({ tint: { add: [0, 0.2, 0.5] }, ground: { flat: true } });
  inst.components.deployhelper.StopHelper();
  expect(helper.isRemoved).toBe(true);
});
