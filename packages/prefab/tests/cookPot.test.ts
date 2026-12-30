import { findActionEntity } from '../src/actionEntity';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { BEEFALO_FEED_COOK_TIME, cookPotState } from '../src/cook_pot';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import type { WorldContext } from '../src/worldContext';
import { findImage, loadBuild, smallHash } from '../../animation/src/animationAssets';
import { prefabInstance, type PrefabInstance } from '../src/prefabInstance';
import { reskinEntity, reskinTargetOf } from '../src/reskin_tool';
import { performRummageAction } from '../../stategraphs/src/rummage';
import { sceneActions } from '../../../tests/fixtures/sceneActions';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { scheduler } from '../../signals/src';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { testItem, testRestoreItem } from '../../../tests/fixtures/testInventory';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('cooks with source food layers, resumes saved progress and preserves the product through reskinning', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = url.slice(url.indexOf('/dst/data/') + '/dst/data/'.length);
      return new Response(await readFile(new URL(`../../../public/dst/data/${path}`, import.meta.url)));
    }),
  );
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: vi.fn(), style: {} }),
    body: { appendChild: vi.fn() },
  });
  const canvas = new EventTarget();
  const world = {
    scene: new THREE.Scene(),
    player: new THREE.Object3D(),
    ground: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    renderer: { domElement: canvas },
    restoreItem: testRestoreItem,
  } as unknown as WorldContext;
  const changed = vi.fn();
  const placement = managedBuildings(world, { onInteraction: changed });
  const model = await placement.spawnFromSave('cookpot', {
    id: 'pot:feed',
    transform: { position: [1, 0, 2], rotationY: 0 },
    skinname: 'cookpot_candy',
    components: { building: {} },
  });
  const animation = prefabInstance<PrefabInstance>(model)!.sprite;
  const cook = Object.assign(testPlayer({ position: prefabInstance(model)!.position }), { userid: 'KU_cook' });
  expect(performRummageAction(findActionEntity(model)!, cook)).toBe(true);
  expect(changed).toHaveBeenLastCalledWith({ buildId: 'cookpot', model, isOpen: true });
  const container = prefabInstance(model)!.components.container;
  expect(placement.performContainerAction(model, 'COOK', cook)).toBe(false);
  expect(cookPotState(model)).toBeUndefined();
  expect(animation.currentAnimation).toBe('cooking_pre_loop');
  container!.LoadSnapshot(
    {
      slots: ['twigs', 'red_cap', 'red_cap', 'red_cap'].map((itemId, index) => ({
        slotKey: String(index),
        item: { itemId, count: 1 },
      })),
    },
    testItem,
  );
  expect(placement.performContainerAction(model, 'COOK', cook)).toBe(true);
  expect(container!.IsEmpty()).toBe(true);
  expect(changed).toHaveBeenLastCalledWith({ buildId: 'cookpot', model, isOpen: false });
  expect(animation.currentAnimation).toBe('cooking_loop');
  expect(placement.performContainerAction(model, 'COOK', cook)).toBe(true);
  placement.update(3);
  const saved = placement.exportRecords()[0].record;
  // stewer.lua OnSave: the product and the time left to cook.
  expect(saved.components.stewer).toEqual({
    product: 'beefalofeed',
    // The test items have no perish time, which GetPercent answers as 0.
    product_spoilage: 0.5,
    remainingtime: BEEFALO_FEED_COOK_TIME - 3,
    ingredient_prefabs: ['twigs', 'red_cap', 'red_cap', 'red_cap'],
    chef_id: 'KU_cook',
  });
  placement.dispose();

  const restoredPlacement = managedBuildings(world, { onInteraction: changed });
  const restored = await restoredPlacement.spawnFromSave('cookpot', saved);
  const restoredAnimation = prefabInstance<PrefabInstance>(restored)!.sprite;
  const restoredStewer = prefabInstance(restored)!.components.stewer;
  const skinSignal = restoredAnimation.skinId;
  expect(restoredAnimation.currentAnimation).toBe('cooking_loop');
  // The display loads the pot's art; one-shot clips play out once it is drawn.
  await vi.waitFor(() => expect(prefabInstance(restored)!.sprite.loaded).toBe(true));
  restoredPlacement.update(1);
  expect(reskinEntity(reskinTargetOf(prefabInstance(restored))!)).toBe(true);
  expect(skinSignal.value).toBe('cookpot_cauldron');
  expect(prefabInstance(restored)!.components.stewer).toBe(restoredStewer);
  expect(cookPotState(restored)?.remainingSeconds).toBeCloseTo(BEEFALO_FEED_COOK_TIME - 4);
  expect(prefabInstance(restored)!.sprite.currentAnimation).toBe('cooking_loop');
  restoredPlacement.update(BEEFALO_FEED_COOK_TIME);
  expect(prefabInstance(restored)!.sprite.currentAnimation).toBe('cooking_pst');
  for (let i = 0; i < 30; i++) {
    restoredPlacement.update(0.1);
  }
  expect(prefabInstance(restored)!.sprite.currentAnimation).toBe('idle_full');
  expect(cookPotState(restored)).toMatchObject({ product: 'beefalofeed', phase: 'done', remainingSeconds: 0 });
  // A finished pot cannot be opened, so RUMMAGE is not offered (stewer.lua sets canbeopened false).
  expect(sceneActions(restored)).not.toContain('RUMMAGE');
  const food = await loadBuild('cook_pot_food11.zip', '/dst/data/anim');
  const foodImage = findImage(food.build, smallHash('beefalofeed'), 0)!;
  expect(foodImage).toBeDefined();
  const drawsAtlas = (model: THREE.Object3D, pixels: Uint8Array) => {
    const mesh = model.children[0].children[0].children[0] as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.MeshBasicMaterial[]
    >;
    return (
      mesh.geometry.drawRange.count > 0 &&
      mesh.geometry.groups.some(
        ({ materialIndex }) => (mesh.material[materialIndex!].map!.image as { data: Uint8Array }).data === pixels,
      )
    );
  };
  // The display loads the food build the AnimState names and redraws the pot with it.
  await vi.waitFor(() => expect(drawsAtlas(restored, food.atlases[0].pixels!)).toBe(true));
  const fullRecord = restoredPlacement.exportRecords()[0].record;
  expect(fullRecord.id).toBe(saved.id);
  expect(fullRecord.transform).toEqual(saved.transform);
  expect(fullRecord.skinname).toBe('cookpot_cauldron');
  const full = await restoredPlacement.spawnFromSave('cookpot', fullRecord);
  expect(prefabInstance(full)!.sprite.currentAnimation).toBe('idle_full');
  const high = await restoredPlacement.spawnFromSave('cookpot', {
    id: 'pot:kabobs',
    transform: { position: [4, 0, 2], rotationY: 0 },
    components: { building: {}, stewer: { product: 'kabobs', done: true } },
  });
  const ordinaryFood = await loadBuild('cook_pot_food.zip', '/dst/data/anim');
  expect(findImage(ordinaryFood.build, smallHash('kabobs'), 0)).toBeDefined();
  await vi.waitFor(() => expect(drawsAtlas(high, ordinaryFood.atlases[0].pixels!)).toBe(true));
  // SetProductSymbol: kabobs fills the pot high; the food comes from the recipe's build and symbol.
  const declared = prefabInstance(high)!.sprite.sprite.value.appearance.get('anim-state')!;
  if (declared.kind !== 'anim-state') {
    throw new Error('Missing the pot AnimState');
  }
  const product = declared.state.value;
  expect(product.overrides.get(smallHash('swap_cooked'))?.sources).toEqual([
    { archive: 'cook_pot_food.zip', symbol: smallHash('kabobs') },
  ]);
  expect([...product.shownLayers!]).toEqual([smallHash('swap_high')]);
  expect([...product.hiddenLayers].sort()).toEqual([smallHash('swap_mid'), smallHash('swap_low')].sort());
  const receiver = testPlayer();
  const give = vi.spyOn(receiver.components.inventory, 'GiveItem').mockReturnValue(true);
  const food_item = testItem({ itemId: 'beefalofeed', count: 1 });
  mockItemSpawner(() => food_item);
  expect(prefabInstance(full)!.components.stewer!.Harvest(receiver)).toBe(true);
  expect(give).toHaveBeenCalledExactlyOnceWith(food_item, new THREE.Vector3(...saved.transform.position));
  expect(prefabInstance(full)!.sprite.currentAnimation).toBe('idle_empty');
  const emptyRecord = restoredPlacement
    .exportRecords()
    .find(({ record }) => record.id === fullRecord.id && !record.components.stewer?.product)!.record;
  expect(emptyRecord.skinname).toBe('cookpot_cauldron');
  expect(emptyRecord.transform).toEqual(saved.transform);
  const empty = await restoredPlacement.spawnFromSave('cookpot', emptyRecord);
  expect(prefabInstance(empty)!.components.container!.canbeopened).toBe(true);
  expect(prefabInstance(empty)!.listTags()).not.toContain('donecooking');
  expect(prefabInstance(empty)!.sprite.currentAnimation).toBe('idle_empty');
  restoredPlacement.dispose();
});

