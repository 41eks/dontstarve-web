import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { pickupDoer } from '../../../tests/fixtures/playerDoer';
import { advancePlayer } from '../../../tests/fixtures/playerVisual';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { farmFixture } from '../../../tests/fixtures/farmFixture';
import { FOOD_EFFECTS, PERISHABLE_FOODS } from '../src/food';
import { inventoryUse } from '../../../tests/fixtures/inventoryUseFixture';
import { playerInst, createPlayer } from '../../../tests/fixtures/playerVisual';
import { GroundItemAssets, GROUND_ITEM_DEFINITIONS } from '../src/groundItems';
import { createGroundItemVisual } from '../../../tests/fixtures/groundItemVisual';
import { TurfMap } from '../src/turfMap';
import type { WorldContext } from '../src/worldContext';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { inventorySlotAddress } from '@dontstarve-web/inventory';
import { PlaySound } from '../src/sound';
import { createBufferedAction } from '../../stategraphs/src/actionfns';
import { collectUseItemActions } from '../../stategraphs/src/componentactions';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, isPlaying: () => true })),
}));
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function farmSetup(player = withEntity(new THREE.Group(), 'wilson')) {
  const world = {
    scene: new THREE.Scene(),
    player,
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
  } as unknown as WorldContext;
  const turf = new TurfMap(96);
  const farm = farmFixture(world.scene, turf);
  return { farm, turf, world };
}

it('renders the original ground seed pose and commits quick eating once at frame 12, preserving other stats', async () => {
  const assets = new GroundItemAssets();
  const sprite = await createGroundItemVisual('seeds');
  expect(GROUND_ITEM_DEFINITIONS.seeds).toMatchObject({
    atlas: 'images/inventoryimages.xml',
    bank: 'seeds',
    animationArchive: 'seeds.zip',
    animation: 'idle',
    skinArchives: {},
  });
  const mesh = sprite.model.children[0].children[0].children[0] as THREE.Mesh;
  expect(mesh.geometry.drawRange.count).toBeGreaterThan(0);
  sprite.dispose();
  assets.dispose();
  const player = await createPlayer('/dst/data/anim');
  const animation = playerInst(player);
  animation.SetPersistData({
    health: { health: 150, maxhealth: animation.stats.health.maxhealth },
    hunger: { hunger: 105 },
    sanity: { current: 35, sane: true, mode: 0 },
  });
  const { farm, world } = farmSetup(player);
  const instance = playerInst(player),
    store = createPickupInventory();
  // The player's hunger burns on the game clock its graph shares; paused, only eating moves it.
  instance.stats.hunger.Pause();
  const seeds = inventoryUse(world, animation.sg, testPlayer({ entity: instance, inventory: store }));
  inventoryItemWorld(store);
  store.add('seeds', 2);
  const slot = inventorySlotAddress(0),
    source = store.getEntity(slot)!;
  const stats = () => ({
    hunger: instance.stats.hunger.current,
    health: instance.stats.health.currenthealth,
    sanity: instance.stats.sanity.current,
  });
  try {
    expect(await seeds.use(source)).toBe(true);
    for (let frame = 0; frame < 11; frame++) {
      advancePlayer(animation, 1 / 30);
    }
    expect(store.get(slot)?.count).toBe(2);
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/wilson/eat', undefined);
    advancePlayer(animation, 1 / 30);
    expect(store.get(slot)?.count).toBe(1);
    expect(stats()).toEqual({ hunger: 109.6875, health: 150, sanity: 35 });
    for (let frame = 0; frame < 40; frame++) {
      advancePlayer(animation, 1 / 30);
    }
    expect(store.get(slot)?.count).toBe(1);
    expect(animation.sg.stateName).toBe('idle');
    await seeds.use(source);
    advancePlayer(animation, 0.1);
    seeds.cancel();
    advancePlayer(animation, 1);
    expect(store.get(slot)?.count).toBe(1);
    expect(stats().hunger).toBe(109.6875);
    expect(seeds.use(source)).toBe(true);
    seeds.cancel();
    advancePlayer(animation, 1);
    expect(store.get(slot)?.count).toBe(1);
  } finally {
    seeds.dispose();
    store.dispose();
    farm.dispose();
  }
});

