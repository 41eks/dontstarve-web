import { TheSim } from '../../packages/prefab/src/TheSim';
import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { BoatCollision } from '../../packages/componets/src/boatphysics';
import { COLLISION } from '../../packages/componets/src/physicsState';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import type { Worker } from '../../packages/componets/src/workable';
import { prefabDisplay } from '../../packages/display/src';
import { ROCK_ICE_CONFIG } from '../../packages/prefab/src/generated/rock_ice.schema';
import { ROCK_ICE_TEMPERATURE_CONFIG } from '../../packages/prefab/src/generated/rock_ice_temperature.schema';
import { SHARKBOI_ICE_HAZARD_CONFIG } from '../../packages/prefab/src/generated/sharkboi_ice_hazard.schema';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { RockIceInstance, rockIceRegistration, SetStage } from '../../packages/prefab/src/rock_ice';
import type { RockIceStage, RockIceStageSource } from '../../packages/prefab/src/rock_ice_stages';
import {
  RockIceTemperatureInstance,
  rockIceTemperatureRegistration,
} from '../../packages/prefab/src/rock_ice_temperature';
import {
  SharkboiIceHazardInstance,
  sharkboiIceHazardRegistration,
} from '../../packages/prefab/src/sharkboi_ice_hazard';
import type { EntityPersistData, EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import * as sound from '../../packages/prefab/src/sound';
import type { WorldEvents } from '../../packages/prefab/src/worldContext';
import { EventEmitter, scheduler } from '../../packages/signals/src';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { createGroundItems } from '../../src/scenePrefabs/services';
import rockIceSnapshot from '../../tools/profile/snapshots/rock_ice.json' with { type: 'json' };
import temperatureSnapshot from '../../tools/profile/snapshots/rock_ice_temperature.json' with { type: 'json' };
import hazardSnapshot from '../../tools/profile/snapshots/sharkboi_ice_hazard.json' with { type: 'json' };
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import '../fixtures/resetAnimationAssets';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

type Ice = RockIceInstance | RockIceTemperatureInstance | SharkboiIceHazardInstance;
type Season = 'spring' | 'summer' | 'autumn' | 'winter';
const position = new Vector3(3, 0, -6);
const DAY = 480;
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup({ ocean = false } = {}) {
  cleanups.push(BindTileMapSize(1000));
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const play = vi
    .spyOn(sound, 'PlaySound')
    .mockReturnValue({ stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() });
  const inventory = createPickupInventory();
  const content = bindTestWorld(area.query);
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
    { spawn: vi.fn() },
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
    undefined,
    undefined,
    content.getWatchWorldContent,
  );
  const worldEvents = new EventEmitter<WorldEvents>();
  const temperature = { value: 20 };
  const services = {
    spawnGroundItem: createGroundItems(inventory).spawnGroundItem,
    spawnPrefab: (prefab: string, at: Vector3) => world.prefabs.spawn(prefab, at),
  };
  world.prefabs.register(rockIceRegistration.create({ ...services, secondsUntilNextDay: now => DAY - (now % DAY) }));
  world.prefabs.register(
    rockIceTemperatureRegistration.create({ ...services, getLocalTemperature: () => temperature.value }),
  );
  const fx = { spawn: vi.fn() };
  world.prefabs.register(sharkboiIceHazardRegistration.create({ ...services, worldEvents, fx, isOcean: () => ocean }));
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  registry.registerPrefabs(PREFAB_DEFINITIONS.rockIces);
  registry.registerPrefabs(PREFAB_DEFINITIONS.rockIceTemperatures);
  registry.registerPrefabs(PREFAB_DEFINITIONS.sharkboiIceHazards);
  cleanups.push(() => {
    registry.dispose();
    world.dispose();
    inventory.dispose();
    content.unbind();
    area.dispose();
  });
  return {
    area,
    fetch,
    play,
    content,
    world,
    registry,
    inventory,
    temperature,
    worldEvents,
    fx,
    spawn: (prefab: string) => world.prefabs.spawn(prefab, position) as Ice,
    ices: (prefab: string) => [...world.prefabs.instances(prefab)] as Ice[],
    ice: () => [...world.prefabs.instances('ice')].length,
    command: (text: string, save?: () => void) =>
      executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save),
  };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const saved = (prefab: string, components: EntityPersistData) => ({
  [prefab]: [
    { id: 'ice', transform: { position: position.toArray(), rotationY: 0 }, components },
  ] as EntitySaveRecord[],
});

