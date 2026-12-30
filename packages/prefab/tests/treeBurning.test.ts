import { mockDropLoot, mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { TheSim } from '../src/TheSim';
import { collectEquippedItemActions } from '../../stategraphs/src/componentactions';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { prefabInstance } from '../src/prefabInstance';
import { findActionEntity } from '../src/actionEntity';
import { prefabInstance as lookupPrefabInstance } from '../src/prefabInstance';
import * as THREE from 'three';
import { displayLights } from '../../display/src/displaySprites';
import { createTestArea, useTestTileMap } from '../../../tests/fixtures/tileMapFixture';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { evergreenPrefabs } from '../src/evergreens';
import { deciduousPrefabs } from '../src/deciduoustrees';
import { moonTreePrefabs, type MoonTreeInstance } from '../src/moontree';
import { treeWorld } from '../../../tests/fixtures/treeManagerFixture';
import { flowerPrefabs } from '../src/flower';
import { PrefabDisplayGroup } from '../../display/src';
import { FireFxHost } from '../src/treeFire';
import { prefabManager } from '../../../tests/fixtures/prefabManagerFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { Lighter } from '../../componets/src/lighter';
import {
  performLightAction,
  performToolWork,
  type ComponentActionEntity,
  type ComponentActionTarget,
} from '../../stategraphs/src/componentactions';
import { createSignal, type SeasonState } from '@dontstarve-web/signals';
import { TheWorld } from '../src/TheWorld';

useTestTileMap();
let area: ReturnType<typeof createTestArea>;
beforeEach(async () => {
  area = createTestArea();
  await area.ready;
});
afterEach(() => area.dispose());

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {} })),
}));
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach(stop => stop());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A torch-like tool: only its lighter component matters to the LIGHT action. */
function torch(): ComponentActionEntity {
  const tags = new Set<string>();
  const inst: ComponentActionEntity = {
    prefab: 'torch',
    isRemoved: false,
    components: {},
    hasTag: tag => tags.has(tag),
    addTag: tag => {
      tags.add(tag);
    },
    removeTag: tag => {
      tags.delete(tag);
    },
  };
  inst.components.lighter = new Lighter(inst);
  return inst;
}
const doer = (): ComponentActionEntity => ({
  prefab: 'wilson',
  isRemoved: false,
  components: {},
  hasTag: () => false,
  addTag() {},
  removeTag() {},
});
const light = (target: ComponentActionTarget) => {
  const tool = torch();
  expect(collectEquippedItemActions(tool, undefined, target, true)).toEqual(['LIGHT']);
  return performLightAction(tool, target, doer());
};
/** Presentation effects (fire art) run on the signal queue, after the synchronous domain change. */
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
/**
 * The fires burning in `scene`: the fire effects its entities declare. fire.lua only plays clips, so each is drawn from
 * the fire's shared frames, with no model of its own in the scene.
 */
const fires = (scene: THREE.Object3D) => {
  let count = 0;
  scene.traverse(child => {
    const instance = lookupPrefabInstance(child);
    if (instance?.transform.model === child) {
      count += [...instance.sprite.fx.value.keys()].filter(key => key.startsWith('fire:')).length;
    }
  });
  return count;
};
/** The lights the renderer reads at `model`. */
const lightsAt = (model: THREE.Object3D) =>
  [...displayLights()].filter(listed => listed.model === model).map(({ light }) => light);

async function evergreens(random = () => 0.5) {
  const world = treeWorld(area.query, world => evergreenPrefabs(world, random), {});
  const ashSpawned = vi.fn();
  cleanups.push(TheWorld.ListenForEvent('spawnAsh', ashSpawned));
  await area.visit(new THREE.Vector3());
  return { ...world, ashSpawned };
}

