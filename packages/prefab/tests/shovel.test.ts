import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { createPlayerEquipper } from '../../../tests/fixtures/playerEquipFixture';
import { advancePlayer, facePlayer } from '../../../tests/fixtures/playerVisual';
import { playerDoer } from '../../../tests/fixtures/playerDoer';
import { AnimState } from '../../animation/src/animState';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configureShovelEntity, shovelVisual } from '../src/shovel';
import { declaredSymbol, overrideArchives } from '../../../tests/fixtures/animStateFixture';
import { PlayerController } from '../../stategraphs/src/playercontroller';
import { Locomotor } from '../src/locomotor';
import { WORLD_SCALE } from '../src/tile';
import { workTargets } from '../../../tests/fixtures/workTargets';
import { farmFixture } from '../../../tests/fixtures/farmFixture';
import { TurfMap } from '../src/turfMap';
import { playerInst, createPlayer, type PlayerInstance } from '../../../tests/fixtures/playerVisual';
import { GroundItemAssets, GROUND_ITEM_DEFINITIONS } from '../src/groundItems';
import { createGroundItemVisual } from '../../../tests/fixtures/groundItemVisual';
import type { WorldContext } from '../src/worldContext';
import { inventoryItemMaxStack } from '../../inventory/src/slots';
import { PlaySound } from '../src/sound';
import { createEquipmentExistenceState } from '../../signals/src';
import { testItem } from '../../../tests/fixtures/testInventory';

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

function setup(
  player = new THREE.Group(),
  random = () => 0.9,
  spawnLoot?: (itemId: string, position: THREE.Vector3) => void,
) {
  const world = {
    scene: new THREE.Scene(),
    player,
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
  } as unknown as WorldContext;
  const turf = new TurfMap(96);
  const farm = farmFixture(world.scene, turf, { random });
  if (spawnLoot) {
    mockItemSpawner(spawnLoot);
  }
  return { farm, turf, world };
}
function advance(animation: PlayerInstance, frames: number) {
  for (let i = 0; i < frames; i++) {
    advancePlayer(animation, 1 / 30);
  }
}

it('loads original ground and separate equipped art, visible skins and hidden equipped symbols', async () => {
  const assets = new GroundItemAssets();
  try {
    const regular = await createGroundItemVisual('shovel', 'shovel_feathered');
    const gold = await createGroundItemVisual('goldenshovel');
    for (const sprite of [regular, gold]) {
      expect((sprite.model.children[0].children[0].children[0] as THREE.Mesh).geometry.drawRange.count).toBeGreaterThan(
        0,
      );
      sprite.dispose();
    }
    expect(GROUND_ITEM_DEFINITIONS.shovel).toMatchObject({
      bank: 'shovel',
      animation: 'idle',
      atlas: 'images/inventoryimages.xml',
    });
    expect(GROUND_ITEM_DEFINITIONS.goldenshovel).toMatchObject({
      bank: 'goldenshovel',
      animation: 'idle',
      atlas: 'images/inventoryimages.xml',
    });
    expect(inventoryItemMaxStack('goldenshovel')).toBe(1);
    const anim = new AnimState();
    const owner = { AnimState: anim, PushEvent() {} };
    const equip = (prefab: string, skinId?: string) => shovelVisual({ id: prefab, prefab, skinId }).onequip(owner);
    equip('shovel');
    expect(overrideArchives(anim, 'swap_object')).toEqual(['swap_shovel.zip']);
    equip('goldenshovel');
    expect(overrideArchives(anim, 'swap_object')).toEqual(['swap_goldenshovel.zip']);
    equip('shovel', 'shovel_feathered');
    const frames = (await declaredSymbol(anim, assets, 'swap_object'))!;
    expect(frames).toHaveLength(1);
    expect(frames[0].materials[0].name).toBe('ground:shovel_feathered');
    equip('goldenshovel', 'goldenshovel_invisible');
    expect(await declaredSymbol(anim, assets, 'swap_object')).toHaveLength(0);
  } finally {
    assets.dispose();
  }
});