// ---- The recordings, replayed ----------------------------------------------------------------------------------------

interface Operation {
  readonly entity?: number;
  readonly kind: string;
  readonly target: string;
  readonly name: string;
  readonly args: readonly unknown[];
  readonly source?: { readonly file?: string };
}
interface Step {
  readonly taskAt?: number | readonly [number, number];
  readonly call?: readonly [string, ...unknown[]];
  readonly worker?: string;
  readonly work?: readonly [string, number, number];
  readonly event?: readonly [string, unknown?];
  readonly world?: boolean;
  readonly component?: readonly [string, string, string];
  readonly field?: unknown;
  readonly save?: boolean;
  readonly fixture?: string;
}
interface Recording {
  readonly scenario: {
    readonly name: string;
    readonly asleep?: boolean;
    readonly state?: { readonly seasonprogress: number; readonly temperature?: number } & Readonly<
      Record<`is${Season}`, boolean>
    >;
    readonly findEntitiesCalls?: readonly (readonly unknown[])[];
    readonly steps?: readonly Step[];
  };
  readonly operations: readonly Operation[];
}
const SNAPSHOTS = {
  rock_ice: rockIceSnapshot,
  rock_ice_temperature: temperatureSnapshot,
  sharkboi_ice_hazard: hazardSnapshot,
} as unknown as Readonly<Record<string, { readonly recordings: readonly Recording[] }>>;

/** Recordings of what the port does not have (a client, a dedicated server) or that need no replay (another seed), and
 * those which write a field the engine owns, which their own tests below reach through the game clock or a boat. */
const NOT_REPLAYED = [
  'client',
  'master-dedicated',
  'master-seed-43',
  'master-cycles',
  'master-recently-worked',
  'master-collide',
];

type Trace = unknown[][];

/** Loot is a random count of the same prefab: the replay compares that some dropped, and where. */
function pushLoot(trace: Trace, prefab: string): void {
  if (trace.at(-1)?.[0] !== 'loot') {
    trace.push(['loot', prefab]);
  }
}

/** What the prefab does once its fn has returned, less the engine calls the port has no counterpart of. */
function luaTrace({ operations }: Recording, prefab: string): Trace {
  const hazard = prefab === 'sharkboi_ice_hazard';
  const start = operations.findIndex(op => op.target === 'components.hauntable' && op.name === 'SetOnHauntFn') + 1;
  const trace: Trace = [];
  let splash: number | undefined;
  for (const { entity, kind, target, name, args } of operations.slice(start)) {
    if (kind === 'write' || kind === 'return') {
      if (name === 'persists' && entity === 1) {
        trace.push(['persists', args[0]]);
      }
      continue;
    }
    const who = entity === 1 ? 'ice' : entity === splash ? 'splash' : !hazard && entity === 2 ? 'puddle' : undefined;
    switch (`${target}.${name}`) {
      case 'global.SpawnPrefab':
        splash = (args[1] as { entity: number }).entity;
        break;
      case 'AnimState.PlayAnimation':
        if (who) {
          trace.push(['play', who, args[0]]);
        }
        break;
      case 'AnimState.PushAnimation':
        trace.push(['push', who, args[0], args[1]]);
        break;
      case 'components.lunarhailbuildup.SetTotalWorkAmount':
        trace.push(['hail', args[0]]);
        break;
      case 'components.workable.SetWorkLeft':
        trace.push(['work', args[0]]);
        break;
      case 'components.workable.SetWorkable':
        trace.push(['workable', args[0]]);
        break;
      case 'components.lootdropper.SpawnLootPrefab':
        pushLoot(trace, args[0] as string);
        break;
      case 'components.timer.StartTimer':
        trace.push(['timer', args[0], args[1]]);
        break;
      case 'SoundEmitter.PlaySound':
        trace.push(['sound', args[0]]);
        break;
      case 'inst.AddTag':
      case 'inst.RemoveTag':
        if (args[0] === 'CLASSIFIED') {
          trace.push([name, args[0]]);
        }
        break;
      case 'inst.Remove':
        if (entity === 1) {
          trace.push(['remove']);
        }
        break;
    }
  }
  // The hazard's OnTimerDone starts the timer again on the ice it has just removed, whose components are gone here.
  const removed = trace.findIndex(([what]) => what === 'remove');
  return trace.filter(([what], index) => removed < 0 || index <= removed || what !== 'timer');
}

