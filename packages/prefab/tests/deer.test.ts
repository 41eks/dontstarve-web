import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { createSignal, scheduler, type WorldSeason } from '@dontstarve-web/signals';
import { World } from 'cannon-es';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { WORLD_SCALE } from '../../animation/src/units';
import type { BehaviourNode } from '../../behaviours/src/behaviourtree';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { DeerHerding } from '../../componets/src/deerherding';
import { DeerHerdSpawner, type DeerHerdSpawnerSave } from '../../componets/src/deerherdspawner';
import { Health } from '../../componets/src/health';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { Workable } from '../../componets/src/workable';
import { addComponent } from '../src/components';
import {
  DEER_BLUE_ID,
  DEER_GROWANTLER_FX_ID,
  DEER_ID as ID,
  DEER_RED_ID,
  DeerInstance,
  deerPrefabs,
  type DeerId,
  type DeerWorld,
} from '../src/deer';
import { deerFxPrefabs, type DeerFxInstance } from '../src/deer_fx';
import { DEER_CONFIG as CONFIG } from '../src/generated/deer.schema';
import { DEER_BLUE_CONFIG } from '../src/generated/deer_blue.schema';
import { DEER_RED_CONFIG } from '../src/generated/deer_red.schema';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';
import { mockItemSpawner, mockSpawnPrefab, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { TheWorld } from '../src/TheWorld';
import { WORLD_TILES } from '../src/turfMap';
import { worldMap } from '../../../tests/fixtures/worldMap';

const position = new Vector3(3, 0, -6);

async function setup(deerherding?: DeerHerding) {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const unbindGrid = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const displays = new PrefabDisplayGroup(new Scene());
  const world = bindTestWorld(area.query);
  const physics = new World();
  const fx = { spawn: vi.fn(), shatter: vi.fn(), collapse: vi.fn() };
  mockWorldFx(fx);
  const spawnLoot = vi.fn((_prefab: string, _at: Vector3) => undefined);
  mockItemSpawner(spawnLoot);
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics,
  });
  const deerWorld: DeerWorld = {
    physics,
  };
  if (deerherding) {
    TheWorld.AddComponent('deerherding', deerherding);
  }
  prefabs.register(deerPrefabs(deerWorld));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.deer);
  registry.registerPrefabs(PREFAB_DEFINITIONS.gemDeer);
  return {
    area,
    fetch,
    fx,
    player,
    prefabs,
    registry,
    spawnLoot,
    deer(id?: string) {
      const inst = id
        ? prefabs.get(id)
        : [ID, DEER_RED_ID, DEER_BLUE_ID].flatMap(prefab => [...prefabs.instances(prefab)])[0];
      if (!(inst instanceof DeerInstance)) {
        throw new Error('Expected a deer in the shared manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      player.remove();
      world.unbind();
      area.dispose();
      unbindGrid();
    },
  };
}
type Context = Awaited<ReturnType<typeof setup>>;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const herdoffset = { name: 'herdoffset', x: 1, y: 0, z: -2 };
const saved: EntitySaveRecord = {
  id: 'saved:deer',
  transform: { position: [3, 0, -6], rotationY: 0 },
  components: {
    health: { health: 500, maxhealth: CONFIG.health },
    knownlocations: { locations: [herdoffset] },
    hasantler: 2,
  },
};

it('loads a saved deer with its antler, tags and art, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  // SGdeer.lua 107: no grazing.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    await context.registry.restoreAll({ [ID]: [saved] });
    const deer = context.deer('saved:deer');
    deer.StopBrain('test');
    const clip = () => deer.sprite.sprite.value.clip;
    const antler = () => {
      const { hiddenSymbols, symbolOverrides } = deer.AnimState.json.value as never as Record<string, unknown>;
      return JSON.stringify([hiddenSymbols, symbolOverrides]);
    };
    expect(deer.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(deer.sg.stateName).toBe('idle');
    expect(clip()).toMatchObject({ name: CONFIG.initialClip });
    await vi.waitFor(() => expect(deer.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ bank: CONFIG.bank, buildArchives: expect.arrayContaining([CONFIG.build]) }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining(
        [CONFIG.archives[1], CONFIG.archives[2], CONFIG.build].map(archive => `/dst/data/anim/${archive}`),
      ),
    );
    const look = antler();

    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(deer.status.value).toBe('asleep'));
    scheduler.advance(1);
    await context.area.visit(position);
    await vi.waitFor(() => expect(deer.status.value).toBe('active'));
    expect(clip()).toMatchObject({ name: CONFIG.initialClip });
    expect(antler()).toBe(look);
    expect(deer.hasantler).toBe(2);
    expect(deer.components.health.currenthealth).toBe(500);
    expect(deer.components.knownlocations.GetLocation('herdoffset')).toMatchObject({ x: 1, y: 0, z: -2 });
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const deer = context.deer();
    id = deer.entityId!;
    deer.components.health.DoDelta(-300);
    deer.components.knownlocations.RememberLocation('herdoffset', herdoffset);
    deer.PushEvent('queuegrowantler');
    deer.PushEvent('deerherdmigration');

    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    const command = await executeDebugCommand('c_save()', inventory, undefined, () => {
      const json = serializeSave(
        template,
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: scheduler.now,
          deerherding: { herdlocation: { x: -4, z: 7 }, grazetimer: 12, isgrazing: true },
          deerherdspawner: { _prevherdsummonday: 3, _activedeer: [id] },
        },
        SAVE_CATALOG,
      );
      const { world } = deserializeSave(json, SAVE_CATALOG);
      entities = world.entities;
      expect(world.systems.deerherding).toEqual({
        herdlocation: { x: -4, z: 7 },
        grazetimer: 12,
        isgrazing: true,
      });
      expect(world.systems.deerherdspawner).toEqual({ _prevherdsummonday: 3, _activedeer: [id] });
    });
    expect(command.ok).toBe(true);
    expect(entities[ID]).toHaveLength(1);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [ID]: entities[ID] as EntitySaveRecord[] });
    const deer = restored.deer(id);
    expect(deer.position.toArray()).toEqual(position.toArray());
    expect(deer.components.health.currenthealth).toBe(CONFIG.health - 300);
    expect(deer.components.knownlocations.GetLocation('herdoffset')).toMatchObject({ x: 1, y: 0, z: -2 });
    expect(deer.components.timer.TimerExists('growantler')).toBe(true);
    expect(deer.migrating).toBe(true);
    expect(deer.hasantler).toBeUndefined();
    expect(deer.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.initialClip });
  } finally {
    restored.dispose();
  }
});

