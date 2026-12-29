import { publishTestCamera } from '../../../tests/fixtures/worldContentFixture';
import { prefabManager } from '../../../tests/fixtures/prefabManagerFixture';
import { PrefabDisplayGroup } from '../../display/src';
import { prefabDisplay } from '@dontstarve-web/display';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prefabInstance, type PrefabInstance } from '../src/prefabInstance';
import {
  staffLightPrefabs,
  dwarfStarLight,
  DWARF_STAR_DURATION,
  type StaffLightId,
  type StaffLightInstance,
} from '../src/stafflight';
import { PlaySound } from '../src/sound';
import { clockstate, createMemo, createSignal, seasonstate } from '@dontstarve-web/signals';
import { Update } from '../../prefab/src/update';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { configureHeatRockEntity, type HeatRock } from '../src/heatrock';
import { TILE_SIZE } from '../src/tile';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { testInventoryStore, testItem } from '../../../tests/fixtures/testInventory';
import { TheSim } from '../src/TheSim';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() })),
}));

const managers: import('../src/prefabInstance').PrefabEntityManager<StaffLightId, StaffLightInstance>[] = [];
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
afterEach(async () => {
  for (const manager of managers.splice(0)) {
    manager.dispose();
  }
  await Promise.resolve();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
/** The model the star's display keeps in `scene` while the star is awake. */
const modelIn = (scene: THREE.Scene, star: PrefabInstance) =>
  scene.children.find(child => prefabInstance(child) === star) as THREE.Group | undefined;
/** A star exists as soon as it is spawned; its display then loads the art. */
async function artLoaded(scene: THREE.Scene, star: StaffLightInstance): Promise<StaffLightInstance> {
  await prefabDisplay(modelIn(scene, star)!)!.artLoaded();
  await settle();
  return star;
}
const haunter = { hasTag: () => false, PushEvent() {} };
const sounds = (event: string) =>
  vi
    .mocked(PlaySound)
    .mock.calls.flatMap(([path], index) => (path === event ? [vi.mocked(PlaySound).mock.results[index].value] : []));

function setup(prefab: StaffLightId = 'stafflight') {
  const scene = new THREE.Scene(),
    awake = createSignal(true);
  const displays = new PrefabDisplayGroup(scene),
    manager = prefabManager(
      displays,
      '/dst/data/anim',
      { tickingarea: () => createMemo(() => awake.get()) },
      staffLightPrefabs,
    );
  managers.push(manager);
  const spawn = (position: THREE.Vector3, saved?: { id: string; remainingSeconds: number }) =>
    manager.spawn(
      prefab,
      position,
      saved && {
        id: saved.id,
        components: {
          timer: {
            timers: {
              extinguish: { timeleft: saved.remainingSeconds, paused: false, initial_time: DWARF_STAR_DURATION },
            },
          },
        },
      },
    );
  /** As the scene does: the world's scheduler advances, then the displays. */
  const update = (dt: number) => {
    scheduler.advance(dt);
    displays.update(dt);
  };
  return { manager, spawn, scene, awake, update };
}

it('declares the source tags and components of each star', () => {
  const hot = setup().spawn(new THREE.Vector3());
  for (const tag of [
    'HASHEATER',
    'sanityaura',
    'inspectable',
    'ignorewalkableplatforms',
    'cooker',
    'daylight',
    'heatstar',
  ]) {
    expect(hot.hasTag(tag)).toBe(true);
  }
  expect(hot.physicsRadiusOverride).toBe(0.5);
  expect(hot.components.propagator!.heatoutput).toBe(15);
  expect(hot.components.propagator!.spreading.value).toBe(true);
  expect(hot.components.sanityaura!.GetBaseAura()).toBeCloseTo(100 / 240);
  const cold = setup('staffcoldlight').spawn(new THREE.Vector3());
  for (const tag of ['cooker', 'daylight', 'heatstar']) {
    expect(cold.hasTag(tag)).toBe(false);
  }
  expect(cold.components.propagator).toBeUndefined();
});

it('pulses the light from .1s after spawning, as the periodic task enables it', () => {
  const { spawn, update } = setup();
  const star = spawn(new THREE.Vector3());
  expect(star.light.peek()).toBeUndefined();
  update(0.1);
  expect(star.light.peek()!.radius).toBeCloseTo(dwarfStarLight(0.1).radius);
  for (let i = 0; i < 125; i++) {
    update(0.1);
  }
  expect(star.light.peek()!.radius).toBeCloseTo(dwarfStarLight(12.6).radius);
});

it('draws a new star from appear, then settles into its idle', async () => {
  const { manager, spawn, scene, update } = setup();
  // The staff that casts it has loaded its art.
  await manager.preloadArt('stafflight');
  const star = await artLoaded(scene, spawn(new THREE.Vector3()));
  expect(star.sprite.currentAnimation).toBe('appear');
  for (let frame = 0; frame < 150; frame++) {
    update(1 / 30);
  }
  expect(star.sprite.currentAnimation).toBe('idle_loop');
});

it('expires on the extinguish timer: disappear, animover kills the loop, Remove a second later', async () => {
  const { manager, spawn, scene, update } = setup();
  const star = await artLoaded(scene, spawn(new THREE.Vector3(), { id: 'e_star', remainingSeconds: 0.8 }));
  const model = modelIn(scene, star)!;
  const play = vi.spyOn(star.sprite, 'playOnce');
  const loop = sounds('dontstarve/common/staff_star_LP')[0];
  update(0.7);
  expect(star.persists).toBe(true);
  expect(play).not.toHaveBeenCalled();
  update(0.2);
  expect(star._killed).toBe(true);
  expect(star.persists).toBe(false);
  expect(star.components.timer!.TimerExists('extinguish')).toBe(false);
  expect(manager.exportRecords()).toEqual([]);
  expect(play).toHaveBeenCalledExactlyOnceWith('disappear');
  // disappear (17 frames from 0.8s) ends on game time; its animover kills the loop.
  update(0.4);
  expect(loop.stop).not.toHaveBeenCalled();
  update(0.1);
  expect(loop.stop).toHaveBeenCalledOnce();
  update(0.39);
  expect(star.isRemoved).toBe(false);
  expect(model.parent).toBe(scene);
  update(0.02);
  expect(star.isRemoved).toBe(true);
  await settle();
  expect(model.parent).toBeNull();
  expect(TheSim.FindEntities(star.position.x, star.position.y, star.position.z, 1, ['HASHEATER'])).toEqual([]);
});

it('haunting stops the timer and kills the light once; a repeat succeeds without another removal', async () => {
  const { spawn, scene, update } = setup();
  const star = await artLoaded(scene, spawn(new THREE.Vector3(), { id: 'e_haunted', remainingSeconds: 100 }));
  const play = vi.spyOn(star.sprite, 'playOnce');
  const hauntable = star.components.hauntable!;
  hauntable.DoHaunt(haunter);
  expect(star.components.timer!.TimerExists('extinguish')).toBe(false);
  expect(star.persists).toBe(false);
  expect(play).toHaveBeenCalledExactlyOnceWith('disappear');
  update(0.6);
  hauntable.DoHaunt(haunter);
  expect(play).toHaveBeenCalledOnce();
  update(0.41);
  expect(star.isRemoved).toBe(true);
});

it('sleeps without touching lifetime, light or sound, and wakes on the same entity', async () => {
  const { manager, spawn, scene, awake, update } = setup();
  const star = await artLoaded(scene, spawn(new THREE.Vector3(4, 0, 6)));
  const model = modelIn(scene, star)!,
    heater = star.components.heater;
  const loop = sounds('dontstarve/common/staff_star_LP')[0];
  update(0.2);
  awake.set(false);
  await settle();
  expect(star.status.value).toBe('asleep');
  expect(model.parent).toBeNull();
  expect(star.sprite.loaded).toBe(false);
  expect(manager.renderEntities).toEqual([]);
  update(10);
  // The periodic task and timer are not gated by sleep, and the emitter keeps its loop.
  expect(star.light.peek()!.radius).toBeCloseTo(dwarfStarLight(10.2).radius);
  expect(loop.stop).not.toHaveBeenCalled();
  expect(manager.exportRecords()[0].record.components.timer!.timers.extinguish.timeleft).toBeCloseTo(
    DWARF_STAR_DURATION - 10.2,
  );
  const plays = vi.mocked(PlaySound).mock.calls.length;
  awake.set(true);
  await settle();
  await prefabDisplay(model)!.artLoaded();
  expect(model.parent).toBe(scene);
  expect(star.sprite.loaded).toBe(true);
  expect(prefabInstance(model)).toBe(star);
  expect(star.components.heater).toBe(heater);
  expect(star.sprite.sprite.value.clip.name).toBe('idle_loop');
  expect(vi.mocked(PlaySound)).toHaveBeenCalledTimes(plays);
});

it('expires and is removed while asleep, without drawing anything', async () => {
  const { spawn, awake, update } = setup();
  awake.set(false);
  const star = spawn(new THREE.Vector3(), { id: 'e_far', remainingSeconds: 0.5 });
  await settle();
  expect(star.status.value).toBe('asleep');
  expect(star.sprite.loaded).toBe(false);
  const loop = sounds('dontstarve/common/staff_star_LP')[0];
  update(0.6);
  expect(star._killed).toBe(true);
  // Nothing draws disappear; it still ends after its 17 frames, and its animover kills the loop.
  expect(loop.stop).not.toHaveBeenCalled();
  update(0.5);
  expect(loop.stop).toHaveBeenCalledOnce();
  expect(star.isRemoved).toBe(false);
  update(0.5);
  expect(star.isRemoved).toBe(true);
  expect(star.sprite.loaded).toBe(false);
});

it('chains random polar idles on game time, asleep as awake, and stops once killed', async () => {
  const { spawn, scene, awake, update } = setup('staffcoldlight');
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const star = await artLoaded(scene, spawn(new THREE.Vector3()));
  const clip = () => star.sprite.sprite.value.clip;
  expect(clip().name).toBe('appear');
  for (let frame = 0; frame < 150 && clip().name === 'appear'; frame++) {
    update(1 / 30);
  }
  expect(clip().name).toBe('idle_loop2');
  expect(clip().loop).toBe(false);
  // Asleep, nothing is drawn; each idle still ends after its 64 frames and the next one plays.
  awake.set(false);
  await settle();
  const idle = star.animstate.animation.value;
  for (let frame = 0; frame < 63; frame++) {
    update(1 / 30);
  }
  update(0.5 / 30);
  expect(star.animstate.animation.value).toBe(idle);
  update(1 / 30);
  expect(star.animstate.animation.value).not.toBe(idle);
  expect(star.animstate.animation.value.name).toBe('idle_loop2');
  awake.set(true);
  await settle();
  await prefabDisplay(modelIn(scene, star)!)!.artLoaded();
  await settle();
  expect(clip()).toMatchObject({ name: 'idle_loop2', loop: false });
  star.components.hauntable!.DoHaunt(haunter);
  expect(clip().name).toBe('disappear');
  star.PushEvent('animover');
  expect(clip().name).toBe('disappear');
  random.mockRestore();
});

it('removes a star disposed while its art is loading and draws nothing when the art arrives', async () => {
  const { manager, spawn, scene } = setup();
  const fetchAsset = globalThis.fetch;
  let finishLoading!: () => void;
  const loading = new Promise<void>(resolve => {
    finishLoading = resolve;
  });
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
    await loading;
    return fetchAsset(...args);
  });
  // SpawnPrefab is synchronous: the star and its loop exist before the art.
  const star = spawn(new THREE.Vector3());
  const model = modelIn(scene, star)!;
  expect(model.parent).toBe(scene);
  expect(star.sprite.loaded).toBe(false);
  const loop = sounds('dontstarve/common/staff_star_LP')[0];
  manager.dispose();
  expect(loop.stop).toHaveBeenCalled();
  expect(star.isRemoved).toBe(true);
  finishLoading();
  await settle();
  await settle();
  expect(scene.children).toEqual([]);
  expect(star.sprite.loaded).toBe(false);
  expect(manager.exportRecords()).toEqual([]);
});