/** Records the same operations of a ported ice. */
function watch(inst: Ice): Trace {
  const trace: Trace = [];
  const spy = <T extends object, K extends keyof T & string>(target: T, method: K, log: (...args: never[]) => void) => {
    const original = (target[method] as (...args: unknown[]) => unknown).bind(target);
    vi.spyOn(target, method as never).mockImplementation(((...args: unknown[]) => {
      log(...(args as never[]));
      return original(...args);
    }) as never);
  };
  const plays = (who: string, of: PrefabInstance) => {
    spy(of.AnimState, 'PlayAnimation', (clip: string) => trace.push(['play', who, clip]));
    spy(of.AnimState, 'PushAnimation', (clip: string, loop: boolean) => trace.push(['push', who, clip, loop]));
  };
  plays('ice', inst);
  if ('_puddle' in inst) {
    plays('puddle', inst._puddle);
  }
  const { workable, lootdropper, timer } = inst.components;
  spy(workable, 'SetWorkLeft', (work: number) => trace.push(['work', work]));
  spy(workable, 'SetWorkable', (value: boolean) => trace.push(['workable', value]));
  spy(lootdropper, 'SpawnLootPrefab', (prefab: string) => pushLoot(trace, prefab));
  spy(timer, 'StartTimer', (name: string, time: number) => trace.push(['timer', name, time]));
  spy(inst, 'addTag', (tag: string) => tag === 'CLASSIFIED' && trace.push(['AddTag', tag]));
  spy(inst, 'removeTag', (tag: string) => tag === 'CLASSIFIED' && trace.push(['RemoveTag', tag]));
  spy(inst, 'remove', () => trace.push(['remove']));
  spy(inst.SoundEmitter!, 'PlaySound', (path: string) => trace.push(['sound', path]));
  return trace;
}

const replays = Object.entries(SNAPSHOTS).flatMap(([prefab, { recordings }]) =>
  recordings
    .filter(({ scenario }) => !NOT_REPLAYED.includes(scenario.name))
    .map(recording => [prefab, recording.scenario.name, recording] as const),
);