const GEMS = [
  [DEER_RED_ID, DEER_RED_CONFIG],
  [DEER_BLUE_ID, DEER_BLUE_CONFIG],
] as const;
it.each(GEMS)(
  'loads a saved %s with its gem, keeper and cooldown, and is the same after its tile sleeps',
  async (id, config) => {
    const context = await setup();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      // klaus.lua is not ported: a pigman's place is taken by another deer as the one it tracks.
      const keeper = { ...saved, id: '7', components: { health: { health: 500, maxhealth: 700 } } };
      const record: EntitySaveRecord = {
        id: 'saved:gem',
        transform: { position: [3, 0, -6], rotationY: 0 },
        components: {
          health: { health: 900, maxhealth: config.health },
          knownlocations: { locations: [{ ...herdoffset, name: 'keeperoffset' }] },
          timer: { timers: { deercast_cd: { timeleft: 5, paused: false, initial_time: config.cast.cooldown } } },
          entitytracker: { entities: [{ name: 'keeper', GUID: '7' }] },
        },
      };
      await context.registry.restoreAll({ [ID]: [keeper], [id]: [record] });
      const deer = context.deer('saved:gem');
      const check = () => {
        expect(deer.listTags()).toEqual(expect.arrayContaining([...config.tags]));
        expect(deer.sprite.sprite.value.clip).toMatchObject({ name: config.initialClip });
        expect(deer.AnimState.json.value.overrides.size).toBe(config.symbols.length);
        expect(deer.components.health.currenthealth).toBe(900);
        expect(deer.components.health.maxhealth).toBe(config.health);
        expect(deer.components.timer.TimerExists('deercast_cd')).toBe(true);
        expect(deer.components.entitytracker!.GetEntity('keeper')).toBe(context.deer('7'));
        expect(deer.components.knownlocations.GetLocation('keeperoffset')).toMatchObject({ x: 1, y: 0, z: -2 });
      };
      expect(deer.nameoverride).toBe(config.nameOverride);
      expect([deer.components.burnable !== undefined, deer.components.freezable !== undefined]).toEqual(
        id === DEER_RED_ID ? [false, true] : [true, false],
      );
      deer.StopBrain('test');
      await vi.waitFor(() => expect(deer.sprite.loaded).toBe(true));
      check();
      await context.area.visit(new Vector3(250, 0, 250));
      await vi.waitFor(() => expect(deer.status.value).toBe('asleep'));
      scheduler.advance(1);
      await context.area.visit(position);
      await vi.waitFor(() => expect(deer.status.value).toBe('active'));
      check();
    } finally {
      context.dispose();
    }
  },
);

it.each(GEMS)('spawns %s with c_spawn, refuses c_give, and comes back through c_save', async (prefab, config) => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    expect((await executeDebugCommand(`c_spawn("${prefab}")`, inventory, p => context.registry.spawn(p))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand(`c_give("${prefab}")`, inventory)).ok).toBe(false);
    const deer = context.deer();
    id = deer.entityId!;
    deer.components.health.DoDelta(-300);
    deer.SetEngaged!(deer, true);
    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    const command = await executeDebugCommand('c_save()', inventory, undefined, () => {
      const json = serializeSave(
        template,
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: scheduler.now,
        },
        SAVE_CATALOG,
      );
      entities = deserializeSave(json, SAVE_CATALOG).world.entities;
    });
    expect(command.ok).toBe(true);
    expect(entities[prefab]).toHaveLength(1);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [prefab]: entities[prefab] as EntitySaveRecord[] });
    const deer = restored.deer(id);
    expect(deer.prefab).toBe(prefab);
    expect(deer.position.toArray()).toEqual(position.toArray());
    expect(deer.components.health.currenthealth).toBe(config.health - 300);
    expect(deer.components.timer.GetTimeLeft('deercast_cd')).toBeCloseTo(config.cast.firstCooldown);
    expect(deer.sprite.sprite.value.clip).toMatchObject({ name: config.initialClip });
  } finally {
    restored.dispose();
  }
});

it.each(GEMS)('draws the charge and the gem of %s wherever it stands', async prefab => {
  const context = await setup();
  context.prefabs.register(deerFxPrefabs());
  const far = new Vector3(250, 0, 250);
  try {
    await context.area.visit(far);
    const deer = context.prefabs.spawn(prefab, far) as DeerInstance;
    deer.StopBrain('test');
    await vi.waitFor(() => expect(deer.sprite.loaded).toBe(true));
    deer.sg.goToState('magic_pre' as never, [deer] as never);
    const charge = prefab === DEER_RED_ID ? 'deer_fire_charge' : 'deer_ice_charge';
    const fx = [...context.prefabs.instances(charge)][0];
    // Its Follower writes where the antler is from the deer, which is no place in the world.
    fx.setPosition(0.5, 1, 0);
    fx.tileTracker.sync();
    await Promise.resolve();
    expect(fx.status.value).toBe('active');

    deer.sg.goToState('unshackle' as never);
    for (let i = 0; i < 300 && !deer.isRemoved; i++) {
      scheduler.advance(1 / 30);
      Update(1 / 30);
    }
    expect(deer.isRemoved).toBe(true);
    const [gem, at] = context.spawnLoot.mock.calls.at(-1)!;
    expect(gem).toBe(prefab === DEER_RED_ID ? 'redgem' : 'bluegem');
    expect(at).toMatchObject({ x: far.x, z: far.z });
  } finally {
    context.dispose();
  }
});