it('lights an evergreen with a torch, burns it for 45 seconds, then leaves one charcoal chop and survives save/load', async () => {
  const s = await evergreens();
  try {
    const tree = s.prefabs.spawn('evergreen_normal', new THREE.Vector3(3, 0, 0));
    const icon = lookupPrefabInstance(tree.transform.model)!.minimap;
    expect(icon).toMatchObject({ icon: 'evergreen.png', priority: -1 });
    const model = tree.transform.model,
      target = findActionEntity(model)!;
    expect(light(target)).toBe(true);
    await flush();
    expect(fires(s.scene)).toBe(1);
    expect(target.hasTag('fire')).toBe(true);
    expect(target.hasTag('canlight')).toBe(false);
    // SetFXLevel(5): fire.lua's fifth level draws level4, and firefx_light, parented to the tree, is listed at the tree.
    expect([...tree.sprite.fx.value.values()][0].sprite.sprite.value.clip.name).toBe('level4');
    expect(lightsAt(model).map(light => light.falloff)).toEqual([0.2]);
    scheduler.advance(44);
    expect(target.hasTag('burnt')).toBe(false);
    // A burning tree is saved as burnt, without a growth timer.
    expect(s.records()[0].components).toEqual({ evergreen: { burnt: true }, growable: { stage: 2 } });
    scheduler.advance(1);
    await flush();
    expect(fires(s.scene)).toBe(0);
    expect(lightsAt(model)).toEqual([]);
    expect(target.hasTag('burnt')).toBe(true);
    expect(prefabInstance(model)!.sprite.currentAnimation).toBe('burnt_normal');
    expect(icon.icon).toBe('evergreen_burnt.png');
    // burnt_changes follow .5 seconds later: no burnable, shelter or growth, and a single chop.
    expect(target.components.burnable).toBeDefined();
    scheduler.advance(0.5);
    expect(target.components.burnable).toBeUndefined();
    expect(target.components.propagator).toBeUndefined();
    expect(target.hasTag('shelter')).toBe(false);
    expect(target.hasTag('canlight')).toBe(false);
    expect(target.components.workable!.GetWorkLeft()).toBe(1);
    const record = s.records()[0];
    expect(record.components).toEqual({
      evergreen: { burnt: true },
      growable: { stage: 2 },
      evergreenTimer: { timers: { decay: { timeleft: 14399.5, initial_time: 14400, paused: false } } },
    });
    // onpineconetask runs once, ten seconds after burning; the 10% pinecone does not drop at random()=.5.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    scheduler.advance(10);
    random.mockRestore();
    expect(s.dropLoot).not.toHaveBeenCalled();
    expect(s.records()[0].components.evergreen).toEqual({ burnt: true, burntcone: true });

    const restored = await evergreens();
    mockDropLoot(s.dropLoot);
    try {
      const reloaded = restored.prefabs.spawn('evergreen', new THREE.Vector3(3, 0, 0), record);
      expect(prefabInstance(reloaded.transform.model)!.sprite.currentAnimation).toBe('burnt_normal');
      expect(findActionEntity(reloaded.transform.model)!.components.burnable).toBeUndefined();
      expect(restored.records()[0]).toEqual(record);
    } finally {
      restored.dispose();
    }
    TheSim.BindEnts(s.prefabs);

    expect(performToolWork('CHOP', target, testPlayer())).toBe(true);
    expect(s.dropLoot).toHaveBeenCalledWith([{ itemId: 'charcoal', count: 1 }], tree.position);
    expect(prefabInstance(model)!.sprite.currentAnimation).toBe('chop_burnt_normal');
    expect(performToolWork('CHOP', target, testPlayer())).toBe(false);
    for (let i = 0; i < 60; i++) {
      s.displays.update(1 / 30);
    }
    expect(s.records()).toEqual([]);
  } finally {
    s.dispose();
  }
});

it('burns an evergreen stump to ash and removes it, and finishes a burning tree as burnt when it unloads', async () => {
  const s = await evergreens();
  try {
    const stumpTree = s.prefabs.spawn('evergreen_short', new THREE.Vector3(2, 0, 0));
    const stump = findActionEntity(stumpTree.transform.model)!;
    expect(performToolWork('CHOP', stump, testPlayer())).toBe(true);
    expect(stump.components.workable!.WorkedBy(testPlayer(), 4)).toBe(true);
    expect(stump.hasTag('stump')).toBe(true);
    expect(light(stump)).toBe(true);
    await flush();
    expect(fires(s.scene)).toBe(1);
    // The save of a burning stump is still the stump.
    expect(s.records()[0].components.evergreen).toEqual({ stump: true });
    scheduler.advance(10);
    await flush();
    expect(s.ashSpawned).toHaveBeenCalledWith(new THREE.Vector3(2, 0, 0));
    expect(s.records()).toEqual([]);
    expect(stump.isRemoved).toBe(true);
    expect(fires(s.scene)).toBe(0);

    const tree = s.prefabs.spawn('evergreen_tall', new THREE.Vector3(4, 0, 0));
    const target = findActionEntity(tree.transform.model)!;
    expect(light(target)).toBe(true);
    await flush();
    await area.visit(new THREE.Vector3(500, 0, 0));
    await flush(); // OnEntitySleep
    expect(fires(s.scene)).toBe(0);
    expect(s.records()[0].components).toEqual({
      evergreen: { burnt: true },
      growable: { stage: 3 },
      evergreenTimer: { timers: { decay: { timeleft: 14400, initial_time: 14400, paused: false } } },
    });
    await area.visit(new THREE.Vector3());
    expect(prefabInstance(tree.transform.model)!.sprite.currentAnimation).toBe('burnt_tall');
  } finally {
    s.dispose();
  }
});