it.each(replays)('%s does what the original does in %s', async (prefab, _name, recording) => {
  const s = await setup();
  const { state, asleep, findEntitiesCalls, steps = [] } = recording.scenario;
  const season = (['spring', 'summer', 'autumn', 'winter'] as const).find(name => state?.[`is${name}`])!;
  s.content.season.set({ season, progress: state!.seasonprogress });
  s.temperature.value = state!.temperature ?? 20;
  const inst = s.spawn(prefab);
  if (asleep) {
    await s.area.visit(new Vector3(400, 0, 400));
    await settle();
  }
  if ('threshold1' in inst) {
    // Each recorded progress falls between the ranges, so any drawn thresholds give the same stage.
    expect(inst.threshold1).toBeGreaterThanOrEqual(ROCK_ICE_CONFIG.thresholds[0][0]);
    expect(inst.threshold3).toBeLessThanOrEqual(ROCK_ICE_CONFIG.thresholds[2][1]);
  }
  const found = findEntitiesCalls?.map(ents => ents.length);
  if (found) {
    vi.spyOn(TheSim, 'FindEntities').mockImplementation(() => new Array(found.shift() ?? 0).fill(inst));
  }
  const trace = watch(inst);
  const played = (fx: PrefabInstance) => {
    const once = fx.sprite.playOnce.bind(fx.sprite);
    vi.spyOn(fx.sprite, 'playOnce').mockImplementation((clip, complete) => {
      trace.push(['play', 'splash', clip]);
      once(clip, complete);
    });
  };
  const spawn = s.world.prefabs.spawn.bind(s.world.prefabs);
  vi.spyOn(s.world.prefabs, 'spawn').mockImplementation((id, at, record, skin) => {
    const made = spawn(id, at, record, skin);
    if (id === 'ice_splash') {
      played(made);
    }
    return made;
  });

  if (prefab === 'sharkboi_ice_hazard' && (season === 'summer' || season === 'autumn')) {
    // The first stage is medium or short at random: the draw that gives the recorded one.
    const first = luaTrace(recording, prefab).find(([what]) => what === 'play')![2];
    vi.spyOn(Math, 'random').mockReturnValue(first === SHARKBOI_ICE_HAZARD_CONFIG.stages.medium.animation ? 0 : 0.9);
  }
  let voiced = false;
  const record = (tags: string): Worker & { IsValid(): boolean } => ({
    hasTag: tag => tags.split(',').includes(tag),
    IsValid: () => true,
    ...(voiced ? { SoundEmitter: { PlaySound: (path: string) => trace.push(['sound', path]) } } : {}),
  });
  const workable = inst.components.workable as unknown as {
    onwork(inst: Ice, worker: Worker, workleft: number, numworks: number): void;
  };
  for (const step of steps) {
    if (step.fixture) {
      voiced = true;
    } else if (step.taskAt !== undefined) {
      scheduler.advance(typeof step.taskAt === 'number' ? step.taskAt : 0);
    } else if (step.call) {
      const [name, ...args] = step.call;
      if (name === 'SetStage') {
        (inst as RockIceTemperatureInstance).SetStage(
          inst as RockIceTemperatureInstance,
          ...(args as [RockIceStage, RockIceStageSource?, boolean?]),
        );
      } else {
        inst.OnLoad!(inst as never, (args[0] ?? {}) as EntityPersistData);
      }
    } else if (step.work) {
      const [, workleft, numworks] = step.work;
      const [, tags] = step.worker!.split(':');
      workable.onwork(inst, record(tags!), workleft, numworks);
    } else if (step.event) {
      const [name, data] = step.event;
      if (step.world) {
        s.worldEvents.emit(name as 'ms_cleanupticksharkboiarena', undefined);
      } else {
        inst.PushEvent(name, data);
      }
    } else if (step.component) {
      inst.components.timer.StopTimer(step.component[2]);
    }
  }
  const expected = luaTrace(recording, prefab).filter(([what]) => what !== 'hail' && what !== 'persists');
  expect(trace).toEqual(expected);
  const lastSave = recording.operations.filter(op => op.kind === 'return' && op.name === 'OnSave').at(-1);
  if (lastSave && steps.at(-1)?.save) {
    const data: EntityPersistData = {};
    inst.OnSave!(inst as never, data);
    expect(JSON.parse(JSON.stringify(data))).toEqual(lastSave.args[0]);
  }
});

// ---- The game's own clock, tiles, boats and saves --------------------------------------------------------------------