it('sinks where the land ends, and is washed ashore', async () => {
  const context = await setup();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const land = (x: number) => x > 50 * WORLD_SCALE;
  worldMap({
    IsVisualGroundAtPoint: land,
    GetTileAtPoint: x => (land(x) ? WORLD_TILES.GRASS : WORLD_TILES.OCEAN_ROUGH),
  });
  TheWorld.AddComponent('playerspawner', { GetAnySpawnPoint: () => [100 * WORLD_SCALE, 0, 0] });
  try {
    const deer = context.prefabs.spawn(DEER_RED_ID, position) as DeerInstance;
    const states: string[] = [];
    const sg = deer.sg as unknown as { enterState(name: string, params: unknown): void };
    const enterState = sg.enterState.bind(sg);
    sg.enterState = (name, params) => {
      states.push(name);
      enterState(name, params);
    };
    // drownable.lua 8: it can sink from the tick after it is made.
    scheduler.advance(1 / 30);
    expect(deer.components.drownable.CheckDrownable()).toBe(true);
    for (let i = 0; i < 300 && !(states.includes('washed_ashore') && states.at(-1) === 'idle'); i++) {
      scheduler.advance(1 / 30);
      Update(1 / 30);
    }
    expect(states.slice(states.indexOf('sink'))).toEqual(['sink', 'washed_ashore', 'idle']);
    expect(Math.abs(deer.getPosition().x / WORLD_SCALE - 100)).toBeLessThan(10);
  } finally {
    context.dispose();
  }
});

/** TheWorld for the two herd components. */
function herdWorld() {
  const season = createSignal<{ season: WorldSeason }>({ season: 'autumn' });
  const deerherding = new DeerHerding({
    StartUpdatingComponent: () => undefined,
  });
  const spawner = () => TheWorld.AddComponent('deerherdspawner', new DeerHerdSpawner({ season, cycles: () => 5 }));
  return { deerherding, season, spawner };
}

it('keeps a saved herd together, shares its attackers, grazes and roams, and leaves in winter', async () => {
  const context: { current?: Context } = {};
  const world = herdWorld();
  context.current = await setup(world.deerherding);
  const { prefabs, registry } = context.current;
  const spawner = world.spawner();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    const records = [0, 1, 2].map(i => ({
      ...saved,
      id: `herd:${i}`,
      transform: { position: [3 + i, 0, -6] as [number, number, number], rotationY: 0 },
    }));
    await registry.restoreAll({ [ID]: records });
    const data: DeerHerdSpawnerSave = { _prevherdsummonday: 4, _activedeer: records.map(r => r.id) };
    spawner.OnLoad(data);
    world.deerherding.OnLoad({ herdlocation: { x: 4, z: -6 }, grazetimer: 1, isgrazing: true });
    spawner.LoadPostPass(id => prefabs.get(id), data);
    world.deerherding.LoadPostPass();
    spawner.OnPostInit();
    const [first, second, third] = records.map(r => prefabs.get(r.id) as DeerInstance);
    expect([...spawner.GetDeer().keys()]).toEqual([first, second, third]);

    // Lua 201-209, 239-241: the grazing timer ends, and the roaming herd is given a new place.
    const before = world.deerherding.herdlocation.clone();
    scheduler.advance(3);
    world.deerherding.OnUpdate(1.1);
    expect(world.deerherding.isgrazing).toBe(false);
    expect(world.deerherding.herdlocation.distanceTo(before)).toBeGreaterThan(0);

    // Lua 59-66: the members nearby take the same target, and a dead one does not. It spooks the herd.
    vi.spyOn(third.components.health, 'IsDead').mockReturnValue(true);
    const wolf = new PrefabInstance('wolf', new SpriteState({ name: '', none: true })) as Actor;
    addComponent(wolf, 'health', Health).SetMaxHealth(100);
    addComponent(wolf, 'combat', Combat);
    wolf.copyPosition(position);
    prefabs.track(wolf);
    first.PushEvent('attacked', { attacker: wolf, damage: 1 } as never);
    expect(first.components.combat.target).toBe(wolf);
    expect(second.components.combat.target).toBe(wolf);
    expect(third.components.combat.target).toBeUndefined();
    world.deerherding.OnUpdate(0.1);
    expect(world.deerherding.isspooked).toBe(true);

    // deerherdspawner.lua 181-204: winter queues the migration and grows the antlers of those without one.
    first.SetAntlered(first, undefined, false);
    world.season.set({ season: 'winter' });
    await Promise.resolve();
    expect(first.components.timer.TimerExists('growantler')).toBe(true);
    expect(second.components.timer.TimerExists('growantler')).toBe(false);
    const { _timetomigrate } = spawner.OnSave();
    expect(_timetomigrate).toBeGreaterThan(0);
    scheduler.advance(_timetomigrate! + 1);
    expect(first.migrating).toBe(true);
    second.remove();
    expect(spawner.OnSave()._activedeer).not.toContain('herd:1');
  } finally {
    spawner.dispose();
    context.current.dispose();
  }
}, 20000);

