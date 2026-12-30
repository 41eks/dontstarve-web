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
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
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
  expect(performRummageAction(findActionEntity(model)!, world.player)).toBe(true);
  expect(changed).toHaveBeenLastCalledWith({ buildId: 'cookpot', model, isOpen: true });
  const container = prefabInstance(model)!.components.container;
  expect(placement.performContainerAction(model, 'COOK', world.player)).toBe(false);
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
  expect(placement.performContainerAction(model, 'COOK', world.player)).toBe(true);
  expect(container!.IsEmpty()).toBe(true);
  expect(changed).toHaveBeenLastCalledWith({ buildId: 'cookpot', model, isOpen: false });
  expect(animation.currentAnimation).toBe('cooking_loop');
  expect(placement.performContainerAction(model, 'COOK', world.player)).toBe(true);
  placement.update(3);
  const saved = placement.exportRecords()[0].record;
  // stewer.lua OnSave: the product and the time left to cook.
  expect(saved.components.stewer).toEqual({
    product: 'beefalofeed',
    remainingtime: BEEFALO_FEED_COOK_TIME - 3,
    ingredient_prefabs: ['twigs', 'red_cap', 'red_cap', 'red_cap'],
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
  const receiver = { giveItem: vi.fn(() => true) };
  expect(prefabInstance(full)!.components.stewer!.Harvest(receiver)).toBe(true);
  expect(receiver.giveItem).toHaveBeenCalledWith('beefalofeed', 1, new THREE.Vector3(...saved.transform.position));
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
  expect(deserializeSave(json, SAVE_CATALOG).world.entities.cookpot.map(({ components }) => components.stewer)).toEqual(
    [
      { product: 'kabobs', remainingtime: 5 },
      { product: 'kabobs', done: true },
    ],
  );
  inventory.dispose();
});