it('excludes broken soil and soil still being plowed from USEITEM actions', () => {
  const { farm, turf } = farmSetup(),
    inventory = createPickupInventory();
  const seeds = inventory.entities.create({ itemId: 'seeds', count: 1 });
  inventory.configureItem(seeds);
  const doer = testPlayer({ inventory });
  try {
    const position = new THREE.Vector3(3, 0, 3);
    turf.plow(position);
    // Broken soil, and soil loaded with the plow still drilling it (OnLoadPostPass's SetPlowing).
    farm.spawn('farm_soil', position, { farmSoil: { broken: true } }, 'broken');
    farm.load([
      {
        prefab: 'farm_soil',
        position,
        id: 'working',
        components: { farmSoil: { broken: false, plowId: 'plow' } },
      },
      {
        prefab: 'farm_plow',
        position: new THREE.Vector3(9, 0, 9),
        id: 'plow',
        components: { farmPlow: { phase: 'drill_loop', remainingSeconds: 5, deployItem: null } },
      },
    ]);
    for (const id of ['broken', 'working']) {
      const soil = farm.prefabs.get(id)!;
      expect(soil.hasTag('NOCLICK')).toBe(true);
      expect(collectUseItemActions(seeds, doer, soil, false)).toEqual([]);
    }
  } finally {
    farm.dispose();
    inventory.dispose();
  }
});

it('renders veggie ground art and plants split bank/build veggie seeds, preserving them through save restore', async () => {
  const assets = new GroundItemAssets();
  expect(GROUND_ITEM_DEFINITIONS.carrot_seeds).toMatchObject({
    icon: 'carrot_seeds.tex',
    atlas: 'images/inventoryimages.xml',
    bank: 'farm_plant_seeds',
    animationArchive: 'farm_plant_seeds.zip',
    animation: 'carrot',
  });
  expect(GROUND_ITEM_DEFINITIONS.tomato.icon).toBe('quagmire_tomato.tex');
  expect(GROUND_ITEM_DEFINITIONS.kelp_dried).toMatchObject({ bank: 'meat_rack_food_tot', animation: 'dried_kelp' });
  for (const id of ['carrot_seeds', 'kelp_dried', 'tomato_cooked']) {
    const sprite = await createGroundItemVisual(id);
    expect((sprite.model.children[0].children[0].children[0] as THREE.Mesh).geometry.drawRange.count).toBeGreaterThan(
      0,
    );
    sprite.dispose();
  }
  assets.dispose();
  expect(FOOD_EFFECTS.carrot_seeds).toEqual({ health: 0.5, hunger: 9.375, sanity: 0 });
  expect(FOOD_EFFECTS.pepper).toEqual({ health: -20, hunger: 9.375, sanity: -15 });
  expect(FOOD_EFFECTS.watermelon_cooked.sanity).toBe(7.5);
  expect(PERISHABLE_FOODS.carrot).toEqual({ perishTime: 4800, replacement: 'spoiled_food' });
  const { farm, turf, world } = farmSetup();
  const inventory = createPickupInventory(),
    doer = pickupDoer(world.player, inventory);
  try {
    for (const [index, [seed, plant]] of [
      ['carrot_seeds', 'farm_plant_carrot'],
      ['corn_seeds', 'farm_plant_corn'],
    ].entries()) {
      const position = new THREE.Vector3(3 + index * 8, 0, 3);
      const soil = farm.spawn('farm_soil', position, { farmSoil: { broken: false } }, `soil${index}`)!;
      turf.plow(position);
      inventory.add(seed, 1);
      expect(
        createBufferedAction('PLANTSOIL', {
          doer,
          target: soil,
          invobject: inventory.getEntity(inventorySlotAddress(0))!,
        }).do(),
      ).toBe(true);
      expect(farm.plants()[index]).toMatchObject({
        prefabId: plant,
        record: { transform: { position: position.toArray() }, components: {} },
      });
    }
    expect(farm.decor()).toEqual([]);
    const saved = farm.plants();
    const restore = farmSetup();
    try {
      for (const { prefabId, record } of saved) {
        const seed = restore.farm.spawn(
          prefabId,
          new THREE.Vector3(...record.transform.position),
          record.components,
          record.id,
        );
        expect(seed.sprite.currentAnimation).toBe('crop_seed');
      }
      expect(restore.farm.plants()).toEqual(saved);
    } finally {
      restore.farm.dispose();
    }
  } finally {
    farm.dispose();
    inventory.dispose();
  }
});