type Triple = [number, number, number];
type Actor = PrefabInstance & {
  readonly components: PrefabInstance['components'] & { workable?: Workable; health?: Health; combat?: Combat };
};
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  animationDone?: 'animover';
  random?: number;
  goToState?: string;
  instanceCall?: 'OnUpdateOffset';
  args?: [{ vector: Triple }];
  moveTarget?: [string, ...Triple];
  target?: string;
  collide?: string;
  velocity?: Triple;
  run?: string[];
}
interface Operation {
  kind: string;
  name: string;
  entity: number;
  tick: number;
  target?: string;
  args: unknown[];
  returns?: unknown[];
  function?: { name?: string; file: string; startLine: number };
}
interface Recording {
  scenario: {
    name: string;
    queries?: { freezable?: { IsFrozen: boolean } };
    players?: { position: Triple }[];
    specialEvent?: string;
    steps?: { fixture?: string; call?: [string, number, boolean]; run?: string[] }[];
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      entities?: {
        id: string;
        position: Triple;
        tags: string[];
        health?: { dead?: boolean };
        combat?: { target?: string };
        workable?: string;
      }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const recorded = async (prefab: DeerId): Promise<Recording[]> =>
  JSON.parse(await readFile(new URL(`../../../tools/profile/snapshots/${prefab}.json`, import.meta.url), 'utf8'))
    .recordings;

type Timed<T = unknown> = [T, number];
type Visit = [path: string, status: string, tick: number];
const round = (value: number) => Number(value.toFixed(4)) + 0;

/** The herd a scenario's fixture (tools/profile/deer-config.mjs herd) puts the deer in, in DST units. */
function readHerd(fixture: string) {
  const vector = (pattern: RegExp) => new Vector3(...pattern.exec(fixture)![1].split(',').map(Number));
  return {
    location: vector(/Init\(Vector3\(([^)]*)\)/),
    offset: vector(/"herdoffset", Vector3\(([^)]*)\)/),
    grazing: fixture.includes('isgrazing = true'),
  };
}

/** Drives the TS deer with a scenario's steps; what it does is recorded per tick, as the Lua recording is. */
async function replay(prefab: DeerId, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const fixture = scenario.steps?.find(step => step.fixture)?.fixture;
  const herd = fixture?.includes('Init(') ? readHerd(fixture) : undefined;
  const holder: { context?: Context } = {};
  const deerherding = herd && herdWorld().deerherding;
  const context = (holder.context = await setup(deerherding));
  let tick = 0;
  const targets = new Map<string, Actor>();
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  scheduler.advance(input.startTick * dt);
  const entities = [
    ...(scenario.players ?? []).map((p, i) => ({ id: `player${i}`, position: p.position, tags: ['player'] })),
    ...(input.entities ?? []),
  ];
  for (const e of entities as NonNullable<typeof input.entities>) {
    const actor: Actor =
      e.id === 'player0' ? context.player : new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
    actor.copyPosition(at(e.position));
    // entitytracker holds what has a GUID.
    actor.entityId ??= e.id;
    context.prefabs.track(actor);
    e.tags.forEach(tag => actor.addTag(tag));
    if (e.health) {
      addComponent(actor, 'health', Health).SetMaxHealth(10000);
      addComponent(actor, 'combat', Combat);
      if (e.health.dead) {
        vi.spyOn(actor.components.health!, 'IsDead').mockReturnValue(true);
      }
    }
    if (e.workable) {
      const workable = addComponent(actor as never, 'workable', Workable as never) as unknown as Workable;
      workable.SetWorkAction(e.workable as never);
      workable.SetWorkLeft(5);
    }
    targets.set(e.id, actor);
  }
  for (const { id, combat } of input.entities ?? []) {
    if (combat?.target !== undefined) {
      targets.get(id)!.components.combat!.SetTarget(targets.get(combat.target) as never);
    }
  }
  const random = vi.spyOn(Math, 'random').mockReturnValue(input.random);
  let done = false;
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const animations: [string, string, boolean][] = [];
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
    animations.push(['PlayAnimation', clip, loop === true]);
    play.call(this, clip, loop);
    this.pause();
  });
  const push = AnimPlayback.prototype.PushAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    animations.push(['PushAnimation', clip, loop === true]);
    push.call(this, clip, loop);
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  const sounds: { value: string; tick: number; states: number }[] = [];
  const emitter: { own?: SoundEmitter } = {};
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, path: string) {
    if (this === emitter.own) {
      sounds.push({ value: path, tick, states: states.length });
    }
  } as never);
  const calls: { call: LuaCall; tick: number; states: number }[] = [];
  const states: Timed<string>[] = [];
  const visits: Visit[] = [];
  const stop = traceLuaCalls(call => calls.push({ call, tick, states: states.length }));
  const inst = context.prefabs.spawn(prefab, position) as DeerInstance;
  emitter.own = inst.SoundEmitter;
  inst.animstate.pause();
  const idOf = (x: unknown) => (x === inst ? 'inst' : [...targets].find(([, e]) => e === x)?.[0]);

  if (herd) {
    deerherding!.Init(herd.location.multiplyScalar(WORLD_SCALE).add(position), {
      GetDeer: () => new Map([[inst, true]]),
    });
    deerherding!.isgrazing = herd.grazing;
    inst.components.knownlocations.RememberLocation('herdoffset', herd.offset.multiplyScalar(WORLD_SCALE));
  }
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  } else {
    const watch = (node: BehaviourNode, path: string) => {
      const visit = node.Visit.bind(node);
      node.Visit = () => {
        visit();
        visits.push([path, String(node.status), tick]);
      };
      node.children?.forEach((child, i) => watch(child, `${path}.${i + 1}`));
    };
    const brain = inst.brain as unknown as { _Start_Internal(): void };
    const start = brain._Start_Internal.bind(brain);
    vi.spyOn(brain, '_Start_Internal').mockImplementation(() => {
      start();
      watch(inst.brain!.bt!.root, '1');
    });
    if (inst.brain!.bt) {
      watch(inst.brain!.bt.root, '1');
    }
  }
  if (fixture?.includes('shouldavoidmagic = true')) {
    inst.shouldavoidmagic = true;
  }
  for (const step of scenario.steps ?? []) {
    if (step.call) {
      inst.SetAntlered(inst, step.call[1] as 1 | 2, step.call[2]);
    } else if (step.run) {
      const ghost = new PrefabInstance('ghost', new SpriteState({ name: '', none: true }));
      ghost.addTag('playerghost');
      inst.components.hauntable.DoHaunt(ghost as never);
    }
  }
  if (scenario.queries?.freezable?.IsFrozen) {
    vi.spyOn(inst.components.freezable!, 'IsFrozen').mockReturnValue(true);
  }
  const attacks: Timed[] = [];
  const DoAttack = inst.components.combat.DoAttack.bind(inst.components.combat);
  vi.spyOn(inst.components.combat, 'DoAttack').mockImplementation((target, ...rest) => {
    attacks.push([idOf(target), tick]);
    return DoAttack(target, ...rest);
  });
  const shares: Timed[] = [];
  const ShareTarget = inst.components.combat.ShareTarget.bind(inst.components.combat);
  vi.spyOn(inst.components.combat, 'ShareTarget').mockImplementation((target, range, fn, max, ...rest) => {
    shares.push([[idOf(target), range / WORLD_SCALE, max], tick]);
    return ShareTarget(target, range, fn, max, ...rest);
  });
  const worked: Timed[] = [];
  for (const [id, actor] of targets) {
    const workable = actor.components.workable;
    if (workable) {
      vi.spyOn(workable, 'WorkedBy').mockImplementation(((_worker: unknown, amount: number) => {
        worked.push([[id, amount], tick]);
      }) as never);
    }
  }
  let velocity: Triple | undefined;
  const GetVelocity = inst.physics.GetVelocity.bind(inst.physics);
  vi.spyOn(inst.physics, 'GetVelocity').mockImplementation(() => velocity ?? GetVelocity());
  const spawned: Timed<string>[] = [];
  /** What the charge and the circles are told. */
  const fx: Timed[] = [];
  const standIn = (name: string, where: Vector3) => {
    spawned.push([name, tick]);
    if (prefab === ID) {
      return context.prefabs.spawn(name, where);
    }
    // A stand-in, as in the recording: gemDeerScenes.test.ts has the real ones.
    const stub = new PrefabInstance(name, new SpriteState({ name: '', none: true })) as DeerFxInstance;
    if (where) {
      stub.copyPosition(where);
    }
    stub.KillFX = anim => void fx.push([['KillFX', anim], tick]);
    stub.TriggerFX = () => void fx.push([['TriggerFX', undefined], tick]);
    if (name === ID) {
      const goToState = (state: string) => void fx.push([['GoToState', state], tick]);
      (stub as unknown as { sg: { goToState: typeof goToState } }).sg = { goToState };
    }
    return stub;
  };
  mockSpawnPrefab(standIn);
  if (prefab !== ID) {
    mockItemSpawner(standIn);
  }
  const timers: Timed[] = [];
  const { timer } = inst.components;
  const [StartTimer, StopTimer] = [timer.StartTimer.bind(timer), timer.StopTimer.bind(timer)];
  vi.spyOn(timer, 'StartTimer').mockImplementation((name, time, ...rest) => {
    timers.push([['StartTimer', name, time], tick]);
    return StartTimer(name, time, ...rest);
  });
  vi.spyOn(timer, 'StopTimer').mockImplementation(name => {
    timers.push([['StopTimer', name], tick]);
    return StopTimer(name);
  });
  animations.length = 0;
  sounds.length = 0;
  calls.length = 0;
  visits.length = 0;
  // Recorded as it is entered: onNewState comes after onenter, so after the state an onenter goes on to.
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    states.push([name, tick]);
    enterState(name, params);
  };
  inst.sg.goToState('idle');
  const kept: boolean[] = [];
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        // update.lua: the scheduler and stategraph ticks, and the locomotor's OnUpdate.
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
      }
    } else if (step.event) {
      const data = step.data && { ...step.data };
      for (const key of step.dataTargets ?? []) {
        data![key] = targets.get(String(data![key]));
      }
      inst.PushEvent(step.event as never, data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.random !== undefined) {
      random.mockReturnValue(step.random);
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.collide) {
      velocity = step.velocity!.map(v => v * WORLD_SCALE) as Triple;
      inst.physics.OnCollide(targets.get(step.collide), {} as never); // The callback reads no contact.
      velocity = undefined;
    } else if (step.run) {
      const { combat, sleeper } = inst.components;
      const [, setter] = step.run;
      const verdict =
        setter === 'SetSleepTest'
          ? sleeper.sleeptestfn(inst as never, undefined as never)
          : setter === 'SetWakeTest'
            ? sleeper.waketestfn(inst as never, undefined as never)
            : combat.keeptargetfn!(inst as never, targets.get('player') as never);
      kept.push(verdict as boolean);
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState as 'hit');
    } else if (step.instanceCall) {
      inst[step.instanceCall]!(inst, new Vector3(...step.args![0].vector).multiplyScalar(WORLD_SCALE));
    } else if (step.target) {
      inst.components.combat.SetTarget(targets.get(step.target) as never);
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return {
    context,
    inst,
    targets,
    states,
    animations,
    sounds,
    attacks,
    shares,
    worked,
    spawned,
    fx,
    timers,
    kept,
    calls,
    visits,
    idOf,
    tick,
  };
}

