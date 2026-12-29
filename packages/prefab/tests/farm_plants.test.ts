import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal, EventEmitter } from '@dontstarve-web/signals';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { FarmingManager } from '../../componets/src/farming_manager';
import { createBufferedAction } from '../../stategraphs/src/actionfns';
import { collectSceneActions } from '../../stategraphs/src/componentactions';
import { FarmPlantInstance, farmPlantPrefabs, type FarmPlantId } from '../src/farm_plants';
import { DOMESTICPLANTHERD_ID, herdPrefabs } from '../src/herds';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { NUTRIENTS_OVERLAY_ID, NUTRIENTS_OVERLAY_PREFABS } from '../src/nutrients_overlay';
import type { EntitySaveRecord } from '../src/saveRecord';
import { TILE_SIZE } from '../src/tile';
import { TurfMap, WORLD_TILES } from '../src/turfMap';
import { weighted_seed_table } from '../src/weed_defs';
import { weedPlantPrefabs, type WeedPlantInstance, type WeedWorld } from '../src/weed_plants';
import type { WorldEvents } from '../src/worldContext';
import { TheWorld } from '../src/TheWorld';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;

function setup(playerPosition = new THREE.Vector3()) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const content = bindTestWorld();
  content.cycle.set('day');
  const awake = createSignal(true);
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  // A plowed tile under the plants, with the farming_manager's nutrients and moisture.
  const turf = new TurfMap(20 * TILE_SIZE);
  TheWorld.BindMap(turf);
  const worldEvents = new EventEmitter<WorldEvents>();
  turf.onTerraform(data => worldEvents.emit('onterraform', data));
  const farming_manager = new FarmingManager({
    map: turf,
    farmingSoilTile: WORLD_TILES.FARMING_SOIL,
    tileSize: TILE_SIZE,
    worldEvents,
    state: { wetness: createSignal(0), preciptype: createSignal('none'), precipitationRate: createSignal(0) },
    GetTemperatureAtXZ: () => 20,
    spawnOverlay: position => NUTRIENTS_OVERLAY_PREFABS[NUTRIENTS_OVERLAY_ID].fn(position, undefined as never),
    worldsettingstimer: new WorldSettingsTimer({}),
    TheSim: prefabs,
    IsNearPlayer: () => false,
    spawnLordFruitFly: () => {
      throw new Error('No crop ripens near a player here');
    },
  });
  turf.plow(new THREE.Vector3(1, 0, 1));
  const spawnPrefab = (prefab: string, position: { x: number; y: number; z: number }) =>
    prefabs.has(prefab) ? prefabs.spawn(prefab, position as THREE.Vector3) : undefined;
  prefabs.register(herdPrefabs({ getWatchWorldContent: content.getWatchWorldContent, spawnPrefab }));
  prefabs.register(
    farmPlantPrefabs({
      getWatchWorldContent: content.getWatchWorldContent,
      farming_manager,
      worldEvents,
      spawnLoot: () => undefined,
      spawnPrefab,
      GetEntitiesOnTileAtPoint: position => prefabs.GetEntitiesOnTileAtPoint(position),
      weighted_seed_table,
    }),
  );
  prefabs.register(
    weedPlantPrefabs({
      getWatchWorldContent: content.getWatchWorldContent,
      farming_manager,
      worldEvents,
      spawnPrefab,
    } as unknown as WeedWorld),
  );
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.farmPlants);
  registry.registerPrefabs(PREFAB_DEFINITIONS.herds);
  return {
    awake,
    content,
    farming_manager,
    prefabs,
    registry,
    get: (id: string) => prefabs.get(id) as FarmPlantInstance,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      farming_manager.dispose();
      displays.dispose();
      content.unbind();
    },
  };
}
const record = (id: string, components: EntitySaveRecord['components'] = {}): EntitySaveRecord => ({
  id,
  transform: { position: [3, 0, -6], rotationY: 0 },
  components,
});
const grown = (stage: number, farmPlant: EntitySaveRecord['components']['farmPlant'] = {}) => ({
  growable: { stage, time: 300 },
  farmplantstress: {
    stress_points: 1,
    final_stress_state: 2 as const,
    stressors: {
      nutrients: false,
      moisture: true,
      killjoys: false,
      family: false,
      overcrowding: false,
      season: false,
      happiness: true,
    },
  },
  farmPlant: { scale: 0.9, ...farmPlant },
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('restores a stage with its loop, scale, tags, soil and stress, and grows again after the load', async () => {
  const world = setup();
  try {
    await world.registry.restoreAll({
      farm_plant_carrot: [record('full', grown(5))],
      farm_plant_onion: [record('rotten', grown(6, { is_oversized: true }))],
      farm_plant_randomseed: [
        record('seed', { growable: { stage: 1, time: 200 }, farmPlant: { identified_plant_type: 'farm_plant_corn' } }),
      ],
    } as never);
    const full = world.get('full'),
      rotten = world.get('rotten'),
      seed = world.get('seed');
    expect(clip(full)).toMatchObject({ name: 'crop_full', loop: true });
    expect(clip(rotten)).toMatchObject({ name: 'crop_rot_oversized', loop: true });
    expect(clip(seed)).toMatchObject({ name: 'sow_idle', loop: true });
    expect(full.scale.x).toBeCloseTo(0.9);
    expect(['pickable', 'fruitflyspawner', 'farm_plant_carrot'].every(tag => full.hasTag(tag))).toBe(true);
    expect([full.hasTag('planted_seed'), full.hasTag('tendable_farmplant')]).toEqual([false, false]);
    expect(['farm_plant_killjoy', 'pickable_harvest_str', 'pickable'].every(tag => rotten.hasTag(tag))).toBe(true);
    expect([seed.hasTag('planted_seed'), seed.hasTag('israndomseed')]).toEqual([true, false]);
    expect(full.components.farmplantstress.GetFinalStressState()).toBe(2);
    full.components.lootdropper.GenerateLoot();
    expect(full.components.lootdropper.loot).toEqual(['carrot', 'carrot_seeds', 'carrot_seeds']);
    // OnLoadPostPass pauses the growth; OnIsDark a frame later resumes it by day.
    expect(full.components.growable.IsGrowing()).toBe(false);
    scheduler.advance(0);
    expect(full.components.growable.IsGrowing()).toBe(true);
    await prefabDisplay(full.transform.model)!.artLoaded();
    const requested = vi.mocked(fetch).mock.calls.map(([url]) => String(url).split('/').at(-1));
    expect(requested).toEqual(expect.arrayContaining(['farm_plant_carrot.zip', 'farm_soil.zip']));
  } finally {
    world.dispose();
  }
});

it('keeps a clip, soil and scale through tile sleep', async () => {
  const world = setup();
  try {
    await world.registry.restoreAll({ farm_plant_tomato: [record('sleeper', grown(3))] } as never);
    const plant = world.get('sleeper');
    await prefabDisplay(plant.transform.model)!.artLoaded();
    const { appearance } = plant.sprite.sprite.value;
    world.awake.set(false);
    await settle();
    expect(plant.status.value).toBe('asleep');
    world.awake.set(true);
    await settle();
    await prefabDisplay(plant.transform.model)!.artLoaded();
    expect(clip(plant)).toMatchObject({ name: 'crop_small', loop: true });
    expect(plant.sprite.sprite.value.appearance).toEqual(appearance);
    expect(plant.scale.x).toBeCloseTo(0.9);
  } finally {
    world.dispose();
  }
});

it('grows by day, stops in the dark, joins a herd and rots into the next sprout', () => {
  const world = setup();
  try {
    const plant = world.prefabs.spawn('farm_plant_carrot', new THREE.Vector3()) as FarmPlantInstance;
    const { growable } = plant.components;
    plant.setPosition(1, 0, 1);
    const point = plant.getPosition();
    world.farming_manager.SetTileNutrients(0, 0, 40, 40, 40);
    world.farming_manager.AddSoilMoistureAtPoint(point, 5);
    scheduler.advance(0);
    expect(growable.IsGrowing()).toBe(true);
    world.content.cycle.set('night');
    expect(growable.IsGrowing()).toBe(false);
    scheduler.advance(400);
    expect(growable.stage).toBe(1);
    // herdmember.lua makes a domesticplantherd for a plant without one.
    expect([...world.prefabs.instances(DOMESTICPLANTHERD_ID)]).toHaveLength(1);
    world.content.cycle.set('day');
    scheduler.advance(400);
    expect(growable.stage).toBeGreaterThan(1);
    // An untended carrot alone: at most 720 * 2 seconds to full, and 1920 before it rots.
    for (let i = 0; i < 40 && growable.stage < 6; i++) {
      scheduler.advance(120);
    }
    // A carrot takes 4 of the first nutrient a checkpoint, and drinks the soil dry.
    expect(world.farming_manager.GetTileNutrients(0, 0)[0]).toBeLessThan(40);
    expect(world.farming_manager.IsSoilMoistAtPoint(point)).toBe(false);
    expect([growable.stage, plant.no_oversized, plant.hasTag('farm_plant_killjoy')]).toEqual([6, true, true]);
    growable.DoGrowth();
    expect([growable.stage, plant.components.pickable, plant.AnimState.IsCurrentAnimation('rot_to_sprout')]).toEqual([
      2,
      undefined,
      true,
    ]);
  } finally {
    world.dispose();
  }
});

it('tends a plant once through INTERACT_WITH, not while it smolders or for a mime', () => {
  const world = setup();
  const doer = testPlayer();
  try {
    const plant = world.prefabs.spawn('farm_plant_carrot', new THREE.Vector3()) as FarmPlantInstance;
    const actions = () => collectSceneActions(plant as never, doer as never, false);
    expect(actions()).toContain('INTERACT_WITH');
    doer.addTag('mime');
    expect(actions()).not.toContain('INTERACT_WITH');
    doer.removeTag('mime');
    plant.addTag('smolder');
    expect(actions()).not.toContain('INTERACT_WITH');
    plant.removeTag('smolder');
    const tend = () => createBufferedAction('INTERACT_WITH', { doer, target: plant } as never).do();
    expect(tend()).toBe(true);
    expect(plant.components.farmplantstress.stressors.happiness).toBe(false);
    expect(actions()).not.toContain('INTERACT_WITH');
    expect(tend()).toBe(false);
  } finally {
    doer.remove();
    world.dispose();
  }
});

it('keeps c_spawn plants through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    inventory = createPickupInventory();
  let second: ReturnType<typeof setup> | undefined;
  try {
    const ids: FarmPlantId[] = ['farm_plant_randomseed', 'farm_plant_durian', 'farm_plant_corn'];
    for (const id of ids) {
      expect(
        (await executeDebugCommand(`c_spawn("${id}")`, inventory, prefab => first.registry.spawn(prefab))).ok,
      ).toBe(true);
    }
    expect((await executeDebugCommand('c_give("farm_plant_corn")', inventory)).ok).toBe(false);
    const [seed, durian, corn] = ids.map(id => [...first.prefabs.instances(id)][0] as FarmPlantInstance);
    // A seed may turn out a weed (Lua 135-136), and is saved as one.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    seed!.BeIdentified!(undefined);
    random.mockRestore();
    expect(seed!._identified_plant_type).toBe('weed_forgetmelots');
    durian!.force_oversized = true;
    for (let i = 0; i < 4; i++) {
      durian!.components.growable.DoGrowth();
    }
    // Past herdmember.lua's first search, so the herd and its location are saved too.
    scheduler.advance(9);
    corn!.magic_growth_delay = 2;
    corn!.components.growable.DoMagicGrowth();
    const before = first.registry.exportRecords();
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities;
    expect(saved.farm_plant_durian![0]!.components.knownlocations).toBeDefined();
    for (const id of ids) {
      expect(saved[id]).toEqual(before[id]);
    }
    expect(saved.farm_plant_durian![0]).toMatchObject({
      id: durian!.entityId,
      transform: { position: [3, 0, -6] },
      components: { growable: { stage: 5 }, farmPlant: { is_oversized: true } },
    });
    second = setup();
    await second.registry.restoreAll(Object.fromEntries(ids.map(id => [id, saved[id]!])) as never);
    expect(second.get(durian!.entityId!).sprite.currentAnimation).toBe('crop_oversized');
    expect(second.get(corn!.entityId!).hasTag('magicgrowth')).toBe(true);
    expect(second.get(seed!.entityId!)._identified_plant_type).toBe(seed!._identified_plant_type);
    const after = second.registry.exportRecords();
    for (const id of ids) {
      expect(after[id]).toEqual(saved[id]);
    }
    // A herd of this size is past the other herds' 12.
    const herd = { herd: { members: Array.from({ length: 36 }, (_, i) => `member${i}`) } };
    expect(PREFAB_DEFINITIONS.herds.parseComponents(herd, 'x', { prefab: 'domesticplantherd' } as never)).toEqual(herd);
    // An unknown field is refused.
    expect(() =>
      PREFAB_DEFINITIONS.farmPlants.parseComponents({ farmPlant: { bogus: true } }, 'x', {
        prefab: 'farm_plant_corn',
      } as never),
    ).toThrow();
  } finally {
    first.dispose();
    second?.dispose();
    inventory.dispose();
  }
});

it('turns a magically grown unknown seed into a weed, which goes on growing', () => {
  const world = setup();
  try {
    const seed = world.prefabs.spawn('farm_plant_randomseed', new THREE.Vector3(1, 0, 1)) as FarmPlantInstance;
    // Under FARM_PLANT_RANDOMSEED_WEED_CHANCE.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(seed.components.growable.DoMagicGrowth()).toBe(true);
    expect(seed.isRemoved).toBe(true);
    const [weed] = [...world.prefabs.instances('weed_forgetmelots')] as WeedPlantInstance[];
    expect(weed).toBe(seed.grew_into);
    expect([weed!.components.growable.stage, weed!.hasTag('magicgrowth')]).toEqual([1, true]);
    scheduler.advance(3.1);
    expect(weed!.components.growable.stage).toBe(2);
  } finally {
    world.dispose();
  }
});
