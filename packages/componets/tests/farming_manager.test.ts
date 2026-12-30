import { setAllPlayers } from '../../../tests/fixtures/mockAllPlayers';
import { TheSim, type EntityQuery } from '../../prefab/src/TheSim';
import { createSignal, scheduler } from '@dontstarve-web/signals';
import { SpriteState } from '@dontstarve-web/display';
import { Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { addComponent } from '../../prefab/src/components';
import {
  NutrientsOverlayInstance,
  NUTRIENTS_OVERLAY_ID,
  NUTRIENTS_OVERLAY_PREFABS,
} from '../../prefab/src/nutrients_overlay';
import { PrefabInstance, type PrefabComponents } from '../../prefab/src/prefabInstance';
import { TILE_SIZE } from '../../prefab/src/tile';
import { TurfMap, WORLD_TILES, type TurfTileSave } from '../../prefab/src/turfMap';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { FarmingManager, LORDFRUITFLY_TIMERNAME, type FarmingManagerSaveData } from '../src/farming_manager';
import { WorldSettingsTimer } from '../src/worldsettingstimer';
import { dstUnitsToWorld } from '../../animation/src/units';
import { LORDFRUITFLY_CONFIG } from '../../prefab/src/generated/lordfruitfly.schema';
import { FarmSoilDrinker } from '../src/farmsoildrinker';
import { TheWorld } from '../../prefab/src/TheWorld';

type Plant = PrefabInstance & {
  readonly components: PrefabComponents & { farmsoildrinker?: FarmSoilDrinker<Plant> };
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach(stop => stop());
  vi.restoreAllMocks();
});

const at = (col: number, row: number) => new Vector3((col + 0.5) * TILE_SIZE, 0, (row + 0.5) * TILE_SIZE);

type Timer = WorldSettingsTimer<typeof LORDFRUITFLY_TIMERNAME>;
function world(saved?: {
  tiles: TurfTileSave[];
  farming: FarmingManagerSaveData;
  timers?: ReturnType<Timer['OnSave']>;
}) {
  const turf = new TurfMap(20 * TILE_SIZE, saved?.tiles, WORLD_TILES.DIRT as never);
  turf.onTerraform(data => TheWorld.PushEvent('onterraform', data));
  const wetness = createSignal(0);
  const preciptype = createSignal<string>('none');
  const precipitationRate = createSignal(0);
  const climate = { temperature: 0 };
  const overlays: NutrientsOverlayInstance[] = [];
  const worldsettingstimer: Timer = TheWorld.AddComponent('worldsettingstimer', new WorldSettingsTimer({}));
  const spawners: PrefabInstance[] = [];
  const lord = { setPosition: vi.fn(), physics: { Teleport: vi.fn() }, sg: { goToState: vi.fn() } };
  const spawnLordFruitFly = vi.fn(() => lord);
  const near = { lord: false };
  // The player stands on the crop it is asked about.
  const player = new PrefabInstance('wilson', new SpriteState({ name: '', none: true }));
  setAllPlayers(player);
  const ents: EntityQuery = {
    FindEntities: (x, y, z, radius) =>
      spawners.filter(e => e.getPosition().distanceTo(new Vector3(x, y, z)) <= radius) as never,
    FindFirstEntityWithTag: () => (near.lord ? spawners[0] : undefined) as never,
  };
  TheSim.BindEnts(ents);
  const manager = new FarmingManager({
    map: turf,
    farmingSoilTile: WORLD_TILES.FARMING_SOIL,
    tileSize: TILE_SIZE,
    state: { wetness, preciptype, precipitationRate },
    GetTemperatureAtXZ: () => climate.temperature,
    spawnOverlay(position) {
      const overlay = NUTRIENTS_OVERLAY_PREFABS[NUTRIENTS_OVERLAY_ID].fn(position, undefined as never);
      overlays.push(overlay);
      return overlay;
    },
    spawnLordFruitFly,
  });
  TheWorld.AddComponent('farming_manager', manager);
  if (saved) {
    manager.OnLoad(saved.farming);
    if (saved.timers) {
      worldsettingstimer.OnLoad(saved.timers);
    }
  }
  cleanups.push(() => (manager.dispose(), worldsettingstimer.dispose()));
  const plant = (position: Vector3) => {
    const inst = new PrefabInstance('farm_plant', new SpriteState({ name: '', none: true })) as Plant;
    inst.copyPosition(position);
    const drinker = addComponent(inst, 'farmsoildrinker', FarmSoilDrinker<Plant>);
    return {
      inst,
      drinker,
    };
  };
  return {
    ents,
    turf,
    manager,
    overlays,
    wetness,
    preciptype,
    precipitationRate,
    climate,
    plant,
    worldsettingstimer,
    spawners,
    near,
    player,
    lord,
    spawnLordFruitFly,
  };
}
const moistureAt = (manager: FarmingManager, col: number, row: number) =>
  manager.OnSave().moisturegrid.find(([x, y]) => x === col && y === row)?.[2];