/** The states in order, each entered within 2 ticks of Lua's, or 2 ticks sooner or later after the one before. */
function expectStates(actual: readonly Timed<string>[], expected: readonly Timed<string>[]) {
  expect(actual.map(([state]) => state)).toEqual(expected.map(([state]) => state));
  actual.forEach(([state, at], i) => {
    const off = at - expected[i][1];
    const before = i > 0 ? actual[i - 1][1] - expected[i - 1][1] : 0;
    expect(
      Math.min(Math.abs(off), Math.abs(off - before)),
      `${state} at ${at}, Lua ${expected[i][1]}`,
    ).toBeLessThanOrEqual(2);
  });
}

/** The same values in the same order, each within `within` ticks of Lua's. */
function expectNear(actual: readonly Timed[], expected: readonly Timed[], within = 2) {
  expect(actual.map(([value]) => value)).toEqual(expected.map(([value]) => value));
  actual.forEach(([value, at], i) =>
    expect(
      Math.abs(at - expected[i][1]),
      `${JSON.stringify(value)} at ${at}, Lua ${expected[i][1]}`,
    ).toBeLessThanOrEqual(within),
  );
}

/** Each node's results in order, without the repeats of a node that goes on giving the same one, as in hound.test.ts. */
function results(visits: readonly Visit[], last: number): Record<string, string[]> {
  const nodes: Record<string, string[]> = {};
  for (const [path, status, tick] of visits) {
    if (tick <= last && status !== 'READY' && nodes[path]?.at(-1) !== status) {
      (nodes[path] ??= []).push(status);
    }
  }
  return nodes;
}