it('world clock and season changes do not restart the idle', async () => {
  const { spawn, scene } = setup();
  const star = await artLoaded(scene, spawn(new THREE.Vector3()));
  const play = vi.spyOn(star.sprite, 'playOnce'),
    idle = vi.spyOn(star.sprite, 'start');
  clockstate.set({ phase: 'dusk', timeinphase: 0.5 });
  seasonstate.set({ season: 'winter', progress: 0.5 });
  await Promise.resolve();
  expect(play).not.toHaveBeenCalled();
  expect(idle).not.toHaveBeenCalled();
});

it('heats nearby thermal stones with distance falloff until permanent removal', async () => {
  const { spawn, update } = setup();
  const star = spawn(new THREE.Vector3());
  const source = TheSim.FindEntities(star.position.x, star.position.y, star.position.z, 1, ['HASHEATER'])[0];
  expect(source.prefab).toBe('stafflight');
  expect(source.components.heater!.GetHeat()).toBe(100);
  expect(source.components.heater!.IsExothermic()).toBe(true);
  expect(source.components.heater!.IsEndothermic()).toBe(false);
  expect(source.components.heater!.ShouldFalloff()).toBe(true);
  expect(source.components.heater!.GetHeatRadiusCutoff()).toBeUndefined();
  const stone = testItem({ itemId: 'heatrock', count: 1, temperature: { current: 30 } });
  configureHeatRockEntity(stone);
  stone.BindTemperatureWorld({
    temperature: createSignal(0),
    unitScale: TILE_SIZE / 4,
    findHeaters: (position, radius, ignoredTags) =>
      TheSim.FindEntities(position.x, position.y, position.z, radius, ['HASHEATER'], ignoredTags) as never,
  });
  const temperature = stone.components.temperature!;
  const rock = stone.getComponent<HeatRock>('heatrock')!;
  try {
    expect(rock.range.value).toBe(4);
    // update.lua 270-275: an entity that started updating joins UpdatingEnts after the update it started in.
    Update(0);
    Update(1);
    expect(temperature.GetCurrent()).toBe(31);
    expect(rock.range.value).toBe(5);
    // Half the search radius: heat = 100 * (1 - .5²) = 75; equilibrium with ambient 0 is 37.5.
    stone.getPosition().set((5 * TILE_SIZE) / 4, 0, 0);
    temperature.SetTemperature(37.5);
    Update(1);
    expect(temperature.GetCurrent()).toBe(37.5);
    // At the search boundary the heat contribution is zero.
    stone.getPosition().set((10 * TILE_SIZE) / 4, 0, 0);
    Update(1);
    expect(temperature.GetCurrent()).toBeCloseTo(37.3);
    stone.getPosition().set(0, 0, 0);
    star.components.hauntable!.DoHaunt(haunter);
    Update(1);
    expect(temperature.GetCurrent()).toBeCloseTo(38.3); // Lua keeps heater during disappearance.
    update(1.01);
    expect(source.hasTag('HASHEATER')).toBe(false);
    expect(TheSim.FindEntities(star.position.x, star.position.y, star.position.z, 1, ['HASHEATER'])).toEqual([]);
    Update(1);
    expect(temperature.GetCurrent()).toBeCloseTo(38.1);
  } finally {
    stone.destroy();
  }
});

