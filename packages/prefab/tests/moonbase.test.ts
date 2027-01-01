import { TheSim } from '../src/TheSim';
import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import { testPicker } from '../../../tests/fixtures/pickerFixture';
import { onSignalChange } from '../../signals/tests/signalChanges';
import { fixedCamera } from '../src/followcamera';
import { wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { findActionEntity } from '../src/actionEntity';
import { prefabInstance } from '../src/prefabInstance';
import { AnimState } from '@dontstarve-web/animation/animState';
import { prefabInstance as lookupPrefabInstance } from '../src/prefabInstance';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import type { InventoryStore } from '../../../src/inventory';
import { isPlaceableBuildingId, type PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { deserializeSave } from '../../../src/save/deserialize';
import type { SaveDocument } from '../../../src/save/types';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import definitions from '../src/definitions.json' with { type: 'json' };
import type { WorldContext } from '../src/worldContext';
import { configureMoonrockNugget } from '../src/moonrocknugget';
import {
  GetAnimState,
  GetChargePhase,
  MOONBASE_CHARGE_DURATION,
  MOONBASE_TIMER_LIMITS,
  type MoonbaseInstance,
} from '../src/moonbase';
import * as sound from '../src/sound';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { activeItemUse } from '../../../tests/fixtures/inventoryUseFixture';
import { cursorSlotAddress, inventorySlotAddress } from '../../inventory/src';
import { smallHash } from '../../animation/src/animationAssets';
import { EntityTracker } from '../../componets/src/entitytracker';
import { SpawnFader } from '../../componets/src/spawnfader';
import { Timer } from '../../componets/src/timer';
import { addComponent } from '../src/components';
import { createSignal } from '../../signals/src';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { importedSave } from '../../../tests/fixtures/importedSave';
import { workTargets } from '../../../tests/fixtures/workTargets';
import { canDoSceneAction } from '../../../tests/fixtures/sceneActions';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { MoonbaseEffects } from '../src/moonbaseFx';
import { PrefabInstance } from '../src/prefabInstance';
import { SpriteResources, SpriteState } from '@dontstarve-web/display';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { createInventoryStore, testItem, testItemRegistry } from '../../../tests/fixtures/testInventory';
import { scheduler } from '../../componets/src/gameTimeScheduler';

const components = (model: THREE.Object3D) => prefabInstance(model)!.components;
/** The moonbase's state, read the same way at each assertion. */
function getMoonbaseState(model: THREE.Object3D) {
  const inst = prefabInstance(model) as MoonbaseInstance;
  return {
    phase: { peek: () => GetAnimState(inst) },
    charge: { peek: () => GetChargePhase(inst) },
    staff: { peek: () => inst._staffinst },
    workleft: inst.components.workable.workleft,
    timers: Object.fromEntries(
      Object.keys(MOONBASE_TIMER_LIMITS).map(name => [name, inst.components.timer.snapshot(name)]),
    ),
  };
}

const worldCleanups: (() => void)[] = [];
function moonWorld(full: boolean) {
  const world = bindTestWorld();
  world.cycle.set('night');
  world.moon.set({ phase: full ? 'full' : 'new', waxing: true });
  worldCleanups.push(world.unbind);
  return world;
}

afterEach(() => {
  worldCleanups.splice(0).forEach(stop => stop());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('spawns moonbase through the debug command using its source art and restores its saved position', async () => {
  const fetchAsset = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetchAsset);
  vi.stubGlobal('window', new EventTarget());
  const world = {
    scene: new THREE.Scene(),
    player: new THREE.Object3D(),
    ground: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(90),
    // Heading 90 looks along -z: the mouse points 10 units up the screen from the player, where c_spawn builds.
    TheCamera: fixedCamera(90),
    renderer: { domElement: new EventTarget() },
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
    itemEntities: testItemRegistry(),
  } as unknown as WorldContext;
  world.player.position.set(30, 0, 40);
  const consume = vi.fn(() => false);
  const placement = managedBuildings(world, { consume });
  const result = await executeDebugCommand('c_spawn("moonbase")', {} as InventoryStore, async prefabId => {
    if (!isPlaceableBuildingId(prefabId)) {
      return false;
    }
    await placement.spawn(prefabId);
    return true;
  });
  expect(result).toEqual({ ok: true, message: '已生成 moonbase' });
  expect(fetchAsset.mock.calls.map(([url]) => url)).toContain('/dst/data/anim/moonbase.zip');
  expect(consume).not.toHaveBeenCalled();
  const model = world.scene.children[0];
  expect(prefabInstance(model)!.prefab).toBe('moonbase');
  expect(prefabInstance(model)!.sprite.currentAnimation).toBe('med');
  // The display loads the source art; a later moonbase of the same art is drawn at once.
  await vi.waitFor(() => expect(prefabInstance(model)!.sprite.loaded).toBe(true));
  const mesh = model.children[0].children[0].children[0] as THREE.Mesh;
  expect(mesh.isMesh).toBe(true);
  expect(mesh.geometry.getAttribute('position').count).toBeGreaterThan(4);
  expect(mesh.geometry.groups.length).toBeGreaterThan(0);
  expect(workTargets('HAMMER')).toEqual([]);
  placement.update(1 / 30);

  const [{ prefabId, record }] = placement.exportRecords();
  expect(prefabId).toBe('moonbase');
  expect(record.transform.position).toEqual([30, 0, 30]);
  expect(record.components).toEqual({ building: {}, workable: { workleft: 4, maxwork: 6 } });
  // The save parser uses the same building catalog as the application.
  const save = structuredClone(initialWorld) as unknown as SaveDocument;
  save.world.entities = {
    moonbase: [
      {
        ...record,
        transform: { ...record.transform, position: [...record.transform.position] },
      },
    ],
  };
  save.players.local.inventory = { items: {}, equip: {} };
  save.players.local.builder = { bufferedBuilds: [] };
  const parsed = deserializeSave(JSON.stringify(save), {
    items: {},
    skins: {},
    recipes: {},
    recipeSkins: {},
    buildings: definitions.animatedBuildings,
    walls: Object.keys(definitions.walls),
  });
  const restored = await placement.spawnFromSave('moonbase', parsed.world.entities.moonbase[0]);
  expect(restored.position.toArray()).toEqual(model.position.toArray());
  expect(lookupPrefabInstance(restored)?.entityId).toBe(record.id);
  expect(prefabInstance(restored)!.sprite.currentAnimation).toBe('hit_med');
  expect(placement.exportRecords()[1]).toEqual({ prefabId, record });
  placement.dispose();
});

/** SpawnPrefab for the charge's raid: a bare moon beast with the two components the spawner reaches. */
function spawnRaider(prefab: string, position: THREE.Vector3): PrefabInstance {
  const raider = new PrefabInstance(prefab, new SpriteState({ name: '', none: true }));
  raider.copyPosition(position);
  addComponent(raider, 'entitytracker', EntityTracker<PrefabInstance>);
  addComponent(raider, 'spawnfader', SpawnFader);
  return raider;
}

async function createMoonbase(
  options: Partial<WorldContext> = {},
  saved?: Parameters<PlaceableBuildingPlacement['spawnFromSave']>[1],
) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  mockSpawnPrefab(spawnRaider);
  const world = {
    scene: new THREE.Scene(),
    player: new THREE.Group(),
    ground: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    TheCamera: fixedCamera(45),
    renderer: { domElement: new EventTarget() },
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
    ...options,
    itemEntities: testItemRegistry(),
  } as unknown as WorldContext;
  const placement = managedBuildings(world, { consume: () => false });
  if (saved) {
    placement.spawnFromSave('moonbase', saved);
  } else {
    await placement.spawn('moonbase');
  }
  const model = world.scene.children[0] as THREE.Group;
  // One-shot clips such as fix_full play out only once the display has drawn the moonbase.
  await vi.waitFor(() => expect(prefabInstance(model)!.sprite.loaded).toBe(true));
  return { placement, world, model };
}

it('restores the converted native moonbase as repaired and preserves its identity, position and work on export', async () => {
  const save = importedSave('Master');
  expect(save.world.entities.moonbase).toHaveLength(1);
  const [record] = save.world.entities.moonbase;
  expect(record.components.workable).toEqual({ maxwork: 6, workleft: 6 });
  const { placement, model } = await createMoonbase({}, record);
  try {
    expect(prefabInstance(model)!.entityId).toBe(record.id);
    expect(model.position.toArray()).toEqual(record.transform.position);
    expect(getMoonbaseState(model).workleft.value).toBe(6);
    expect(prefabInstance(model)!.components.repairable).toBeUndefined();
    expect(prefabInstance(model)!.components.trader!.isEnabled).toBe(true);
    expect(placement.exportRecords()).toEqual([{ prefabId: 'moonbase', record }]);
    save.world.entities = {
      moonbase: placement.exportRecords().map(({ record }) => ({
        ...record,
        transform: { ...record.transform, position: [...record.transform.position] },
      })),
    };
    expect(deserializeSave(JSON.stringify(save), SAVE_CATALOG).world.entities.moonbase).toEqual([record]);
  } finally {
    placement.dispose();
  }
});

it('repairs with one moonrock and preserves a skinned, partly used staff through insertion, save/load and PICK', async () => {
  const play = vi.spyOn(sound, 'PlaySound');
  const { placement, model } = await createMoonbase();
  const staff = testItem({
    entityId: 'test_moonbase_staff',
    itemId: 'yellowstaff',
    count: 1,
    skinId: 'starstaff_crystal',
    remainingUses: 7,
  });
  const rock = testItem({ itemId: 'moonrocknugget', count: 2 });
  configureMoonrockNugget(rock);
  const { trader, workable } = components(model);
  const staffSymbol = () => {
    const declared = prefabInstance(model)!.sprite.sprite.value.appearance.get('anim-state');
    return declared?.kind === 'anim-state'
      ? declared.state.value.overrides.get(smallHash('swap_staffs'))?.sources
      : undefined;
  };
  try {
    expect(workable!.GetWorkAction()).toBeUndefined();
    expect(trader!.AcceptGift(staff, () => true)).toBe(false);
    const repairable = components(model).repairable;
    expect(findActionEntity(model)!.hasTag('workrepairable')).toBe(true);
    expect(repairable!.Repair(undefined, staff)).toBe(false);
    // repairable.lua removes one of the repair item's stack.
    expect(repairable!.Repair(undefined, rock)).toBe(true);
    expect(rock.components.stackable.stacksize).toBe(1);
    expect(workable!.workleft.value).toBe(6);
    expect(getMoonbaseState(model).phase.peek()).toBe('full');
    expect(components(model).repairable).toBeUndefined();
    expect(prefabInstance(model)!.sprite.currentAnimation).toBe('fix_full');
    expect(play).toHaveBeenLastCalledWith('dontstarve/common/together/moonbase/repair', model.position);
    expect(repairable!.Repair(undefined, rock)).toBe(false);
    expect(rock.components.stackable.stacksize).toBe(1);

    const take = vi.fn(() => true);
    expect(trader!.AcceptGift(staff, take)).toBe(true);
    expect(take).toHaveBeenCalledWith(false);
    expect(getMoonbaseState(model).staff.peek()).toBe(staff);
    expect(staff.isRemoved).toBe(false);
    // inst:AddChild(item), item:RemoveFromScene(): the world save leaves the held staff to the moonbase's own record.
    expect(staff.entityParent).toBe(prefabInstance(model));
    expect(staff.inlimbo).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    // OverrideItemSkinSymbol("swap_staffs", skin_build, "yellowstaff", item.GUID, "staffs")
    expect(staffSymbol()).toEqual([
      { archive: 'dynamic/starstaff_crystal.zip', symbol: smallHash('yellowstaff') },
      { archive: 'staffs.zip', symbol: smallHash('yellowstaff') },
    ]);
    // ChangeProduct(nil): OnStaffTaken hands over the held inst itself.
    expect(components(model).pickable!.product).toBeUndefined();
    expect(trader!.isEnabled).toBe(false);
    expect(trader!.AcceptGift(staff, take)).toBe(false);
    expect(play).toHaveBeenLastCalledWith('dontstarve/common/together/moonbase/moonstaff_place', model.position);

    const [{ record }] = placement.exportRecords();
    expect(record.components.moonbase?.staff).toEqual(staff.GetSaveRecord());
    const save = structuredClone(initialWorld) as unknown as SaveDocument;
    save.world.entities = {
      moonbase: [{ ...record, transform: { ...record.transform, position: [...record.transform.position] } }],
    };
    save.players.local.inventory = { items: {}, equip: {} };
    save.players.local.builder = { bufferedBuilds: [] };
    const parsed = deserializeSave(JSON.stringify(save), SAVE_CATALOG);
    const restored = await placement.spawnFromSave('moonbase', parsed.world.entities.moonbase[0]);
    expect(components(restored).repairable).toBeUndefined();
    const held = getMoonbaseState(restored).staff.peek()!;
    expect(held.snapshot()).toEqual(staff.snapshot());
    expect(held.entityParent).toBe(prefabInstance(restored));
    expect(held.inlimbo).toBe(true);
    const pickable = components(restored).pickable;
    expect(pickable!.Pick(testPicker())).toBe(true);
    expect(getMoonbaseState(restored).staff.peek()).toBeUndefined();
    // RemoveChild and ReturnToScene: a picker without an inventory leaves it in the world.
    expect(held.entityParent).toBeUndefined();
    expect(held.inlimbo).toBe(false);
    expect(held.snapshot()).toEqual(staff.snapshot());
    expect(components(restored).trader!.isEnabled).toBe(true);
    expect(placement.exportRecords()[1].record.components.moonbase).toBeUndefined();
    held.destroy();
  } finally {
    placement.dispose();
    rock.destroy();
  }
});

it('charges through three source stages, restores the remaining timers and morphs a skinned staff at full durability', async () => {
  const { moon } = moonWorld(false);
  const { placement, model } = await createMoonbase({});
  const { moonbeastspawner } = (prefabInstance(model) as MoonbaseInstance).components;
  const rock = testItem({ itemId: 'moonrocknugget', count: 1 });
  configureMoonrockNugget(rock);
  components(model).repairable!.Repair(undefined, rock);
  scheduler.advance(1 / 30);
  const original = testItem({
    entityId: 'charging_staff',
    itemId: 'yellowstaff',
    count: 1,
    skinId: 'starstaff_crystal',
    remainingUses: 7,
  });
  components(model).trader!.AcceptGift(original, () => true);
  const state = getMoonbaseState(model),
    changed = vi.fn();
  const stop = onSignalChange(state.timers.mooncharge, changed);
  moon.set({ phase: 'full', waxing: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(state.charge.peek()).toBe('preparing');
  scheduler.advance(9.99);
  expect(state.charge.peek()).toBe('preparing');
  expect(moonbeastspawner.started).toBe(false);
  scheduler.advance(0.01);
  expect(state.charge.peek()).toBe('charging_1');
  const start = scheduler.now,
    deadline = state.timers.mooncharge.value;
  scheduler.advance(5);
  // The raid comes with the charge, moonbeastspawner.period seconds in.
  expect(moonbeastspawner.started).toBe(true);
  expect(TheSim.SpawnPrefab).toHaveBeenCalledWith(
    expect.stringMatching(/^moon(hound|pig)$/),
    expect.anything(),
    undefined,
  );
  expect(state.timers.mooncharge.value).toBe(deadline);
  expect(changed).toHaveBeenCalledTimes(1);
  scheduler.advanceTo(start + 18.7);
  expect(state.charge.peek()).toBe('charging_2');
  expect(findActionEntity(model)!.hasTag('intense')).toBe(true);
  expect(canDoSceneAction('PICK', model)).toBe(false);
  const [{ record }] = placement.exportRecords();
  expect(record.components.moonbase?.timer?.timers.mooncharge.timeleft).toBeCloseTo(MOONBASE_CHARGE_DURATION - 18.7);
  expect(record.components.moonbase?.timer?.timers).not.toHaveProperty('mooncharge2');
  const save = structuredClone(initialWorld) as unknown as SaveDocument;
  save.world.entities = {
    moonbase: [{ ...record, transform: { ...record.transform, position: [...record.transform.position] } }],
  };
  save.players.local.inventory = { items: {}, equip: {} };
  save.players.local.builder = { bufferedBuilds: [] };
  const parsed = deserializeSave(JSON.stringify(save), SAVE_CATALOG);
  stop();
  placement.dispose();
  rock.destroy();

  // The save loads into a fresh world session.
  scheduler.Reset(1000);
  moonWorld(true);
  const restored = await createMoonbase({}, parsed.world.entities.moonbase[0]);
  const next = getMoonbaseState(restored.model);
  const raid = (prefabInstance(restored.model) as MoonbaseInstance).components.moonbeastspawner;
  const petrify = vi.spyOn(raid, 'ForcePetrify');
  try {
    scheduler.advance(1 / 30);
    // The beam entities are declared on the moonbase's sprite; its display attaches them in an effect.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(next.charge.peek()).toBe('charging_2');
    expect(findActionEntity(restored.model)!.hasTag('intense')).toBe(true);
    expect(next.staff.peek()?.GetSaveRecord()).toEqual(record.components.moonbase?.staff);
    expect(
      restored.placement.renderEntities
        .filter(entry => lookupPrefabInstance(entry.object)?.prefab?.startsWith('positron'))
        .map(entry => ('sortLayer' in entry ? entry.sortLayer : undefined))
        .sort(),
    ).toEqual([0, 2, 3]);
    scheduler.advance(18.7);
    expect(next.charge.peek()).toBe('charging_3');
    expect(raid.started).toBe(true);
    scheduler.advance(MOONBASE_CHARGE_DURATION - 37.4);
    expect(next.charge.peek()).toBe('complete');
    expect(raid.started).toBe(false);
    expect(petrify).toHaveBeenCalled();
    const opal = next.staff.peek()!;
    expect(opal.snapshot()).toMatchObject({
      itemId: 'opalstaff',
      skinId: 'moonstaff_crystal',
      remainingUses: 50,
      count: 1,
    });
    expect(opal.id).not.toBe(original.id);
    expect(next.timers.mooncharge.value.status).toBe('expired');
    expect(findActionEntity(restored.model)!.hasTag('intense')).toBe(false);
    expect(canDoSceneAction('PICK', restored.model)).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(restored.placement.renderEntities.some(entry => entry.object.name === 'staffcoldlightfx')).toBe(true);
    // stafflight.lua pulse_light: the cold star's light pulses on its .1 s task.
    scheduler.advance(0.1);
    const star = restored.placement.renderEntities.find(entry => entry.object.name === 'staffcoldlightfx')!;
    expect(lookupPrefabInstance(star.object)!.light.peek()).toMatchObject({ intensity: expect.any(Number) });
    const inventory = createInventoryStore([]);
    expect(components(restored.model).pickable!.Pick(testPicker(inventory))).toBe(true);
    expect(inventory.getEntity(inventorySlotAddress(0))).toBe(opal);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(restored.placement.renderEntities.some(entry => entry.object.name === 'staffcoldlightfx')).toBe(false);
    opal.destroy();
  } finally {
    restored.placement.dispose();
  }
});

it('cancels charge on early retrieval or moonset, then starts fresh and releases pending tasks on removal', async () => {
  const { cycle } = moonWorld(true);
  const { placement, model } = await createMoonbase({});
  const rock = testItem({ itemId: 'moonrocknugget', count: 1 });
  configureMoonrockNugget(rock);
  components(model).repairable!.Repair(undefined, rock);
  scheduler.advance(1 / 30);
  const staff = testItem({ itemId: 'yellowstaff', count: 1 });
  const { trader, pickable } = components(model);
  const state = getMoonbaseState(model);
  trader!.AcceptGift(staff, () => true);
  scheduler.advance(1);
  expect(state.charge.peek()).toBe('charging_1');
  scheduler.advance(5);
  expect(pickable!.Pick(testPicker())).toBe(true);
  expect(state.timers.mooncharge.value.status).toBe('stopped');
  expect(state.charge.peek()).toBe('idle');
  expect((prefabInstance(model) as MoonbaseInstance).components.moonbeastspawner.started).toBe(false);
  trader!.AcceptGift(staff, () => true);
  scheduler.advance(1);
  expect(components(model).timer!.GetTimeLeft('mooncharge')).toBeCloseTo(MOONBASE_CHARGE_DURATION);
  scheduler.advance(19);
  expect(state.charge.peek()).toBe('charging_2');
  cycle.set('day');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(state.charge.peek()).toBe('idle');
  expect(findActionEntity(model)!.hasTag('intense')).toBe(false);
  expect(state.staff.peek()).toBe(staff);
  cycle.set('night');
  await new Promise(resolve => setTimeout(resolve, 0));
  scheduler.advance(10);
  expect(state.charge.peek()).toBe('charging_1');
  placement.dispose();
  expect(state.timers.mooncharge.value.status).toBe('stopped');
  scheduler.advance(200);
  cycle.set('day');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(staff.isRemoved).toBe(true);
  expect(placement.renderEntities).toEqual([]);
  rock.destroy();
});

it('persists paused named timers without ticking their snapshots and keeps expiry distinct from cancellation', () => {
  const done = vi.fn(),
    inst = {
      PushEvent: (name: string, data: unknown) => {
        if (name === 'timerdone') {
          done((data as { name: string }).name);
        }
      },
    };
  const timer = new Timer(inst, ['charge']);
  timer.StartTimer('charge', 10);
  scheduler.advance(3);
  timer.PauseTimer('charge');
  expect(timer.snapshot('charge').value).toEqual({ status: 'paused', remainingSeconds: 7 });
  scheduler.advance(100);
  expect(done).not.toHaveBeenCalled();
  const restored = new Timer(inst, ['charge']);
  restored.OnLoad(timer.OnSave());
  expect(restored.GetTimeLeft('charge')).toBe(7);
  restored.ResumeTimer('charge');
  scheduler.advance(7);
  expect(done).toHaveBeenCalledExactlyOnceWith('charge');
  restored.StopTimer('charge');
  expect(restored.snapshot('charge').value.status).toBe('expired');
  timer.StopTimer('charge');
  expect(timer.snapshot('charge').value.status).toBe('stopped');
  timer.dispose();
  restored.dispose();
});

it('walks to the moonbase through the player controller, cancels before consumption, and commits REPAIR and GIVE at their source times', async () => {
  const { placement, world, model } = await createMoonbase();
  const graph = wilsonPlayer(() => 0.8).sg;
  const inventory = createInventoryStore([]);
  inventory.add('moonrocknugget', 1);
  inventory.add('yellowstaff', 1);
  let manual = false;
  const use = activeItemUse(world, graph, inventory, () => manual);
  const target = findActionEntity(model)!,
    workable = (target.components ?? prefabInstance(model)!.components).workable!;
  try {
    expect(inventory.transfer(inventorySlotAddress(0), cursorSlotAddress(), 1)).toBe(true);
    // componentactions.lua USEITEM.repairer is a right-click action.
    expect(use.actions(target, true)).toEqual(['REPAIR']);
    expect(use.actions(target)).not.toContain('REPAIR');
    expect(use.useOn(target)).toBe(true);
    expect(use.walking).toBe(true);
    use.arrive();
    expect(graph.stateName).toBe('dolongaction');
    scheduler.advance(0.5);
    manual = true;
    use.controller.update();
    scheduler.advance(1);
    expect(inventory.GetActiveItem()?.prefab).toBe('moonrocknugget');
    expect(workable.GetWorkLeft()).toBe(4);
    manual = false;
    expect(use.useOn(target)).toBe(true);
    use.arrive();
    scheduler.advance(0.99);
    expect(inventory.GetActiveItem()).not.toBeNull();
    scheduler.advance(0.01);
    expect(inventory.GetActiveItem()).toBeNull();
    expect(workable.GetWorkLeft()).toBe(6);
    graph.finish();
    use.controller.update();
    // The trader's tag effect follows its Enable on the repaired moonbase.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(inventory.transfer(inventorySlotAddress(1), cursorSlotAddress(), 1)).toBe(true);
    const staff = inventory.GetActiveItem()!;
    expect(use.useOn(target)).toBe(true);
    use.arrive();
    expect(graph.stateName).toBe('give');
    scheduler.advance(12 / 30);
    expect(inventory.GetActiveItem()).toBe(staff);
    scheduler.advance(1 / 30);
    expect(inventory.GetActiveItem()).toBeNull();
    expect(getMoonbaseState(model).staff.peek()).toBe(staff);
  } finally {
    use.dispose();
    graph.dispose();
    placement.dispose();
    inventory.dispose();
  }
});

it('ends the beam, pulse and cold star clips on game time while their art never loads', () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>(() => {})),
  );
  class Moonbase extends PrefabInstance {
    readonly staffAnimState = new AnimState();
  }
  const owner = new Moonbase('moonbase', new SpriteState({ name: 'idle_full', billboard: true }));
  const blooms = () => owner.staffAnimState.json.value.bloom === true;
  const effects = new MoonbaseEffects(owner, new SpriteResources('/dst/data/anim'));
  const attached = (prefab: string) =>
    [...owner.sprite.fx.value.entries()].filter(([key]) => key.startsWith(`${prefab}:`)).map(([, fx]) => fx.sprite);
  const clip = (prefab: string) => attached(prefab)[0]?.sprite.value.clip.name;
  const advance = (frames: number) => scheduler.advance(frames * FRAMES);
  try {
    // staffcoldlightfx: appear (16 frames), then a random idle on its animover.
    expect(blooms()).toBe(false);
    effects.showCold();
    expect(blooms()).toBe(true);
    advance(15.5);
    expect(clip('staffcoldlightfx')).toBe('appear');
    advance(0.5);
    expect(['idle_loop', 'idle_loop2', 'idle_loop3']).toContain(clip('staffcoldlightfx'));

    // KillFX: lunar_*_pst (17 frames); its animover removes each beam.
    effects.start(1);
    expect(attached('positronbeam_back')).toHaveLength(1);
    effects.stop();
    expect(clip('positronbeam_back')).toBe('lunar_back_pst');
    advance(16.5);
    expect(attached('positronbeam_back')).toHaveLength(1);
    expect(attached('positronbeam_front')).toHaveLength(1);
    advance(0.5);
    expect(attached('positronbeam_back')).toHaveLength(0);
    expect(attached('positronbeam_front')).toHaveLength(0);

    // StopLight leaves the base blooming under its star; without one, StartLight and StopLight switch it.
    advance(9);
    expect(blooms()).toBe(true);
    effects.hideCold();
    expect(blooms()).toBe(false);
    effects.start(1);
    advance(2.5);
    expect(blooms()).toBe(false);
    advance(1);
    expect(blooms()).toBe(true);
    effects.stop();
    advance(8);
    expect(blooms()).toBe(true);
    advance(1.5);
    expect(blooms()).toBe(false);

    // FinishFX: lunar_full_pst (27 frames), removed GetCurrentAnimationLength() + 2 frames later.
    effects.start(3);
    effects.finish();
    expect(clip('positronpulse')).toBe('lunar_full_pst');
    advance(28.5);
    expect(attached('positronpulse')).toHaveLength(1);
    advance(0.5);
    expect(attached('positronpulse')).toHaveLength(0);
  } finally {
    effects.dispose();
  }
});
