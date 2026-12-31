import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal, GetTime, scheduler } from '@dontstarve-web/signals';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import snapshot from '../../../tools/profile/snapshots/weed_forgetmelots.json' with { type: 'json' };
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { createFarmMap } from '../src/farmMap';
import { farmPrefabs } from '../src/farm_plow';
import { forgetmelotsPrefabs, WEED_FORGETMELOTS_RESPAWNER_ID } from '../src/forgetmelots';
import { WEED_FORGETMELOTS_CONFIG as CONFIG } from '../src/generated/weed_forgetmelots.schema';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntityPersistData, EntitySaveRecord } from '../src/saveRecord';
import { TILE_SIZE } from '../src/tile';
import { FireFxHost } from '../src/treeFire';
import { TurfMap, WORLD_TILES } from '../src/turfMap';
import { LuaMath } from '../src/util';
import { WEED_FORGETMELOTS_ID, weedPlantPrefabs, type WeedPlantInstance, type WeedWorld } from '../src/weed_plants';
import { placeEntity } from './mapEntitiesFixture';
import { TheWorld } from '../src/TheWorld';
import { mockItemSpawner, mockSpawnPrefab, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';

const WORLD_SCALE = 3;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach(stop => stop());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(playerPosition = new THREE.Vector3()) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const scene = new THREE.Scene(),
    awake = createSignal(true),
    displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const fire = FireFxHost.create('/dst/data/anim');
  const turf = new TurfMap(20 * TILE_SIZE, undefined, WORLD_TILES.DIRT as never);
  TheWorld.BindMap(turf);
  const map = createFarmMap({ turf, entities: prefabs });
  const spawnGroundItem = vi.fn();
  mockItemSpawner(spawnGroundItem);
  const fx = { spawn: vi.fn() };
  mockWorldFx(fx);
  const farming_manager = { CycleNutrientsAtPoint: vi.fn(() => true), AddSoilMoistureAtPoint: vi.fn() };
  TheWorld.AddComponent('farming_manager', farming_manager as never);
  const spawnPrefab = vi.fn((prefab: string, position: THREE.Vector3) => prefabs.spawn(prefab, position));
  mockSpawnPrefab(spawnPrefab);
  const world = {
    fire,
  } as unknown as WeedWorld;
  const definitions = weedPlantPrefabs(world);
  prefabs.register(farmPrefabs({}));
  prefabs.register(definitions);
  prefabs.register(forgetmelotsPrefabs());
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.weedPlants);
  registry.registerPrefabs(PREFAB_DEFINITIONS.weedRespawners);
  const spawn = (position = new THREE.Vector3()) => prefabs.spawn(WEED_FORGETMELOTS_ID, position) as WeedPlantInstance;
  const requested = (archive: string) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url]) =>
      String(url).endsWith(`/dst/data/anim/${archive}`),
    );
  cleanups.push(() => {
    registry.dispose();
    map.dispose();
    prefabs.dispose();
    displays.dispose();
    fire.dispose();
  });
  return {
    scene,
    awake,
    prefabs,
    registry,
    definitions,
    turf,
    fx,
    farming_manager,
    spawnPrefab,
    spawnGroundItem,
    spawn,
    requested,
  };
}

/** The x, y, z a TheWorld.Map method was called with. */
const pointOf = ([x, y, z]: readonly unknown[]) => new THREE.Vector3(x as number, y as number, z as number);

// --- The Lua recording ---------------------------------------------------------------------------------------------

interface Operation {
  readonly kind: string;
  readonly target: string;
  readonly name: string;
  readonly args: readonly unknown[];
  readonly source?: { readonly file: string; readonly line: number };
}
/** The recorded calls of a scenario's steps, after the constructor's last line (weed_plants.lua:594). */
function stepsOf(name: string): Operation[] {
  const { operations } = snapshot.recordings.find(({ scenario }) => scenario.name === name)! as unknown as {
    operations: Operation[];
  };
  return operations.slice(operations.findIndex(op => op.args[0] === 'on_planted') + 1);
}
const callsOf = (operations: readonly Operation[], name: string) =>
  operations.filter(op => op.kind === 'call' && op.name === name).map(op => op.args);