it('cools nearby thermal stones with endothermic falloff until permanent removal', async () => {
  const { spawn, update, awake } = setup('staffcoldlight');
  const star = spawn(new THREE.Vector3());
  const source = TheSim.FindEntities(star.position.x, star.position.y, star.position.z, 1, ['HASHEATER'])[0];
  const heater = source.components.heater!;
  expect(source.prefab).toBe('staffcoldlight');
  expect(heater.GetHeat()).toBe(-100);
  expect(heater.IsExothermic()).toBe(false);
  expect(heater.IsEndothermic()).toBe(true);
  expect(heater.ShouldFalloff()).toBe(true);
  expect(source.components.propagator).toBeUndefined();
  const stone = testItem({ itemId: 'heatrock', count: 1, temperature: { current: 6 } });
  configureHeatRockEntity(stone);
  stone.BindTemperatureWorld({
    temperature: createSignal(35),
    unitScale: TILE_SIZE / 4,
    findHeaters: (position, radius, ignoredTags) =>
      TheSim.FindEntities(position.x, position.y, position.z, radius, ['HASHEATER'], ignoredTags) as never,
  });
  const temperature = stone.components.temperature!,
    rock = stone.getComponent<HeatRock>('heatrock')!;
  try {
    expect(rock.range.value).toBe(2);
    // update.lua 270-275: an entity that started updating joins UpdatingEnts after the update it started in.
    Update(0);
    Update(1);
    expect(temperature.GetCurrent()).toBe(5);
    expect(rock.range.value).toBe(1);
    // Cold-source falloff is relative to overheattemp 70: (-100 - 70) * .75 + 70 = -57.5.
    stone.transform.setPosition((5 * TILE_SIZE) / 4, 0, 0);
    temperature.SetTemperature(-11.25); // Equilibrium between ambient 35 and cooling target -57.5.
    Update(1);
    expect(temperature.GetCurrent()).toBe(-11.25);
    stone.transform.setPosition((10 * TILE_SIZE) / 4, 0, 0);
    Update(1);
    expect(temperature.GetCurrent()).toBeCloseTo(-11.05);
    awake.set(false);
    await settle();
    expect(star.status.value).toBe('asleep');
    expect(source.components.heater).toBe(heater);
    awake.set(true);
    await settle();
    expect(
      TheSim.FindEntities(star.position.x, star.position.y, star.position.z, 1, ['HASHEATER'])[0].components.heater,
    ).toBe(heater);
    stone.transform.setPosition(0, 0, 0);
    temperature.SetTemperature(5);
    star.components.hauntable!.DoHaunt(haunter);
    Update(1);
    expect(temperature.GetCurrent()).toBe(4);
    update(1.01);
    expect(source.hasTag('HASHEATER')).toBe(false);
    expect(TheSim.FindEntities(star.position.x, star.position.y, star.position.z, 1, ['HASHEATER'])).toEqual([]);
    Update(1);
    expect(temperature.GetCurrent()).toBeCloseTo(4.2);
  } finally {
    stone.destroy();
  }
});