/** The port leaves out deerbrain.lua 106, solomentality's sixth child, so Wander is the sixth here. */
function portPath(prefab: DeerId, path: string): string | undefined {
  if (prefab !== ID) {
    return path;
  }
  if (/^1\.3\.6(\.|$)/.test(path)) {
    return undefined;
  }
  return path.replace(/^1\.3\.7(?=\.|$)/, '1.3.6');
}

/** The deer's stategraph and prefab functions, compared call for call: name, arguments, returns and state. */
const GRAPH_FUNCTIONS = new Set([
  ...['DoChainSound', 'DoChainIdleSound', 'DoBellSound', 'DoBellIdleSound', 'DoFootstep', 'DoNothing', 'hit'],
  ...['OnAttacked', 'OnCollide', 'OnShedAntler', 'ShowAntler', 'ValidShedAntlerTarget'],
  ...['ontimerdone', 'setantlered', 'onattacked', 'try_electrocute_onattacked', 'try_electrocute_onevent'],
  ...['try_goto_electrocute_state', 'attack_can_electrocute', 'update_hit_recovery_delay', 'hit_recovery_delay'],
  ...['ClearStatusAilments', 'update_electrocute_recovery_delay'],
  ...['FindCastTargets', 'NoSpellOverlap', 'SpawnSpell', 'SpawnSpells', 'DoCast', 'OnNewTarget', 'SetEngaged'],
  ...['GemmedOnAttacked', 'OnGotCommander', 'OnLostCommander', 'OnUpdateOffset'],
]);
/** The brain's and the herd's, compared by what each was asked and answered, without repeats of the same answer. */
const BRAIN_FUNCTIONS = new Set([
  ...['ResetData', 'GetAlertTargetFn', 'KeepAlertTargetFn', 'GetNonHerdingFaceTargetFn', 'GetLocationInHerd'],
  ...['KeepNonHerdingFaceTargetFn', 'GetGrazingLocation', 'GetGrazingAngle', 'IsHerdGrazing', 'GetRunAwayTarget'],
  ...['function@96', 'function@97', 'function@116', 'function@128', 'function@130'],
  ...['ShouldPanic', 'ShouldChase', 'ShouldResetCombat', 'ShouldUnshackle', 'IsFarFromKeeper', 'GetFaceTargetFn'],
  ...['GetKeeper', 'GetKeeperPos', 'GetKeeperOffset', 'GetSlavePos', 'IsDeadKeeper', 'GemmedRetargetFn'],
  ...['IsActiveInHerd', 'SetHerdAlertTarget', 'GetClosestHerdAlertTarget', 'HerdHasAlertTarget'],
]);
const HERDING_LINES: Record<number, string> = {
  121: 'IsActiveInHerd',
  252: 'SetHerdAlertTarget',
  264: 'GetClosestHerdAlertTarget',
  279: 'HerdHasAlertTarget',
};

/** The name the port traces a recorded function by. */
function luaName({ function: fn }: Operation): string | undefined {
  if (fn!.file === 'components/deerherding.lua') {
    return HERDING_LINES[fn!.startLine];
  }
  if (fn!.file === 'stategraphs/SGdeer.lua' && fn!.startLine === 648) {
    return 'hit';
  }
  return fn!.name ?? (/^brains\/deer(gemmed)?brain\.lua$/.test(fn!.file) ? `function@${fn!.startLine}` : undefined);
}

/** A recorded value as the replay names it: an entity by its id, a vector in DST units. */
function luaValue(value: unknown, players: number, self: number): unknown {
  const v = value as { kind?: string; id?: string; entity?: number; x: number; y: number; z: number } | undefined;
  if (Array.isArray(value)) {
    return value.map(v => luaValue(v, players, self));
  }
  // An empty table.
  if (typeof value === 'object' && value !== null && Object.keys(value).length === 0) {
    return [];
  }
  switch (v?.kind) {
    case 'nil':
      return null;
    case 'entity':
      return v.id;
    case 'reference':
      return v.entity === self ? 'inst' : v.entity! <= players ? `player${v.entity! - 1}` : 'other';
    case 'Vector3':
      return [v.x, v.y, v.z].map(round);
    default:
      return typeof v === 'number' ? round(v) : (v ?? null);
  }
}