it('reads the earlier { phase, remainingSeconds } stewer save as stewer.lua OnSave data', () => {
  const inventory = createPickupInventory();
  const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
  const pot = (id: string, stewer: object) => ({
    id,
    transform: { position: [1, 0, 2], rotationY: 0 },
    components: { building: {}, stewer },
  });
  const json = serializeSave(
    template,
    {
      entities: {
        cookpot: [
          pot('pot:cooking', { product: 'kabobs', phase: 'cooking', remainingSeconds: 5 }),
          pot('pot:done', { product: 'kabobs', phase: 'done', remainingSeconds: 0 }),
        ],
      } as never,
      inventory: inventory.exportSaved(),
      elapsedSeconds: 0,
      playerTransform: { position: [0, 0, 0], rotationY: 0 },
    },
    SAVE_CATALOG,
  );
  // Kabobs cooking in such a save are as fresh as they come.
  expect(deserializeSave(json, SAVE_CATALOG).world.entities.cookpot.map(({ components }) => components.stewer)).toEqual(
    [
      { product: 'kabobs', remainingtime: 5, product_spoilage: 1 },
      { product: 'kabobs', done: true },
    ],
  );
  inventory.dispose();
});

it('keeps a spawned pot, what it cooks and how fresh that is through c_save, and is no item', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const inventory = createPickupInventory();
  inventoryItemWorld(inventory);
  const world = {
    scene: new THREE.Scene(),
    player: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    restoreItem: testRestoreItem,
  } as unknown as WorldContext;
  const placement = managedBuildings(world);
  const spawn = async (id: string) => {
    if (id !== 'cookpot') {
      return false;
    }
    await placement.spawn(id, 'cookpot_candy');
    return true;
  };
  expect((await executeDebugCommand('c_spawn("cookpot")', inventory, spawn)).ok).toBe(true);
  expect((await executeDebugCommand('c_give("cookpot")', inventory)).ok).toBe(false);
  const [pot] = placement.prefabs.instances('cookpot');
  const cook = Object.assign(testPlayer({ position: pot.position }), { userid: 'KU_cook' });
  for (const itemId of ['meat', 'carrot', 'carrot', 'carrot']) {
    expect(pot.components.container!.GiveItem(testItem({ itemId, count: 1 }))).toBe(true);
  }
  pot.components.stewer!.StartCooking(cook);
  const save = async () => {
    let json = '';
    const result = await executeDebugCommand('c_save()', inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: { cookpot: placement.exportRecords().map(({ record }) => structuredClone(record)) } as never,
          inventory: inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(result.ok).toBe(true);
    return json;
  };
  const cooking = await save();
  scheduler.advance(100);
  const done = await save();
  const position = pot.position.toArray();
  const [{ record: spawned }] = placement.exportRecords();
  placement.dispose();

  for (const [json, clip, loop] of [
    [cooking, 'cooking_loop', true],
    [done, 'idle_full', false],
  ] as const) {
    const [record] = deserializeSave(json, SAVE_CATALOG).world.entities.cookpot;
    const buildings = managedBuildings(world);
    const inst = prefabInstance(buildings.spawnFromSave('cookpot', record))!;
    expect([inst.position.toArray(), inst.skinId]).toEqual([position, 'cookpot_candy']);
    expect(buildings.exportRecords()[0].record.id).toBe(spawned.id);
    const { clip: playing } = inst.sprite.sprite.value;
    expect([playing?.name, playing?.loop ?? false]).toEqual([clip, loop]);
    expect(inst.light.json.value !== undefined).toBe(loop);
    expect(inst.components.stewer!.OnSave()).toEqual({
      ...record.components.stewer,
      // The clock starts over; the difference to it rounds.
      remainingtime: expect.closeTo(record.components.stewer!.remainingtime!, 6),
    });
    expect(inst.components.stewer!.OnSave()).toMatchObject({ product: 'meatballs', chef_id: 'KU_cook' });
    buildings.dispose();
  }
  const invalid = (stewer: object) => {
    const save = JSON.parse(done);
    Object.assign(save.world.entities.cookpot[0].components.stewer, stewer);
    return () => deserializeSave(JSON.stringify(save), SAVE_CATALOG);
  };
  expect(invalid({})).not.toThrow();
  expect(invalid({ product_spoilage: 1.5 })).toThrow('product_spoilage');
  expect(invalid({ product: 'carrot' })).toThrow('unknown cooking product');
  expect(invalid({ freshness: 1 })).toThrow('freshness');
  inventory.dispose();
});