const clipsOf = (operations: readonly Operation[]) =>
  operations
    .filter(op => op.name === 'PlayAnimation' || op.name === 'PushAnimation')
    .map(op => [op.name, op.args[0], op.args[1]]);
const growTimes = (operations: readonly Operation[]) =>
  operations
    .filter(op => op.name === 'DoTaskInTime' && op.source!.file === 'components/growable.lua')
    .map(op => op.args[0] as number);

/** Plays and pushes of `inst` from now on, as the recording lists them. */
function traceClips(inst: WeedPlantInstance): unknown[][] {
  const trace: unknown[][] = [];
  const { AnimState } = inst;
  for (const name of ['PlayAnimation', 'PushAnimation'] as const) {
    const original = AnimState[name].bind(AnimState);
    vi.spyOn(AnimState, name).mockImplementation(((clip: never, loop?: boolean) => {
      trace.push([name, clip, loop]);
      return original(clip, loop);
    }) as never);
  }
  return trace;
}
/** Feeds the draws that made the recording's values, in the order the Lua drew them. */
function feedRandom(target: { random(...args: number[]): number }, draws: readonly number[]) {
  const queue = [...draws];
  vi.spyOn(target, 'random').mockImplementation(() => {
    if (queue.length === 0) {
      throw new Error('More random draws than the Lua made');
    }
    return queue.shift()!;
  });
  return queue;
}
const drawOf = (time: number, [min, max]: readonly [number, number]) => (time - min) / (max - min);
const growDraws = (times: readonly number[], stages: readonly ('small' | 'med' | 'full')[]) =>
  times.map((time, index) => drawOf(time, CONFIG.def.growTime[stages[index]!] as readonly [number, number]));
function timeToGrow(inst: WeedPlantInstance): number {
  const timer = inst.components.growable.timer.value;
  if (timer.status !== 'scheduled') {
    throw new Error(`The weed is not growing: ${timer.status}`);
  }
  return timer.targettime - GetTime();
}
const at = (position: readonly unknown[]) =>
  new THREE.Vector3(...(position.slice(0, 3) as [number, number, number])).multiplyScalar(WORLD_SCALE);
const expectAt = (actual: THREE.Vector3, position: readonly unknown[]) =>
  expect(actual.distanceTo(at(position))).toBeLessThan(1e-6);

const { spread } = CONFIG.def;
const spreadDraw = (time: number, mult = 1) => (time - spread.time_min * mult) / spread.time_var;

/** Lua 309-314 inverted: the draws that put the ground tries at the recorded points. */
function groundDraws(points: readonly (readonly unknown[])[]): number[] {
  const first = points[0] as readonly number[];
  let t = Math.atan2(first[2]!, first[0]!);
  while (t < 120) {
    t += Math.PI * 2;
  }
  const radii = points.map(point => {
    const [x, , z] = point as readonly number[];
    return ((Math.hypot(x!, z!) - spread.ground_dist) / spread.ground_dist_var) ** 2;
  });
  return [(t - 120) / 360, ...radii];
}

const saved = (components: EntityPersistData, id = 'weed'): EntitySaveRecord => ({
  id,
  transform: { position: [1, 0, 3], rotationY: 0 },
  components,
});