it('gives plowed soil nutrients, moisture and an overlay, and keeps only the nutrients when it is dug up', () => {
  const { turf, manager, overlays } = world();
  const point = at(-3, 2);
  // Off farming soil there is no moisture to add to, and the soil counts as depleted.
  manager.AddSoilMoistureAtPoint(point, 50);
  expect(manager.IsSoilMoistAtPoint(point)).toBe(false);
  expect(manager.CycleNutrientsAtPoint(point, [1, 0, 0])).toBe(true);

  expect(turf.plow(point)).toBe(true);
  expect(overlays).toHaveLength(1);
  const [overlay] = overlays;
  expect(overlay!.getPosition()).toEqual(point);
  const nutrients = manager.GetTileNutrients(-3, 2);
  for (const n of nutrients) {
    expect(n).toBeGreaterThanOrEqual(20);
    expect(n).toBeLessThanOrEqual(40);
  }
  expect(manager.GetTileBelowSoil(-3, 2)).toBe(WORLD_TILES.DIRT);
  manager.AddSoilMoistureAtPoint(point, 150);
  expect(moistureAt(manager, -3, 2)).toBe(100);
  expect(overlay!.sprite.sprite.value.clip).toMatchObject({ name: 'anim', percent: 1 });

  expect(turf.dig(point)).toBe(true);
  expect(overlay!.isRemoved).toBe(true);
  expect(moistureAt(manager, -3, 2)).toBeUndefined();
  turf.plow(point);
  expect(overlays).toHaveLength(2);
  expect(manager.GetTileNutrients(-3, 2)).toEqual(nutrients);
});

it('dries by temperature and drinkers, fills with rain, and never gets dryer than the ground', () => {
  const { turf, manager, climate, preciptype, precipitationRate, wetness, plant } = world();
  const point = at(0, 0);
  turf.plow(point);
  const { inst, drinker } = plant(point);
  drinker.getdrinkratefn = () => -0.5;
  const onchange = vi.fn();
  drinker.onsoilmoisturestatechangefn = onchange;
  scheduler.advance(1 / 30);
  expect(inst.hasTag('wildfireprotected')).toBe(false);

  manager.AddSoilMoistureAtPoint(point, 5);
  expect(onchange).toHaveBeenLastCalledWith(inst, true, false);
  expect(inst.hasTag('wildfireprotected')).toBe(true);
  climate.temperature = 70;
  scheduler.advance(5);
  // 5 s of -0.05 from the heat and -0.5 from the plant.
  expect(moistureAt(manager, 0, 0)).toBeCloseTo(5 - 5 * 0.55);
  scheduler.advance(5);
  expect(moistureAt(manager, 0, 0)).toBe(0);
  expect(onchange).toHaveBeenLastCalledWith(inst, false, true);
  expect(inst.hasTag('wildfireprotected')).toBe(false);

  preciptype.set('rain');
  precipitationRate.set(1);
  scheduler.advance(5);
  expect(moistureAt(manager, 0, 0)).toBeCloseTo(5 * (1.5 - 0.5));
  // Snow brings no moisture.
  preciptype.set('snow');
  wetness.set(30);
  scheduler.advance(5);
  expect(moistureAt(manager, 0, 0)).toBe(30);

  inst.remove();
  climate.temperature = 0;
  wetness.set(0);
  scheduler.advance(5);
  expect(moistureAt(manager, 0, 0)).toBe(30);
});

it("takes a plant's nutrients and restores what it took, the excess to a random type", () => {
  const { turf, manager } = world();
  const point = at(4, -4);
  turf.plow(point);
  manager.SetTileNutrients(4, -4, 10, 50, 50);
  expect(manager.CycleNutrientsAtPoint(point, [16, 0, 0], undefined, true)).toBe(true);
  expect(manager.GetTileNutrients(4, -4)).toEqual([10, 50, 50]);
  vi.spyOn(Math, 'random').mockReturnValue(0);
  // 5 taken from the first go to the others: 2 each and 1 more to the drawn one.
  expect(manager.CycleNutrientsAtPoint(point, [5, 0, 0], [undefined, true, true])).toBe(false);
  expect(manager.GetTileNutrients(4, -4)).toEqual([5, 53, 52]);
  expect(manager.AddTileNutrients(4, -4, 8, 60, -60)).toBe(true);
  expect(manager.GetTileNutrients(4, -4)).toEqual([13, 100, 0]);
});

