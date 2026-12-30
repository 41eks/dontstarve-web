import { TheSim } from '../src/TheSim';
import { testPicker } from '../../../tests/fixtures/pickerFixture';
import { wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { prefabDisplays } from '../../../tests/fixtures/prefabManagerFixture';
import { plantManager } from '../../../tests/fixtures/plantManagerFixture';
import { prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import type { PrefabDisplay } from '@dontstarve-web/display';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { monkeytailPrefabs, MONKEYTAIL_REGROW_TIME } from '../src/monkeytail';
import { createDeployMap } from '../src/deployMap';
import { deployActor, landTurf } from './deployActor';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { inventorySlotAddress, cursorSlotAddress } from '../../inventory/src';
import { createSignal } from '../../signals/src';
import { activeItemUse } from '../../../tests/fixtures/inventoryUseFixture';
import { performToolWork } from '../../stategraphs/src/componentactions';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { loadSavedInventory } from '../../../src/save/inventoryState';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { bindTestWorld, drawn, plantInstance } from '../../../tests/fixtures/worldContentFixture';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { prefabInstance } from '../src/prefabInstance';
import { workTargets } from '../../../tests/fixtures/workTargets';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true })),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('window', new EventTarget());
  const inventory = createInventoryStore([]),
    scene = new THREE.Scene(),
    player = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(),
    renderer = { domElement: new EventTarget() } as THREE.WebGLRenderer;
  const ground = new ItemWorldFixture(scene, camera, renderer, inventory, '/dst/data/anim', player);
  const { season, bind } = bindTestWorld();
  const rain = createSignal<'none' | 'rain' | 'snow'>('none');
  let temperature = 20;
  const monkeytails = plantManager(monkeytailPrefabs, scene, {
    rain,
    getLocalTemperature: () => temperature,
    spawnGroundItem: (definition, position, options) => ground.spawnGroundItem(definition, position, options),
  });
  const registry = new EntityRegistry([], undefined, () => player.position);
  registry.register(PREFAB_DEFINITIONS.monkeytails, {
    restore: (_, record) => drawn(monkeytails.restore('monkeytail', record).transform.model),
    debugSpawn: (_, position) => drawn(monkeytails.spawn('monkeytail', position.clone()).transform.model),
    exportRecords: () => monkeytails.exportRecords(),
    dispose: () => monkeytails.dispose(),
  });
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    ground.registration(() => 'dug:command'),
  );
  const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
  const save = () =>
    serializeSave(
      template,
      {
        entities: { monkeytail: monkeytails.exportRecords().map(({ record }) => record), ...ground.exportEntities() },
        inventory: inventory.exportSaved(),
        elapsedSeconds: scheduler.now,
        playerTransform: { position: player.position.toArray() as [number, number, number], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
  const advance = (seconds: number) => {
    scheduler.advance(seconds);
    prefabDisplays(monkeytails).update(seconds);
  };
  return {
    inventory,
    scene,
    player,
    ground,
    monkeytails,
    registry,
    season,
    bind,
    rain,
    save,
    advance,
    setTemperature: (value: number) => {
      temperature = value;
    },
    world: {
      scene,
      player,
      camera,
      renderer,
      ground: new THREE.Group(),
      cameraFacing: createSignal(8),
      cameraHeading: createSignal(45),
    },
    dispose: () => {
      registry.dispose();
      inventory.dispose();
    },
  };
}

function actor() {
  const graph = wilsonPlayer(() => 1).sg;
  const animation = { stategraph: graph };
  return { graph, animation };
}

it('spawns wild monkeytail, picks reeds, pauses in winter and reloads its discrete regrowth task', async () => {
  const s = setup(),
    restored = setup();
  s.bind();
  try {
    s.player.position.set(3, 0, 6);
    expect((await executeDebugCommand('c_spawn("monkeytail")', s.inventory, id => s.registry.spawn(id))).ok).toBe(true);
    const model = workTargets('DIG', s.scene)[0].model,
      pickable = plantInstance(model).components.pickable;
    expect(plantInstance(model).sprite.currentAnimation).toBe('idle');
    expect(prefabInstance(model)!.listTags()).toContain('silviculture');
    expect(prefabInstance(model)!.listTags()).not.toContain('renewable');
    expect(plantInstance(model).deploySmartRadius).toBe(1.5);
    const cycles = pickable.cycles_left;
    expect(cycles).toBeGreaterThanOrEqual(5);
    expect(cycles).toBeLessThanOrEqual(7);
    const doer = testPicker(s.inventory);
    expect(pickable.Pick(doer)).toBe(true);
    expect(s.inventory.count('cutreeds')).toBe(1);
    expect(pickable.cycles_left).toBe(cycles);
    expect(plantInstance(model).sprite.currentAnimation).toBe('picking');
    const waiting = pickable.task.snapshot.value;
    s.advance(400);
    expect(pickable.task.snapshot.value).toBe(waiting);
    s.season.set({ season: 'winter', progress: 0 });
    expect(pickable.task.snapshot.value).toEqual({ status: 'paused', remainingSeconds: 1040 });
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', s.inventory, undefined, () => {
          json = s.save();
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG),
      record = saved.world.entities.monkeytail[0];
    restored.bind();
    restored.season.set({ season: 'winter', progress: 0 });
    await drawn(restored.monkeytails.restore('monkeytail', record).transform.model);
    loadSavedInventory(restored.inventory, saved, SAVE_CATALOG.recipes);
    expect(restored.monkeytails.exportRecords().map(({ record }) => record)).toEqual([record]);
    expect(restored.inventory.exportState()).toEqual(s.inventory.exportState());
    s.bind();
    s.advance(1000);
    expect(pickable.canbepicked).toBe(false);
    s.season.set({ season: 'spring', progress: 0 });
    expect(pickable.task.remainingSeconds).toBe(780);
    s.advance(780);
    expect(pickable.canbepicked).toBe(true);
    expect(plantInstance(model).sprite.currentAnimation).toBe('grow');
    for (let frame = 0; frame < 90; frame++) {
      s.advance(1 / 30);
    }
    expect(plantInstance(model).sprite.currentAnimation).toBe('idle');
    // A native mature plant has no transplanted-cycle limit.
    for (let i = 0; i < cycles! + 1; i++) {
      expect(pickable.Pick(doer)).toBe(true);
      s.advance(1080);
    }
    expect(pickable.cycles_left).toBe(cycles);
  } finally {
    s.dispose();
    restored.dispose();
  }
});

it('plants cursor-held roots and fertilizes at frame six, preserves cancellation and saves exhausted transplanted plants', async () => {
  const s = setup(),
    restored = setup(),
    a = actor();
  let deployment: ReturnType<typeof deployActor> | undefined, fertilizing: ReturnType<typeof activeItemUse> | undefined;
  TheSim.BindEnts(s.monkeytails);
  try {
    // The ground-art fixture must not obstruct the cursor-held plant's deployment point.
    s.player.position.set(30, 0, 30);
    expect(
      (
        await executeDebugCommand(
          'c_give("dug_monkeytail",2);c_give("poop",2);c_spawn("dug_monkeytail")',
          s.inventory,
          id => s.registry.spawn(id),
        )
      ).ok,
    ).toBe(true);
    expect(s.inventory.getItemSpec('dug_monkeytail').maxStack).toBe(10);
    expect(s.inventory.getItemSpec('dug_monkeytail').atlas).toBe('images/inventoryimages2.xml');
    let groundMesh!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial[]>;
    await (prefabDisplay(s.ground.reskinTargets[0].transform.model) as PrefabDisplay).artLoaded();
    s.ground.reskinTargets[0].transform.model.traverse(object => {
      if (object instanceof THREE.Mesh) {
        groundMesh ??= object as typeof groundMesh;
      }
    });
    expect(groundMesh.material.some(material => material.name === 'sprite:reeds_monkeytails')).toBe(true);
    expect(groundMesh.geometry.drawRange.count).toBeGreaterThan(0);
    s.player.position.set(0, 0, 0);
    expect(s.inventory.transfer(inventorySlotAddress(0), cursorSlotAddress(), 2)).toBe(true);
    const spawnPrefab = vi.fn((_prefab: string, position: THREE.Vector3) =>
      s.monkeytails.spawn('monkeytail', position),
    );
    mockSpawnPrefab(spawnPrefab);
    deployment = deployActor(
      s.world as never,
      s.inventory,
      createDeployMap({
        turf: landTurf({ canDeployPlantAtPoint: (point: THREE.Vector3) => point.x >= 0 }),
        ents: s.monkeytails,
      }),
      a.graph,
    );
    expect(deployment.canDeploy(new THREE.Vector3(-1, 0, 0))).toBe(false);
    expect(deployment.deploy(new THREE.Vector3(2, 0, 0))).toBe(true);
    scheduler.advance(5 / 30);
    deployment.controller.cancel();
    scheduler.advance(1);
    expect(spawnPrefab).not.toHaveBeenCalled();
    expect(s.inventory.get(cursorSlotAddress())?.count).toBe(2);
    expect(s.monkeytails.exportRecords().map(({ record }) => record)).toEqual([]);
    expect(deployment.deploy(new THREE.Vector3(2, 0, 0))).toBe(true);
    scheduler.advance(5 / 30);
    expect(s.inventory.get(cursorSlotAddress())?.count).toBe(2);
    scheduler.advance(1 / 30);
    expect(s.inventory.get(cursorSlotAddress())?.count).toBe(1);
    const target = workTargets('DIG', s.scene)[0],
      pickable = plantInstance(target.model).components.pickable;
    expect(pickable.OnSave()).toMatchObject({ picked: true, transplanted: true, cyclesLeft: 0 });
    expect(pickable.task.snapshot.value).toEqual({ status: 'stopped' });
    expect(plantInstance(target.model).sprite.currentAnimation).toBe('idle_dead');
    expect(deployment.canDeploy(new THREE.Vector3(4, 0, 0))).toBe(false);
    expect(deployment.canDeploy(new THREE.Vector3(5, 0, 0))).toBe(true);
    scheduler.advance(1);
    expect(s.inventory.transfer(cursorSlotAddress(), inventorySlotAddress(0), 1)).toBe(true);
    expect(s.inventory.transfer(inventorySlotAddress(1), cursorSlotAddress(), 2)).toBe(true);
    fertilizing = activeItemUse(s.world, a.animation.stategraph, s.inventory);
    expect(fertilizing.actions(target.entity!)).toEqual(['FERTILIZE']);
    expect(fertilizing.useOn(target.entity!)).toBe(true);
    fertilizing.arrive();
    scheduler.advance(5 / 30);
    fertilizing.controller.cancel();
    scheduler.advance(1);
    expect(pickable.IsBarren()).toBe(true);
    expect(s.inventory.count('poop')).toBe(2);
    expect(fertilizing.useOn(target.entity!)).toBe(true);
    fertilizing.arrive();
    scheduler.advance(6 / 30);
    expect(s.inventory.count('poop')).toBe(1);
    expect(pickable.IsBarren()).toBe(false);
    expect(pickable.task.remainingSeconds).toBe(MONKEYTAIL_REGROW_TIME);
    s.advance(MONKEYTAIL_REGROW_TIME);
    const cycles = pickable.cycles_left;
    for (let i = 0; i < cycles!; i++) {
      expect(pickable.Pick(testPicker(s.inventory))).toBe(true);
      if (i < cycles! - 1) {
        s.advance(MONKEYTAIL_REGROW_TIME);
      }
    }
    expect(pickable.IsBarren()).toBe(true);
    expect(pickable.task.remainingSeconds).toBeUndefined();
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', s.inventory, undefined, () => {
          json = s.save();
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    TheSim.BindEnts(restored.monkeytails);
    loadSavedInventory(restored.inventory, saved, SAVE_CATALOG.recipes);
    for (const record of saved.world.entities.monkeytail) {
      await drawn(restored.monkeytails.restore('monkeytail', record).transform.model);
    }
    restored.ground.restoreEntities(saved.world.entities);
    expect(restored.monkeytails.exportRecords().map(({ record }) => record)).toEqual(
      s.monkeytails.exportRecords().map(({ record }) => record),
    );
    expect(restored.ground.exportEntities()).toEqual(s.ground.exportEntities());
    expect(restored.inventory.exportState()).toEqual(s.inventory.exportState());
    expect(restored.inventory.get(cursorSlotAddress())?.itemId).toBe('poop');
    expect(plantInstance(workTargets('DIG', restored.scene)[0].model).sprite.currentAnimation).toBe('idle_dead');
  } finally {
    deployment?.controller.dispose();
    fertilizing?.dispose();
    a.graph.cancelAction();
    s.dispose();
    restored.dispose();
  }
});

it('withers in heat, reloads its recovery delay, regrows after rain and digs the Lua-specific loot', async () => {
  const s = setup(),
    restored = setup();
  try {
    const model = await drawn(s.monkeytails.spawn('monkeytail', new THREE.Vector3(3, 0, 6)).transform.model);
    const pickable = plantInstance(model).components.pickable,
      witherable = plantInstance(model).components.witherable;
    s.setTemperature(100);
    s.advance(60);
    expect(witherable!.IsWithered()).toBe(true);
    expect(pickable.IsBarren()).toBe(true);
    expect(plantInstance(model).sprite.currentAnimation).toBe('full_to_dead');
    const saved = deserializeSave(s.save(), SAVE_CATALOG),
      record = saved.world.entities.monkeytail[0];
    await drawn(restored.monkeytails.restore('monkeytail', record).transform.model);
    expect(restored.monkeytails.exportRecords().map(({ record }) => record)).toEqual([record]);
    s.rain.set('rain');
    await new Promise(resolve => setTimeout(resolve, 0));
    s.advance(60);
    expect(witherable!.IsWithered()).toBe(false);
    expect(pickable.IsBarren()).toBe(false);
    expect(pickable.task.remainingSeconds).toBeGreaterThan(0);
    s.advance(MONKEYTAIL_REGROW_TIME);
    expect(pickable.canbepicked).toBe(true);
    const mature = workTargets('DIG', s.scene)[0];
    expect(performToolWork('DIG', mature.entity!, testPlayer())).toBe(true);
    expect(s.ground.groundStacks().map(stack => stack.itemId)).toEqual(['cutreeds', 'dug_monkeytail']);
    const dead = await drawn(s.monkeytails.spawn('monkeytail', new THREE.Vector3(80, 0, 6)).transform.model);
    plantInstance(dead).components.witherable!.ForceWither();
    expect(performToolWork('DIG', workTargets('DIG', s.scene)[0].entity!, {})).toBe(true);
    expect(s.ground.groundStacks().map(stack => stack.itemId)).toEqual(['cutreeds', 'dug_monkeytail', 'cutreeds']);
    s.advance(2000);
    expect(s.monkeytails.exportRecords().map(({ record }) => record)).toEqual([]);
    expect(witherable!.state.timer.value).toEqual({ status: 'stopped' });
  } finally {
    s.dispose();
    restored.dispose();
  }
});