it('loads a stage at a frame of its loop, requests its art, and draws it again after tile sleep', async () => {
  const { registry, prefabs, scene, awake, definitions, requested } = setup();
  await registry.restoreAll({
    weed_forgetmelots: [saved({ mature: true, growable: { stage: 3, time: 200 } })],
  });
  const inst = prefabs.get('weed') as WeedPlantInstance;
  expect(definitions[WEED_FORGETMELOTS_ID].assets).toMatchObject({
    animationArchive: CONFIG.archive,
    buildArchives: [CONFIG.archive, CONFIG.soilArchive],
    bank: CONFIG.bank,
  });
  expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'crop_full', loop: true });
  expect(inst.components.pickable!.canbepicked).toBe(true);
  expect(timeToGrow(inst)).toBeCloseTo(200, 0);
  const model = inst.transform.model;
  await prefabDisplay(model)!.artLoaded();
  expect(requested(CONFIG.archive)).toBe(true);
  expect(requested(CONFIG.soilArchive)).toBe(true);
  const { appearance } = inst.sprite.sprite.value;
  awake.set(false);
  await settle();
  expect(inst.status.value).toBe('asleep');
  expect(model.parent).toBeNull();
  // growoffscreen: it bolts asleep, straight into the loop.
  inst.components.growable.DoGrowth();
  expect(inst.sprite.currentAnimation).toBe('crop_bloomed');
  awake.set(true);
  await settle();
  await prefabDisplay(model)!.artLoaded();
  expect(model.parent).toBe(scene);
  expect(inst.sprite.currentAnimation).toBe('crop_bloomed');
  expect(inst.sprite.sprite.value.appearance).toEqual(appearance);
});

it('constructs, grows and bolts with the clips, nutrients, spread timer and statuses of the Lua', () => {
  const lua = stepsOf('master-grow');
  const { spawn, farming_manager } = setup();
  const inst = spawn();
  expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
  expect(inst.hasTag('planted_seed')).toBe(false);
  expect(inst.components.workable.GetWorkAction()).toBe(CONFIG.workable.action);
  expect(inst.components.workable.workleft.value).toBe(CONFIG.workable.workLeft);
  const clips = traceClips(inst);
  farming_manager.CycleNutrientsAtPoint.mockClear();
  const times = growTimes(lua);
  const luaDraws = feedRandom(LuaMath, growDraws(times, ['med', 'full']));
  const [[, spreadTime]] = callsOf(lua, 'StartTimer') as [[string, number]];
  const draws = feedRandom(Math, [spreadDraw(spreadTime)]);
  const statuses: unknown[] = [];
  for (let stage = 2; stage <= 4; stage++) {
    inst.components.growable.DoGrowth();
    expect(inst.components.growable.GetStage()).toBe(stage);
    expect(inst.components.pickable !== undefined).toBe(stage === 3);
    expect(inst.components.farmplanttendable.tendable).toBe(stage === 2);
    if (stage < 4) {
      expect(timeToGrow(inst)).toBeCloseTo(times[stage - 2]!, 6);
    }
    statuses.push(inst.components.inspectable.getstatus!(inst, inst as never));
  }
  expect(luaDraws).toEqual([]);
  expect(draws).toEqual([]);
  expect(clips).toEqual(clipsOf(lua));
  expect(statuses).toEqual(lua.filter(op => op.name === 'getstatus').map(op => op.args[0]));
  expect(farming_manager.CycleNutrientsAtPoint.mock.calls.map(args => args.slice(1))).toEqual(
    callsOf(lua, 'CycleNutrientsAtPoint').map(args => [args[3], undefined]),
  );
  expect(inst.components.growable.IsGrowing()).toBe(false);
  expect(inst.components.timer.GetTimeLeft('spread')).toBeCloseTo(spreadTime, 6);
  expect(inst.GetPersistData()).toMatchObject({ mature: true, growable: { stage: 4 } });
});