it('keeps nutrients and moisture over a save, with a new overlay for each soil tile', () => {
  const { turf, manager } = world();
  turf.plow(at(-3, 2));
  turf.plow(at(5, 5));
  manager.SetTileNutrients(-3, 2, 0, 25, 100);
  manager.AddSoilMoistureAtPoint(at(-3, 2), 40);
  const saved = JSON.parse(JSON.stringify({ tiles: turf.exportTiles(), farming: manager.OnSave() }));

  const loaded = world(saved);
  expect(loaded.manager.OnSave()).toEqual(manager.OnSave());
  expect(loaded.overlays.map(overlay => overlay.getPosition())).toEqual([at(-3, 2), at(5, 5)]);
  // Levels 1, 3 and 5.
  expect(loaded.overlays[0]!.nutrientlevels).toBe(1 | (3 << 3) | (5 << 6));
  expect(loaded.manager.IsSoilMoistAtPoint(at(-3, 2))).toBe(true);
  expect(loaded.manager.IsSoilMoistAtPoint(at(5, 5))).toBe(false);
});

it('sends the lord of the fruit flies to fifteen ripe crops once his timer ran out, and times him over a save', () => {
  const context = world();
  const { worldsettingstimer: timer, spawners, near, player, lord, spawnLordFruitFly, turf, manager } = context;
  const { initialTime, respawnTime, cropRottedAdvance, count } = LORDFRUITFLY_CONFIG.spawner;
  const left = () => timer.GetTimeLeft(LORDFRUITFLY_TIMERNAME);
  for (let i = 0; i < count; i++) {
    const inst = new PrefabInstance('farm_plant', new SpriteState({ name: '', none: true }));
    inst.setPosition(i * 0.01, 0, 0);
    vi.spyOn(inst, 'IsAsleep').mockReturnValue(false);
    spawners.push(inst);
  }
  const [plant] = spawners;
  const ripen = () => TheWorld.PushEvent('ms_fruitflyspawneractive', { plant, check_others: true });
  ripen();
  expect(spawnLordFruitFly).not.toHaveBeenCalled();
  expect(left()).toBeCloseTo(initialTime);
  TheWorld.PushEvent('ms_oncroprotted', plant);
  expect(left()).toBeCloseTo(initialTime - cropRottedAdvance);

  // A save keeps the time left, and a save of a finished timer has him wait for the next ripe farm.
  const save = () =>
    JSON.parse(
      JSON.stringify({ tiles: turf.exportTiles(), farming: manager.OnSave(), timers: timer.OnSave() }),
    ) as NonNullable<Parameters<typeof world>[0]>;
  const running = save();
  expect(running.farming.lordfruitfly_queued_spawn).toBe(false);
  const loaded = world(running);
  expect(loaded.worldsettingstimer.GetTimeLeft(LORDFRUITFLY_TIMERNAME)).toBeCloseTo(initialTime - cropRottedAdvance);

  scheduler.advance(initialTime);
  const queued = save();
  expect(queued.farming.lordfruitfly_queued_spawn).toBe(true);
  expect(world(queued).worldsettingstimer.ActiveTimerExists(LORDFRUITFLY_TIMERNAME)).toBe(false);
  TheSim.BindEnts(context.ents);

  setAllPlayers();
  ripen();
  setAllPlayers(player);
  near.lord = true;
  ripen();
  near.lord = false;
  const last = spawners.pop()!;
  ripen();
  expect(spawnLordFruitFly).not.toHaveBeenCalled();
  spawners.push(last);
  ripen();
  expect(spawnLordFruitFly).toHaveBeenCalledOnce();
  expect(lord.setPosition).toHaveBeenCalledWith(0, dstUnitsToWorld(20), 0);
  expect(lord.sg.goToState).toHaveBeenCalledWith('land');
  TheWorld.PushEvent('ms_lordfruitflykilled', undefined);
  expect(left()).toBeCloseTo(respawnTime);
});

it('saves the soil in world.systems and refuses invalid cells', () => {
  const farming_manager = {
    nutrientgrid: [[-3, 2, 0x196432]],
    moisturegrid: [[-3, 2, 12.5]],
  };
  const load = (saved: unknown) => {
    const document = structuredClone(initialWorld) as unknown as { world: { systems: Record<string, unknown> } };
    document.world.systems.farming_manager = saved;
    return deserializeSave(JSON.stringify(document), SAVE_CATALOG).world.systems.farming_manager;
  };
  expect(load(farming_manager)).toEqual(farming_manager);
  expect(load(undefined)).toBeUndefined();
  for (const invalid of [
    { ...farming_manager, nutrientgrid: [[-3, 2, 0xff]] },
    { ...farming_manager, moisturegrid: [[-3, 2, 101]] },
    {
      ...farming_manager,
      moisturegrid: [
        [-3, 2, 1],
        [-3, 2, 2],
      ],
    },
    { ...farming_manager, moisturegrid: [[1e6, 2, 1]] },
    { ...farming_manager, version: 2 },
    { ...farming_manager, lordfruitfly_queued_spawn: 1 },
  ]) {
    expect(() => load(invalid)).toThrow();
  }
});