it('removes one debris with source loot while preserving soil, terrain, other debris and restored state', async () => {
  const random = vi.fn(() => 0.9);
  const loot = vi.fn();
  const { farm, turf } = setup(undefined, random, loot);
  const point = new THREE.Vector3(3, 0, 3);
  try {
    turf.plow(point);
    farm.spawn('farm_soil_debris', point, { farmDebris: { animation: 'f2' } }, 'garbage');
    // farm_soil_debris.lua: workable DIG with one work.
    const [target] = workTargets('DIG');
    expect(target.id).toBe('garbage');
    farm.spawn('farm_soil', new THREE.Vector3(8, 0, 3), { farmSoil: { broken: false } }, 'hole');
    farm.spawn('farm_soil_debris', new THREE.Vector3(8, 0, 8), { farmDebris: { animation: 'f4' } }, 'other');
    random.mockReturnValueOnce(0.1).mockReturnValueOnce(0.99);
    const tiles = turf.exportTiles(),
      preserved = farm.decor().filter(({ record }) => record.id !== target.id);
    expect(target.work()).toBe(true);
    expect(target.work()).toBe(false);
    expect(loot).toHaveBeenCalledExactlyOnceWith('goldnugget', point);
    expect(turf.exportTiles()).toEqual(tiles);
    expect(farm.decor()).toEqual(preserved);
    farm.dispose();
    const restored = setup();
    try {
      restored.turf.plow(point);
      for (const { prefabId, record } of preserved) {
        restored.farm.spawn(prefabId, new THREE.Vector3(...record.transform.position), record.components, record.id);
      }
      expect(restored.farm.decor()).toEqual(preserved);
      expect(workTargets('DIG').map(({ id }) => id)).toEqual(['other']);
    } finally {
      restored.farm.dispose();
    }
  } finally {
    farm.dispose();
  }
});

it('walks into reach, commits DIG at shovel_loop frame 15, and preserves cancelled or unequipped targets', async () => {
  const player = await createPlayer('/dst/data/anim');
  player.position.set(0, 0, 15);
  const animation = playerInst(player);
  const animationEquipper = createPlayerEquipper(animation);
  await animationEquipper.equip('goldenshovel');
  expect(PlaySound).toHaveBeenCalledWith('dontstarve/wilson/equip_item_gold');
  const { world, farm, turf } = setup(player);
  const point = new THREE.Vector3(3, 0, 3);
  turf.plow(point);
  farm.spawn('farm_soil_debris', point, { farmDebris: { animation: 'f1' } }, 'target');
  const equipped = createEquipmentExistenceState('HANDS');
  const tool = testItem({ itemId: 'goldenshovel', count: 1 });
  configureShovelEntity(tool);
  equipped.set({ itemId: 'goldenshovel', EQUIPSLOTS: 'HANDS', entity: tool });
  const locomotor = new Locomotor(
    { position: player.position, velocity: new THREE.Vector3() },
    { physicsRadius: 0.5 * WORLD_SCALE },
  );
  const controller = new PlayerController(world, animation.sg, locomotor, equipped, playerDoer(player));
  const dig = () =>
    controller.DoAction(
      controller.createAction({ action: 'DIG', target: workTargets('DIG')[0].entity, invobject: tool })!,
    );
  try {
    expect(dig()).toBe(true);
    expect(locomotor.destination).toBeDefined();
    player.position.set(3, 0, 4.5);
    locomotor.update(16, 1 / 30);
    while (animation.sg.stateName === 'dig_start') {
      advancePlayer(animation, 1 / 30);
    }
    advance(animation, 14);
    expect(farm.decor()).toHaveLength(1);
    expect(tool.components.finiteuses.remaining).toBeUndefined();
    facePlayer(animation, 'side', true);
    advancePlayer(animation, 1 / 30);
    expect(farm.decor()).toEqual([]);
    expect(tool.components.finiteuses.remaining).toBe(24.75);
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/wilson/dig', undefined);
    advance(animation, 60);
    farm.spawn('farm_soil_debris', point, { farmDebris: { animation: 'f3' } }, 'preserved');
    const preserved = farm.decor();
    expect(dig()).toBe(true);
    controller.cancel();
    advance(animation, 60);
    expect(farm.decor()).toEqual(preserved);
    expect(tool.components.finiteuses.remaining).toBe(24.75);
    expect(dig()).toBe(true);
    equipped.set(null);
    await animationEquipper.equip(null);
    advance(animation, 60);
    expect(farm.decor()).toEqual(preserved);
    expect(tool.components.finiteuses.remaining).toBe(24.75);
  } finally {
    controller.dispose();
    farm.dispose();
    tool.remove();
  }
});