it('burns a deciduous tree, keeps its season-independent burnt save, and drops charcoal when chopped', async () => {
  const season = createSignal<SeasonState>({ season: 'summer', progress: 0.5 });
  const s = treeWorld(area.query, world => deciduousPrefabs(world, () => 0.5), {
    season,
    secondsUntilNextDay: (now: number) => 480 - (now % 480),
  });
  const { scene, dropLoot } = s;
  await area.visit(new THREE.Vector3());
  try {
    const tree = s.prefabs.spawn('deciduoustree_normal', new THREE.Vector3(3, 0, 0));
    const target = findActionEntity(tree.transform.model)!;
    expect(light(target)).toBe(true);
    await flush();
    expect(fires(scene)).toBe(1);
    scheduler.advance(45.5);
    await flush();
    expect(fires(scene)).toBe(0);
    expect(prefabInstance(tree.transform.model)!.sprite.currentAnimation).toBe('burnt_normal');
    expect(target.hasTag('shelter')).toBe(false);
    expect(target.hasTag('cattoyairborne')).toBe(false);
    const { components } = s.records()[0];
    expect(components.deciduoustree!.burnt).toBe(true);
    expect(components.deciduoustree!.stump).toBeUndefined();
    expect(components.growable).toEqual({ stage: 2 });
    season.set({ season: 'autumn', progress: 0.5 });
    await flush(); // leaves no longer change on a burnt tree
    expect(s.records()[0].components.deciduoustree!.leaf_state).toBe(components.deciduoustree!.leaf_state);
    expect(performToolWork('CHOP', target, testPlayer())).toBe(true);
    expect(dropLoot).toHaveBeenCalledWith([{ itemId: 'charcoal', count: 1 }], tree.position);
  } finally {
    s.dispose();
  }
});

it('burns a moon tree for its size-scaled time and keeps burnt state through unloading, save and chopping', async () => {
  const s = treeWorld(area.query, world => moonTreePrefabs(world, () => 0.5), {});
  const { scene, dropLoot } = s;
  await area.visit(new THREE.Vector3());
  try {
    const tree = s.prefabs.spawn('moon_tree_tall', new THREE.Vector3(3, 0, 0));
    const target = findActionEntity(tree.transform.model)!;
    expect(light(target)).toBe(true);
    await flush();
    expect(fires(scene)).toBe(1);
    scheduler.advance(67);
    expect(target.hasTag('burnt')).toBe(false); // TREE_BURN_TIME * 1.5
    scheduler.advance(1);
    expect(prefabInstance(tree.transform.model)!.sprite.currentAnimation).toBe('burnt_tall');
    scheduler.advance(0.5);
    expect(target.components.burnable).toBeUndefined();
    expect(target.components.workable!.GetWorkLeft()).toBe(1);
    expect((tree as MoonTreeInstance).GetPersistData()).toEqual({
      moonTree: { size: 'tall', burnt: true },
      growable: { stage: 3 },
      moonTreeTimer: { timers: { decay: { timeleft: 14399, initial_time: 14400, paused: false } } },
    });
    expect(lookupPrefabInstance(tree.transform.model)!.minimap.icon).toBe('moon_tree_burnt.png');
    await area.visit(new THREE.Vector3(500, 0, 0));
    await area.visit(new THREE.Vector3());
    expect(prefabInstance(tree.transform.model)!.sprite.currentAnimation).toBe('burnt_tall');
    // lootdropper.lua GenerateLoot: a burnt inst adds charcoal when math.random() < .4.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect(performToolWork('CHOP', findActionEntity(tree.transform.model)!, {})).toBe(true);
    random.mockRestore();
    expect(dropLoot).toHaveBeenCalledWith([{ itemId: 'charcoal', count: 1 }], tree.position);
    for (let i = 0; i < 60; i++) {
      s.displays.update(1 / 30);
    }
    expect(s.records()).toEqual([]);
  } finally {
    s.dispose();
  }
});

it('burns a planted flower to ash, leaving it out of the save while it burns', async () => {
  const scene = new THREE.Scene(),
    spawnGroundItem = vi.fn();
  mockItemSpawner(spawnGroundItem);
  const displays = new PrefabDisplayGroup(scene),
    fire = FireFxHost.create('/dst/data/anim');
  const flowers = prefabManager(displays, '/dst/data/anim', { fire }, flowerPrefabs);
  try {
    const instance = flowers.spawn('planted_flower', new THREE.Vector3(3, 0, 4));
    const model = instance.transform.model,
      target = findActionEntity(model)!;
    const saved = flowers.exportRecords();
    expect(instance.persists).toBe(true);
    expect(light(target)).toBe(true);
    await flush();
    expect(instance.persists).toBe(false);
    expect(fires(scene)).toBe(1);
    expect(flowers.exportRecords()).toEqual([]);
    target.components.burnable!.Extinguish();
    expect(instance.persists).toBe(true);
    expect(flowers.exportRecords()).toEqual(saved);
    scheduler.advance(10);
    expect(spawnGroundItem).not.toHaveBeenCalled();
    expect(light(target)).toBe(true);
    expect(instance.persists).toBe(false);
    scheduler.advance(10);
    await flush();
    displays.update(0);
    expect(spawnGroundItem).toHaveBeenCalledExactlyOnceWith('ash', instance.position);
    expect(fires(scene)).toBe(0);
    expect(model.parent).toBeNull();
    expect(target.isRemoved).toBe(true);
    expect(flowers.exportRecords()).toEqual([]);
  } finally {
    flowers.dispose();
    displays.dispose();
    fire.dispose();
  }
});