it('calls a defender when picked, gives the loot, and regrows from the picked stage as the Lua does', () => {
  const lua = stepsOf('master-pick');
  const { spawn, prefabs, farming_manager } = setup();
  const inst = spawn();
  const clips = traceClips(inst);
  inst.components.growable.SetStage(3);
  inst.components.growable.StartGrowing();
  const defender = placeEntity(prefabs, new THREE.Vector3(9 * WORLD_SCALE, 0, 0), ['farm_plant_defender']);
  placeEntity(prefabs, new THREE.Vector3(11 * WORLD_SCALE, 0, 0), ['farm_plant_defender']);
  const defend = vi.fn();
  defender.ListenForEvent('defend_farm_plant', (_defender, data) => defend(data));
  farming_manager.CycleNutrientsAtPoint.mockClear();
  const times = growTimes(lua);
  feedRandom(LuaMath, growDraws(times, ['small', 'med']));
  const doer = placeEntity(prefabs, new THREE.Vector3(1, 0, 0), ['player']);
  inst.components.pickable!.onpickedfn!(inst as never, doer as never, undefined as never);
  expect(defend).toHaveBeenCalledExactlyOnceWith({ source: inst, target: doer });
  expect(inst.components.pickable).toBeUndefined();
  expect(timeToGrow(inst)).toBeCloseTo(times[0]!, 6);
  // The picked stage took its nutrients when it first grew.
  expect(farming_manager.CycleNutrientsAtPoint).not.toHaveBeenCalled();
  inst.components.growable.DoGrowth();
  expect(timeToGrow(inst)).toBeCloseTo(times[1]!, 6);
  expect(farming_manager.CycleNutrientsAtPoint).toHaveBeenCalledOnce();
  expect(clips).toEqual(clipsOf(lua));
});

it('drops forgetmelots through its lootdropper when a full weed is picked', () => {
  const { spawn, spawnGroundItem, prefabs } = setup();
  const inst = spawn();
  inst.components.growable.SetStage(3);
  const picker = placeEntity(prefabs, new THREE.Vector3(1, 0, 0), ['player']);
  const clips = traceClips(inst);
  expect(inst.components.pickable!.Pick(picker)).toBe(true);
  expect(spawnGroundItem.mock.calls.map(([prefab]) => prefab)).toEqual(['forgetmelots']);
  expect(inst.components.growable.GetStage()).toBe(1);
  expect(clips.map(([, clip]) => clip)).toEqual(['grow_picked', 'crop_picked']);
});

it('spreads onto open ground at the point and with the retry time of the Lua', () => {
  const lua = stepsOf('master-spread');
  const { spawn, turf, spawnPrefab } = setup();
  const [[, first], [, retry]] = callsOf(lua, 'StartTimer') as [[string, number], [string, number]];
  const inst = spawn();
  const [point] = callsOf(lua, 'CanTillSoilAtPoint');
  const canTill = vi.spyOn(turf, 'CanTillSoilAtPoint').mockReturnValue(true);
  const collapse = vi.spyOn(turf, 'CollapseSoilAtPoint');
  const planted = vi.fn();
  let madeClips: unknown[][] = [];
  const spawnReal = spawnPrefab.getMockImplementation()!;
  spawnPrefab.mockImplementation((prefab, position) => {
    vi.mocked(LuaMath.random).mockReturnValue(0.5);
    vi.mocked(Math.random).mockReturnValue(0.5);
    const made = spawnReal(prefab, position);
    madeClips = traceClips(made as WeedPlantInstance);
    made.ListenForEvent('on_planted', (_made, data) => planted(data));
    vi.mocked(Math.random).mockReturnValue(spreadDraw(retry, 2));
    return made;
  });
  feedRandom(LuaMath, groundDraws([point!]));
  feedRandom(Math, [spreadDraw(first)]);
  inst.components.growable.SetStage(4);
  inst.components.timer.StopTimer('spread');
  inst.PushEvent('timerdone', { name: 'spread' });
  expect(canTill).toHaveBeenCalledOnce();
  expectAt(pointOf(canTill.mock.calls[0]!), point!);
  expectAt(pointOf(collapse.mock.calls[0]!), point!);
  expect(spawnPrefab).toHaveBeenCalledOnce();
  expect(planted).toHaveBeenCalledExactlyOnceWith({ in_soil: false, doer: inst });
  expect(inst.components.timer.GetTimeLeft('spread')).toBeCloseTo(retry, 6);
  // on_planted out of the soil starts from no seed (Lua 351).
  expect(madeClips.map(([, clip]) => clip)).toEqual(['seedless_to_small', 'crop_small']);
});