it('loads each ice with its stage, tags, clips and art, and keeps them through a tile change', async () => {
  const s = await setup();
  s.content.season.set({ season: 'winter', progress: 0.5 });
  await s.registry.restoreAll({
    ...saved('rock_ice', { stage: 'medium' }),
    ...saved('rock_ice_temperature', { stage: 'short', savedscale: { x: 1.5 } }),
    ...saved('sharkboi_ice_hazard', { stage: 'tall' }),
  });
  scheduler.advance(0.1);
  for (const [config, clip] of [
    [ROCK_ICE_CONFIG, 'med'],
    [ROCK_ICE_TEMPERATURE_CONFIG, 'low'],
    [SHARKBOI_ICE_HAZARD_CONFIG, 'full'],
  ] as const) {
    const [inst] = s.ices(config.prefab);
    for (const tag of [...config.tags, 'blocker', 'SnowCovered']) {
      expect(inst!.hasTag(tag), `${config.prefab} ${tag}`).toBe(true);
    }
    expect(Object.keys(inst!.components)).toEqual(expect.arrayContaining([...config.components]));
    expect(inst!.minimap.icon).toBe(config.minimapIcon);
    await prefabDisplay(inst!.transform.model)!.artLoaded();
    expect(inst!.sprite.sprite.value.clip).toMatchObject({ name: clip, loop: false });
    const puddle = inst instanceof SharkboiIceHazardInstance ? undefined : inst!._puddle;
    expect(puddle?.sprite.currentAnimation).toBe(puddle && clip);

    await s.area.visit(new Vector3(400, 0, 400));
    await settle();
    expect(inst!.status.value).toBe('asleep');
    expect(puddle?.status.value).toBe(puddle && 'asleep');
    await s.area.visit(position);
    await settle();
    expect(inst!.status.value).toBe('active');
    expect(puddle?.status.value).toBe(puddle && 'active');
    expect(inst!.sprite.currentAnimation).toBe(clip);
    expect(inst!.stage).toBe(config.stageOrder.find(name => config.stages[name].animation === clip));
  }
  expect(s.ices('rock_ice_temperature')[0]!.scale.x).toBe(1.5);
  for (const archive of ['ice_boulder.zip', 'ice_puddle.zip', 'snow.zip']) {
    expect(s.fetch).toHaveBeenCalledWith(`/dst/data/anim/${archive}`);
  }
});

it('hides the rock, its snow and its body while only the puddle is left', async () => {
  const s = await setup();
  s.content.season.set({ season: 'winter', progress: 0.5 });
  const inst = s.spawn('rock_ice') as RockIceInstance;
  scheduler.advance(0);
  const mask = () => inst.physics.json.value!.mask;
  expect(mask() & COLLISION.CHARACTERS).toBeTruthy();
  SetStage(inst, 'empty');
  expect(mask()).toBe(0);
  expect(inst.minimap.enabled).toBe(false);
  expect(inst.components.lunarhailbuildup).toBeUndefined();
  expect(inst.no_wet_prefix).toBe(true);
  expect(inst.components.inspectable.GetStatus()).toBe('MELTED');
  expect([...inst.sprite.sprite.value.appearance.values()]).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'layer', layer: 'rock', hidden: true }),
      expect.objectContaining({ kind: 'archive-hidden', symbol: 'snow', hidden: true }),
    ]),
  );
  SetStage(inst, 'tall', 'grow', true);
  expect(mask() & COLLISION.CHARACTERS).toBeTruthy();
  expect(inst.components.lunarhailbuildup).toBeDefined();
});

it('changes rock_ice within three days of a day boundary, half a minute later if it was just mined', async () => {
  const s = await setup();
  s.content.season.set({ season: 'winter', progress: 0.5 });
  const inst = s.spawn('rock_ice') as RockIceInstance;
  SetStage(inst, 'empty');
  scheduler.advance(DAY - 1);
  expect(inst.components.timer.TimerExists('rock_ice_change')).toBe(false);
  scheduler.advance(1);
  const timeleft = inst.components.timer.OnSave()!.timers.rock_ice_change!.timeleft;
  expect(timeleft).toBeGreaterThanOrEqual(ROCK_ICE_CONFIG.changeDelay.min);
  expect(timeleft).toBeLessThanOrEqual(ROCK_ICE_CONFIG.changeDelay.max);
  scheduler.advance(timeleft);
  expect(inst.stage).toBe('short');

  inst.components.timer.StopTimer('rock_ice_change');
  inst.components.timer.StartTimer('rock_ice_change', 5);
  inst.components.workable.WorkedBy({ hasTag: tag => tag === 'character' }, 1);
  scheduler.advance(5);
  scheduler.advance(0);
  expect(inst.stage).toBe('short');
  expect(inst.components.timer.OnSave()!.timers.rock_ice_change!.timeleft).toBe(ROCK_ICE_CONFIG.reschedule.delay);
  scheduler.advance(ROCK_ICE_CONFIG.reschedule.delay);
  expect(inst.stage).toBe('medium');
});