it('spawns world lights through console definitions and saves and reloads their identity, position and settled lifetime', async () => {
  const position = new THREE.Vector3(6, 7, 9);
  const createRegistry = () => {
    const registry = new EntityRegistry([], undefined, () => position);
    const displays = new PrefabDisplayGroup(new THREE.Scene()),
      manager = prefabManager(displays, '/dst/data/anim', {}, staffLightPrefabs);
    managers.push(manager);
    registry.register(PREFAB_DEFINITIONS.staffLights, {
      restore: (prefabId, record) => manager.restore(prefabId, record),
      debugSpawn: (prefabId, at) => manager.spawn(prefabId, at.clone()),
      exportRecords: () => manager.exportRecords(),
      update: (dt, quaternion) => {
        publishTestCamera(quaternion);
        displays.update(dt);
      },
      dispose: () => manager.dispose(),
    });
    return registry;
  };
  const registry = createRegistry();
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const template = deserializeSave(
    await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    SAVE_CATALOG,
  );
  const spawn = await executeDebugCommand('c_spawn("stafflight"); c_spawn("staffcoldlight")', inventory, prefab =>
    registry.spawn(prefab),
  );
  expect(spawn.ok).toBe(true);
  scheduler.advance(0.25);
  let exported = '';
  const save = await executeDebugCommand('c_save()', inventory, undefined, () => {
    exported = serializeSave(
      template,
      {
        entities: { ...template.world.entities, ...registry.exportRecords() },
        inventory: inventory.exportSaved(),
        playerTransform: { position: [6, 0, 9], rotationY: 0 },
        elapsedSeconds: 0.25,
      },
      SAVE_CATALOG,
    );
  });
  expect(save.ok).toBe(true);
  const saved = deserializeSave(exported, SAVE_CATALOG);
  const records = { stafflight: saved.world.entities.stafflight, staffcoldlight: saved.world.entities.staffcoldlight };
  expect(records.stafflight[0].transform.position).toEqual([6, 0, 9]);
  expect(records.stafflight[0].components.timer!.timers.extinguish).toEqual({
    timeleft: DWARF_STAR_DURATION - 0.25,
    paused: false,
    initial_time: DWARF_STAR_DURATION,
  });
  expect(records.staffcoldlight[0].components.timer!.timers.extinguish.timeleft).toBe(960 - 0.25);
  expect(exported).not.toContain('staffLightState');
  // A source star's own duration is longer than a new one's; the old record shape is no longer read.
  const withTimer = (timer: unknown) => {
    const save = JSON.parse(exported);
    save.world.entities.stafflight[0].components.timer = timer;
    return JSON.stringify(save);
  };
  const source = { timeleft: 1500, paused: false, initial_time: 1680 };
  expect(
    deserializeSave(withTimer({ timers: { extinguish: source } }), SAVE_CATALOG).world.entities.stafflight[0].components
      .timer!.timers.extinguish,
  ).toEqual(source);
  expect(() => deserializeSave(withTimer({ remainingSeconds: 100 }), SAVE_CATALOG)).toThrow();
  expect(() => deserializeSave(withTimer({ timers: {} }), SAVE_CATALOG)).toThrow();
  const soundsBeforeRestore = vi.mocked(PlaySound).mock.calls.length;
  const restored = createRegistry();
  await restored.restoreAll(records);
  expect(restored.exportRecords()).toEqual(records);
  expect(
    vi
      .mocked(PlaySound)
      .mock.calls.slice(soundsBeforeRestore)
      .map(([event]) => event),
  ).toEqual([
    'dontstarve/common/staff_star_LP',
    'dontstarve/common/staff_star_create',
    'dontstarve/common/staff_coldlight_LP',
    'dontstarve/common/staff_star_create',
  ]);
  for (const entity of restored.byEntityId.values()) {
    const star = entity as PrefabInstance;
    expect(star.persists).toBe(true);
    const heater = star.components.heater!;
    expect(
      TheSim.FindEntities(star.position.x, star.position.y, star.position.z, 1, ['HASHEATER']).map(
        found => found.components.heater,
      ),
    ).toContain(heater);
    expect(heater.GetHeat()).toBe(star.prefab === 'stafflight' ? 100 : -100);
    expect(heater.IsEndothermic()).toBe(star.prefab === 'staffcoldlight');
  }
  const stars = [...registry.byEntityId.values(), ...restored.byEntityId.values()] as PrefabInstance[];
  registry.dispose();
  restored.dispose();
  inventory.dispose();
  for (const star of stars) {
    expect(star.hasTag('HASHEATER')).toBe(false);
  }
});