it('takes over a farm soil in reach, and spawns nothing where no try fits', () => {
  const soilLua = stepsOf('master-spread-soil');
  const first = setup();
  const soil = placeEntity(first.prefabs, new THREE.Vector3(3 * WORLD_SCALE, 0, 0), ['soil']);
  const inst = first.spawn();
  inst.components.growable.SetStage(4);
  inst.components.timer.StopTimer('spread');
  inst.PushEvent('timerdone', { name: 'spread' });
  expect(soil.isRemoved).toBe(true);
  const [[prefab, position]] = first.spawnPrefab.mock.calls;
  expect(prefab).toBe(WEED_FORGETMELOTS_ID);
  expectAt(position!, callsOf(soilLua, 'SetPosition')[0]!);
  const retry = inst.components.timer.GetTimeLeft('spread')!;
  expect(retry).toBeGreaterThanOrEqual(spread.time_min * 2);
  expect(retry).toBeLessThanOrEqual(spread.time_min * 2 + spread.time_var);
  vi.restoreAllMocks();

  const blockedLua = stepsOf('master-spread-blocked');
  const second = setup();
  const blocked = second.spawn();
  blocked.components.growable.SetStage(4);
  blocked.components.timer.StopTimer('spread');
  const canTill = vi.spyOn(second.turf, 'CanTillSoilAtPoint').mockReturnValue(false);
  const points = callsOf(blockedLua, 'CanTillSoilAtPoint');
  const [, [, luaRetry]] = callsOf(blockedLua, 'StartTimer') as [[string, number], [string, number]];
  const left = feedRandom(LuaMath, groundDraws(points));
  feedRandom(Math, [spreadDraw(luaRetry)]);
  blocked.PushEvent('timerdone', { name: 'spread' });
  expect(left).toEqual([]);
  expect(canTill).toHaveBeenCalledTimes(3);
  points.forEach((point, index) => expectAt(pointOf(canTill.mock.calls[index]!), point));
  expect(second.spawnPrefab).not.toHaveBeenCalled();
  expect(blocked.components.timer.GetTimeLeft('spread')).toBeCloseTo(luaRetry, 6);
});

it('digs up as recorded: broken soil and a respawner from a bolting weed, only the puff from a small one', () => {
  const { spawn, turf, fx, spawnPrefab, prefabs } = setup();
  const position = new THREE.Vector3(TILE_SIZE * 0.5, 0, TILE_SIZE * 0.5);
  expect(turf.plow(position)).toBe(true);
  const worker = placeEntity(prefabs, new THREE.Vector3(1, 0, 0), ['player']);
  const bolting = spawn(position);
  bolting.components.growable.SetStage(4);
  vi.spyOn(Math, 'random').mockReturnValue(0.1);
  bolting.components.workable.WorkedBy(worker as never);
  expect(bolting.isRemoved).toBe(true);
  const spawned = callsOf(stepsOf('master-dig'), 'SpawnPrefab').map(([prefab]) => prefab);
  expect([...fx.spawn.mock.calls, ...spawnPrefab.mock.calls].map(([prefab]) => prefab)).toEqual(spawned);
  expect([...prefabs.instances(WEED_FORGETMELOTS_RESPAWNER_ID)].length).toBe(1);

  fx.spawn.mockClear();
  spawnPrefab.mockClear();
  const small = spawn(new THREE.Vector3(-5 * TILE_SIZE, 0, 0));
  small.components.workable.WorkedBy(worker as never);
  expect([...fx.spawn.mock.calls, ...spawnPrefab.mock.calls].map(([prefab]) => prefab)).toEqual(
    callsOf(stepsOf('master-dig-small'), 'SpawnPrefab').map(([prefab]) => prefab),
  );
});