it('floats on the ocean, and a boat that hits it hard enough breaks a stage off', async () => {
  const s = await setup({ ocean: true });
  s.content.season.set({ season: 'winter', progress: 0.5 });
  const inst = s.spawn('sharkboi_ice_hazard') as SharkboiIceHazardInstance;
  scheduler.advance(0);
  expect(inst.stage).toBe('tall');
  expect(inst.components.floater.IsFloating()).toBe(true);
  const boat = {
    hasTag: (tag: string) => tag === 'boat',
    components: { boatphysics: { GetVelocity: () => 1.2, max_velocity: 1.2 } },
  } as unknown as PrefabInstance;
  const hit = (hit_dot_velocity: number) =>
    inst.PushEvent('on_collide', { other: boat, hit_dot_velocity } as BoatCollision);
  hit(0.4);
  scheduler.advance(0);
  expect(inst.stage).toBe('tall');
  hit(1);
  scheduler.advance(0);
  expect(inst.stage).toBe('medium');
  expect(s.ice()).toBeGreaterThan(0);
});

it('spawns each ice by c_spawn, keeps it through c_save, and refuses c_give', async () => {
  const first = await setup();
  first.content.season.set({ season: 'winter', progress: 0.5 });
  const ids = ['rock_ice', 'rock_ice_temperature', 'sharkboi_ice_hazard'];
  expect(await first.command(ids.map(id => `c_spawn("${id}")`).join('; '))).toMatchObject({ ok: true });
  for (const id of ids) {
    expect((await first.command(`c_give("${id}")`)).ok).toBe(false);
  }
  scheduler.advance(0.1);
  // Nothing has given the temperature ice a stage yet, as in the original.
  expect(first.ices('rock_ice_temperature')[0]!.stage).toBeUndefined();
  const cold = first.ices('rock_ice_temperature')[0] as RockIceTemperatureInstance;
  cold.SetStage(cold, 'short');
  const rock = first.ices('rock_ice')[0] as RockIceInstance;
  rock.remove_on_dryup = true;
  first.ices('sharkboi_ice_hazard')[0]!.setScale(1.2);
  let json = '';
  const result = await first.command('c_save()', () => {
    json = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities: first.registry.exportRecords(),
        inventory: first.inventory.exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
  });
  expect(result.ok).toBe(true);
  const { entities } = deserializeSave(json, SAVE_CATALOG).world;
  expect(entities.rock_ice![0]!.components).toMatchObject({ stage: 'tall', remove_on_dryup: true });
  expect(entities.rock_ice_temperature![0]!.components).toMatchObject({ stage: 'short' });
  expect(entities.sharkboi_ice_hazard![0]!.components).toMatchObject({ stage: 'tall', savedscale: { x: 1.2 } });
  expect(entities.ice_puddle).toBeUndefined();

  const second = await setup();
  second.content.season.set({ season: 'summer', progress: 0.5 });
  await second.registry.restoreAll(entities);
  scheduler.advance(0.1);
  for (const [id, clip] of [
    ['rock_ice', 'full'],
    ['rock_ice_temperature', 'low'],
    ['sharkboi_ice_hazard', 'full'],
  ] as const) {
    const [inst] = second.ices(id);
    expect(inst!.entityId).toBe(entities[id]![0]!.id);
    expect(inst!.position.toArray()).toEqual(position.toArray());
    expect(inst!.sprite.currentAnimation).toBe(clip);
  }
  expect((second.ices('rock_ice')[0] as RockIceInstance).remove_on_dryup).toBe(true);
  expect(second.ices('sharkboi_ice_hazard')[0]!.scale.x).toBeCloseTo(1.2);
  const left = (timer: EntityPersistData['timer']) => timer!.timers.updatestage!.timeleft;
  expect(left(second.ices('sharkboi_ice_hazard')[0]!.components.timer.OnSave())).toBeCloseTo(
    left(entities.sharkboi_ice_hazard![0]!.components.timer) - 0.1,
  );
});