const recordings = (
  await Promise.all(
    [ID, DEER_RED_ID, DEER_BLUE_ID].map(async prefab =>
      (await recorded(prefab)).filter(r => r.replay).map(r => [prefab, r.scenario.name, r] as const),
    ),
  )
).flat();
it.each(recordings)('replays %s %s as the Lua recording does', async (prefab, name, recording) => {
  const run = await replay(prefab, recording);
  const { context, inst } = run;
  try {
    const self = recording.replay!.operations.find(o => o.kind === 'transition')!.entity;
    const entered = recording.replay!.operations.filter(o => o.kind === 'transition' && o.name !== 'init');
    // A looping state restarts by its timeout each time, and the float sums above are a tick later on every one: a
    // recorded tick is taken from the state it falls in.
    const aligned = (tick: number) => {
      const i = entered.findLastIndex(o => o.tick <= tick);
      return run.states[i] === undefined ? tick : tick - entered[i].tick + run.states[i][1];
    };
    const operations = recording.replay!.operations.map(o => ({ ...o, tick: aligned(o.tick) }));
    const own = operations.filter(o => o.entity === self);
    const lcalls = (target: string, ...names: string[]) =>
      own.filter(o => o.kind === 'call' && o.target === target && names.includes(o.name));
    const id = (value: unknown) => {
      const v = value as { id?: string; kind?: string } | undefined;
      return v?.kind === 'nil' ? undefined : (v?.id ?? value);
    };

    // Lua's timeouts and timeline frames compare float sums of dt, which reach a frame's time on its tick or the next;
    // stategraph.ts compares them with an epsilon, on the tick. The order holds.
    // init is the graph's constructor state, entered at spawn here.
    expectStates(
      run.states,
      entered.map(o => [o.name, o.tick]),
    );
    expect(run.animations).toEqual(
      lcalls('AnimState', 'PlayAnimation', 'PushAnimation').map(o => [o.name, o.args[0], o.args[1] === true]),
    );
    // Not ported: the Winter's Feast, when the bells ring as well.
    const feast = recording.scenario.specialEvent !== undefined;
    const luaSounds: typeof run.sounds = [];
    let sounding = 0;
    for (const o of own) {
      if (o.kind === 'transition' && o.name !== 'init') {
        sounding++;
      } else if (o.kind === 'call' && o.name === 'PlaySound' && !(feast && /deer\/bell/.test(String(o.args[0])))) {
        luaSounds.push({ value: String(o.args[0]), tick: o.tick, states: sounding });
      }
    }
    /** When the state entered as the nth ends, on the side where it is shorter: a chase ends by the clock. */
    const endOf = (state: number) => {
      const end = run.states[state]?.[1] ?? run.tick;
      const [from, to] = [entered[state - 1], entered[state]];
      return from && to ? Math.min(end, run.states[state - 1][1] + to.tick - from.tick) : end;
    };
    for (let state = 0; state <= run.states.length; state++) {
      const [port, source] = [run.sounds, luaSounds].map(sounds => sounds.filter(sound => sound.states === state));
      const both = Math.min(port.length, source.length);
      const timed = (sounds: typeof port) => sounds.slice(0, both).map(({ value, tick }): Timed => [value, tick]);
      // A state's own frame a tick apart, on top of the state's two.
      expectNear(timed(port), timed(source), 3);
      // A frame on the last ticks of its state, or of the replay, may fall on either side of its end.
      const end = endOf(state);
      for (const { value, tick } of [...port.slice(both), ...source.slice(both)]) {
        expect(tick, `${value} on one side only`).toBeGreaterThanOrEqual(end - 3);
      }
    }
    expectNear(
      run.attacks,
      lcalls('components.combat', 'DoAttack').map(o => [id(o.args[0]), o.tick]),
    );
    expectNear(
      run.shares,
      lcalls('components.combat', 'ShareTarget').map(o => [[id(o.args[0]), o.args[1], o.args[2]], o.tick]),
    );
    expectNear(
      run.worked,
      own.filter(o => o.name === 'WorkedBy').map(o => [[o.target!.split('.')[1], o.args[1]], o.tick]),
    );
    expectNear(
      // The recording has no loot but what the graph asks for by name.
      run.spawned.filter(([spawned]) => spawned !== 'meat'),
      // Recorded on the fx it makes.
      operations
        .filter(o =>
          prefab === ID
            ? o.name === 'SpawnPrefab' && o.args[0] === DEER_GROWANTLER_FX_ID
            : // Its sounds and its steps spawn nothing; the gem of its death falls through the lootdropper.
              o.name === 'SpawnPrefab' || o.name === 'SpawnLootPrefab',
        )
        .map(o => [o.args[0], o.tick]),
    );
    if (prefab !== ID) {
      expectNear(
        run.fx,
        operations
          .filter(o => ['KillFX', 'TriggerFX'].includes(o.name) || (o.name === 'GoToState' && o.entity !== self))
          .map(o => [[o.name, id(o.args[0])], o.tick]),
      );
      expectNear(
        run.timers,
        own
          .filter(o => o.name === 'StartTimer' || o.name === 'StopTimer')
          .map(o => [[o.name, ...o.args.slice(1, 3).filter(arg => typeof arg !== 'object')], o.tick]),
      );
    }
    expect(run.kept).toEqual(own.filter(o => o.kind === 'return').map(o => o.args[0]));

    const last = run.tick - 2;
    expect(results(run.visits, last)).toEqual(
      results(
        own
          .filter(o => o.kind === 'visit')
          .flatMap((o): Visit[] => {
            const { path, after } = o.args[0] as { path: string; after: string };
            const ported = portPath(prefab, path);
            return ported === undefined ? [] : [[ported, after, o.tick]];
          }),
        last,
      ),
    );

    // Function level: names, arguments, returns, and the number of states entered before the call.
    type Called = { name: string; args: unknown[]; returns: unknown; states: number; tick: number };
    const trimmed = (args: unknown[]) => {
      const list = [...args];
      while (list.length && (list.at(-1) === null || list.at(-1) === undefined)) {
        list.pop();
      }
      return list;
    };
    const players = recording.scenario.players?.length ?? 0;
    const value = (v: unknown) => luaValue(v, players, self);
    const luaCalled: Called[] = [];
    let states = 0;
    for (const o of own) {
      if (o.kind === 'transition' && o.name !== 'init') {
        states++;
      } else if (o.kind === 'functionCall') {
        const called = luaName(o);
        if (called !== undefined && called !== 'KeepTargetFn') {
          const args = o.function!.file === 'components/deerherding.lua' ? o.args.slice(1) : o.args;
          luaCalled.push({
            name: called,
            args: trimmed(args.map(value)),
            returns: value(o.returns?.[0]),
            states,
            tick: o.tick,
          });
        }
      }
    }
    /** Lengths the port keeps in world units; locations are relative to where the replay stands. */
    const plain = (v: unknown): unknown => {
      if (v instanceof PrefabInstance) {
        return run.idOf(v) ?? 'other';
      }
      if (v instanceof Vector3) {
        return v.clone().sub(position).divideScalar(WORLD_SCALE).toArray().map(round);
      }
      if (Array.isArray(v)) {
        return v.map(plain);
      }
      return typeof v === 'number' ? round(v) : (v ?? null);
    };
    /** The places NoSpellOverlap and SpawnSpell take as numbers, and an offset, which stands nowhere. */
    const plainArgs = ({ name: called, args }: LuaCall): unknown[] => {
      const place = (value: unknown, origin: number) => round(((value as number) - origin) / WORLD_SCALE);
      if (called === 'NoSpellOverlap') {
        const [x, y, z, r] = args;
        return [place(x, position.x), y, place(z, position.z), r];
      }
      if (called === 'SpawnSpell') {
        const [inst, x, z] = args;
        return [plain(inst), place(x, position.x), place(z, position.z)];
      }
      return args.map(arg => (called === 'OnUpdateOffset' && arg instanceof Vector3 ? offset(arg) : plain(arg)));
    };
    const offset = (v: Vector3) => v.clone().divideScalar(WORLD_SCALE).toArray().map(round);
    // The recorder lists a function that is itself a timeline callback (FrameEvent(n, DoBellSound)) as `timeline`, and
    // not combat.lua's own calls of keeptargetfn, which run.kept compares.
    const callback = ({ name: called, depth }: LuaCall) =>
      called === 'KeepTargetFn' || (depth === 0 && /^Do(Chain|Bell)(Idle)?Sound$|^DoFootstep$/.test(called));
    const portCalled: Called[] = run.calls
      .filter(({ call }) => !callback(call))
      .map(({ call, ...when }) => ({
        name: call.name,
        args: trimmed(plainArgs(call)),
        returns:
          call.name === 'GetKeeperOffset' && call.returns !== undefined
            ? offset(new Vector3().copy(call.returns as Vector3))
            : plain(call.returns),
        ...when,
      }));
    // State by state: the same calls in order. A frame on the tick its state or the replay ends runs on one side only.
    const graph = (list: Called[], entered: number) =>
      list
        .filter(c => GRAPH_FUNCTIONS.has(c.name) && !(feast && /DoNothing|Bell/.test(c.name)) && c.states === entered)
        .map(({ name: called, args, returns, tick }) => ({
          tick,
          // Event payloads and callbacks are objects of either side.
          call: [
            called,
            args.map(arg => (typeof arg === 'object' && arg !== null && !Array.isArray(arg) ? 'object' : arg)),
            returns,
          ],
        }));
    for (let state = 0; state <= run.states.length; state++) {
      const [port, source] = [graph(portCalled, state), graph(luaCalled, state)];
      const both = Math.min(port.length, source.length);
      const during = `during ${run.states[state - 1]?.[0]} (${state})`;
      expect(
        port.slice(0, both).map(c => c.call),
        during,
      ).toEqual(source.slice(0, both).map(c => c.call));
      const end = endOf(state);
      for (const { call, tick } of [...port.slice(both), ...source.slice(both)]) {
        expect(tick, `${String(call[0])} on one side only, ${during}`).toBeGreaterThanOrEqual(end - 2);
      }
    }
    const answers = (list: Called[]) => {
      const byName: Record<string, unknown[]> = {};
      for (const { name: called, args, returns, tick } of list) {
        if (BRAIN_FUNCTIONS.has(called) && tick <= last) {
          const answered = [
            args.map(arg => (typeof arg === 'object' && !Array.isArray(arg) ? 'object' : arg)),
            returns ?? false,
          ];
          const seen = (byName[called] ??= []);
          if (JSON.stringify(seen.at(-1)) !== JSON.stringify(answered)) {
            seen.push(answered);
          }
        }
      }
      return byName;
    };
    expect(answers(portCalled)).toEqual(answers(luaCalled));

    if (name === 'replay-shed') {
      expect(context.spawnLoot.mock.calls.map(([prefab]) => prefab)).toEqual(['deer_antler2']);
      expect(context.fx.collapse).toHaveBeenCalledOnce();
      expect(inst.hasantler).toBeUndefined();
    } else if (name === 'replay-growantler') {
      expect(inst.hasantler).toBe(2);
    } else if (name === 'replay-death-antler') {
      expect(inst.hasantler).toBeUndefined();
      expect(context.spawnLoot.mock.calls.map(([prefab]) => prefab)).toContain('boneshard');
    }
  } finally {
    context.dispose();
  }
});