it('pauses growth while it burns, and leaves ash as recorded', () => {
  const { spawn, spawnGroundItem } = setup();
  const inst = spawn();
  inst.components.burnable.Ignite();
  expect(inst.components.growable.IsPaused()).toBe(true);
  expect(inst.components.inspectable.getstatus!(inst, inst as never)).toBe('BURNING');
  inst.components.burnable.Extinguish();
  expect(inst.components.growable.IsGrowing()).toBe(true);
  inst.components.burnable.Ignite();
  scheduler.advance(CONFIG.burnable.burnTime + 0.1);
  expect(inst.isRemoved).toBe(true);
  expect(spawnGroundItem.mock.calls.map(([prefab]) => prefab)).toEqual(
    callsOf(stepsOf('master-burnt'), 'SpawnPrefab').map(([prefab]) => prefab),
  );
});

it('grows by magic to a full weed, watering the soil by the time each stage had left', () => {
  const lua = stepsOf('master-magic');
  const { spawn, farming_manager } = setup();
  const inst = spawn();
  const clips = traceClips(inst);
  vi.spyOn(inst.components.farmsoildrinker, 'GetMoistureRate').mockReturnValue(0.25);
  const drinks = callsOf(lua, 'AddSoilMoistureAtPoint').map(args => args[3] as number);
  const times = growTimes(lua);
  // Start with the remaining time the recording's first drink was worked out from.
  inst.components.growable.StartGrowing(drinks[0]! / 0.25);
  farming_manager.CycleNutrientsAtPoint.mockClear();
  feedRandom(LuaMath, growDraws(times, ['med', 'full']));
  const [delay] = lua
    .filter(op => op.name === 'DoTaskInTime' && op.source!.file === 'prefabs/weed_plants.lua')
    .map(op => op.args[0] as number);
  feedRandom(Math, [delay! - 3]);
  expect(inst.components.growable.DoMagicGrowth()).toBe(true);
  expect(inst.hasTag('magicgrowth')).toBe(true);
  // The time left to the task's own tick.
  expect(inst.GetPersistData()!.magicgrowthtime).toBeCloseTo(Math.ceil(delay! * 30) / 30, 6);
  // The recording ran the task at once: put its deadline back to the full time before it runs.
  inst.components.growable.ExtendGrowTime(delay!);
  scheduler.advance(delay! + 0.05);
  expect(inst.components.growable.GetStage()).toBe(3);
  expect(inst.hasTag('magicgrowth')).toBe(false);
  expect(clips).toEqual(clipsOf(lua));
  const watered = farming_manager.AddSoilMoistureAtPoint.mock.calls.map(args => (args as unknown[])[1] as number);
  expect(watered).toHaveLength(drinks.length);
  // The task runs on a scheduler tick, within a tenth of a second of its deadline.
  watered.forEach((drink, index) => expect(Math.abs(drink - drinks[index]!)).toBeLessThan(0.25 * 0.1));
  expect(farming_manager.CycleNutrientsAtPoint).toHaveBeenCalledTimes(callsOf(lua, 'CycleNutrientsAtPoint').length);
});

it('is tended with the happy fx, and is researched by its registry key and stage', () => {
  const { spawn, fx } = setup();
  const inst = spawn();
  expect(inst.components.farmplanttendable.TendTo(inst as never)).toBe(true);
  scheduler.advance(1.1);
  expect(fx.spawn.mock.calls.map(([prefab]) => prefab)).toEqual(['farm_plant_happy']);
  expect([inst.GetPlantRegistryKey(), inst.GetResearchStage()]).toEqual([WEED_FORGETMELOTS_ID, 1]);
  inst.mature = true;
  inst.components.growable.SetStage(1);
  // Lua 25-27: the picked weed is the registry's last entry.
  expect(inst.GetResearchStage()).toBe(CONFIG.def.researchStages);
});

it('regrows from the respawner when its time is over', async () => {
  const { registry, prefabs, turf } = setup();
  const position = new THREE.Vector3(TILE_SIZE * 0.5, 0, TILE_SIZE * 0.5);
  turf.plow(position);
  const inst = prefabs.spawn(WEED_FORGETMELOTS_RESPAWNER_ID, position);
  const timer = inst.GetPersistData()!.timer!.timers.regenover!;
  expect(timer.timeleft).toBeGreaterThanOrEqual(960);
  expect(timer.timeleft).toBeLessThanOrEqual(2400);
  expect(turf.CanTillSoilAtPoint(position.x, 0, position.z)).toBe(true);
  scheduler.advance(timer.timeleft + 0.1);
  expect(inst.isRemoved).toBe(true);
  expect([...prefabs.instances(WEED_FORGETMELOTS_ID)].map(weed => weed.position.toArray())).toEqual([
    position.toArray(),
  ]);

  // Off the farm soil nothing within 3 can be tilled either: it goes without a weed.
  const lost = prefabs.spawn(WEED_FORGETMELOTS_RESPAWNER_ID, new THREE.Vector3(-6 * TILE_SIZE, 0, 0));
  scheduler.advance(2401);
  expect(lost.isRemoved).toBe(true);
  expect([...prefabs.instances(WEED_FORGETMELOTS_ID)].length).toBe(1);
  expect(registry.exportRecords().weed_forgetmelots_respawner ?? []).toEqual([]);
});

it('keeps c_spawn weeds and their respawner through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  cleanups.push(() => inventory.dispose());
  const run = (command: string) => executeDebugCommand(command, inventory, prefab => first.registry.spawn(prefab));
  for (const prefab of [WEED_FORGETMELOTS_ID, WEED_FORGETMELOTS_RESPAWNER_ID]) {
    expect((await run(`c_spawn("${prefab}")`)).ok).toBe(true);
    expect((await run(`c_give("${prefab}")`)).ok).toBe(false);
  }
  expect((await run('c_give("forgetmelots", 3)')).ok).toBe(true);
  const [inst] = first.prefabs.instances(WEED_FORGETMELOTS_ID) as Iterable<WeedPlantInstance> as WeedPlantInstance[];
  inst!.components.growable.SetStage(4);
  inst!.components.farmsoildrinker.OnLoad({ time: { dry: 12, wet: 30 }, timer_start_time: 4 });
  const before = first.registry.exportRecords();
  let json = '';
  const save = await executeDebugCommand('c_save()', inventory, undefined, () => {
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
  });
  expect(save.ok).toBe(true);
  const { weed_forgetmelots, weed_forgetmelots_respawner } = deserializeSave(json, SAVE_CATALOG).world.entities;
  expect(weed_forgetmelots).toEqual(before.weed_forgetmelots);
  expect(weed_forgetmelots_respawner).toEqual(before.weed_forgetmelots_respawner);
  expect(weed_forgetmelots![0]).toMatchObject({
    id: inst!.entityId,
    transform: { position: [3, 0, -6] },
    components: { mature: true, growable: { stage: 4 }, farmsoildrinker: { time: { dry: 12, wet: 30 } } },
  });
  await second.registry.restoreAll({ weed_forgetmelots, weed_forgetmelots_respawner });
  const loaded = second.prefabs.get(inst!.entityId!) as WeedPlantInstance;
  expect(loaded.sprite.sprite.value.clip).toMatchObject({ name: 'crop_bloomed', loop: true });
  expect(loaded.components.timer.GetTimeLeft('spread')).toBeCloseTo(
    weed_forgetmelots![0]!.components.timer!.timers.spread!.timeleft,
    1,
  );
  expect(second.registry.exportRecords()).toMatchObject({ weed_forgetmelots, weed_forgetmelots_respawner });
});
