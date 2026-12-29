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
import { DEER_GROWANTLER_FX_ID, DEER_ID as ID, DeerInstance, deerPrefabs, type DeerWorld } from '../src/deer';
import { DEER_CONFIG as CONFIG } from '../src/generated/deer.schema';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';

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
  const spawnLoot = vi.fn((_prefab: string, _at: Vector3) => undefined);
  const { instance: player, display: playerDisplay } = createEmptyEntity('wilson');
  player.addTag('player');
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics,
  });
  const deerWorld: DeerWorld = {
    getWatchWorldContent: world.getWatchWorldContent,
    fx: fx as never,
    physics,
    player: playerDisplay.model,
    isWalkable: () => true,
    spawnLoot: spawnLoot as never,
    spawnPrefab: (prefab, at) => prefabs.spawn(prefab, at),
    deerherding,
  };
  prefabs.register(deerPrefabs(deerWorld));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.deer);
  return {
    area,
    fetch,
    fx,
    player,
    prefabs,
    registry,
    spawnLoot,
    deer(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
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

/** TheWorld for the two herd components, over a context's manager. */
function herdWorld(prefabs: () => PrefabEntityManager<string, PrefabInstance>, players: PrefabInstance[] = []) {
  const season = createSignal<{ season: WorldSeason }>({ season: 'autumn' });
  const near = (at: Vector3, range: number) => players.filter(p => p.position.distanceTo(at) < range);
  const deerherding = new DeerHerding({
    isAboveGroundAtPoint: () => true,
    StartUpdatingComponent: () => undefined,
    FindEntities: (at, radius, must, cant, oneOf) => prefabs().FindEntities(at, radius, must, cant, oneOf),
    FindPlayersInRange: near,
  });
  const spawner = () =>
    new DeerHerdSpawner({
      isAboveGroundAtPoint: () => true,
      deerherding,
      season,
      cycles: () => 5,
      IsAnyPlayerInRange: (at, range) => near(at, range).length > 0,
      SpawnPrefab: (prefab, at) => prefabs().spawn(prefab, at),
    });
  return { deerherding, season, spawner };
}

it('keeps a saved herd together, shares its attackers, grazes and roams, and leaves in winter', async () => {
  const context: { current?: Context } = {};
  const world = herdWorld(() => context.current!.prefabs);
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
    world.deerherding.LoadPostPass(spawner);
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
});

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
    steps?: { fixture?: string; call?: [string, number, boolean]; run?: string[] }[];
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      entities?: { id: string; position: Triple; tags: string[]; health?: object; workable?: string }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/deer.json', import.meta.url), 'utf8'),
);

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
async function replay({ scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const fixture = scenario.steps?.find(step => step.fixture)?.fixture;
  const herd = fixture === undefined ? undefined : readHerd(fixture);
  const holder: { context?: Context } = {};
  const deerherding = herd && herdWorld(() => holder.context!.prefabs).deerherding;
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
    context.prefabs.track(actor);
    e.tags.forEach(tag => actor.addTag(tag));
    if (e.health) {
      addComponent(actor, 'health', Health).SetMaxHealth(10000);
      addComponent(actor, 'combat', Combat);
    }
    if (e.workable) {
      const workable = addComponent(actor as never, 'workable', Workable as never) as unknown as Workable;
      workable.SetWorkAction(e.workable as never);
      workable.SetWorkLeft(5);
    }
    targets.set(e.id, actor);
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
  const sounds: Timed<string>[] = [];
  const emitter: { own?: SoundEmitter } = {};
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, path: string) {
    if (this === emitter.own) {
      sounds.push([path, tick]);
    }
  } as never);
  const calls: { call: LuaCall; tick: number; states: number }[] = [];
  const states: Timed<string>[] = [];
  const visits: Visit[] = [];
  const stop = traceLuaCalls(call => calls.push({ call, tick, states: states.length }));
  const inst = context.prefabs.spawn(ID, position) as DeerInstance;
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
    vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(true);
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
  const spawnPrefab = inst.spawnPrefab;
  inst.spawnPrefab = (prefab, where) => {
    spawned.push([prefab, tick]);
    return spawnPrefab(prefab, where);
  };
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
      kept.push(inst.components.combat.keeptargetfn!(inst as never, targets.get('player') as never));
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
    kept,
    calls,
    visits,
    idOf,
    tick,
  };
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
function portPath(path: string): string | undefined {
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
]);
/** The brain's and the herd's, compared by what each was asked and answered, without repeats of the same answer. */
const BRAIN_FUNCTIONS = new Set([
  ...['ResetData', 'GetAlertTargetFn', 'KeepAlertTargetFn', 'GetNonHerdingFaceTargetFn', 'GetLocationInHerd'],
  ...['KeepNonHerdingFaceTargetFn', 'GetGrazingLocation', 'GetGrazingAngle', 'IsHerdGrazing', 'GetRunAwayTarget'],
  ...['function@96', 'function@97', 'function@116', 'function@128', 'function@130'],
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
  return fn!.name ?? (fn!.file === 'brains/deerbrain.lua' ? `function@${fn!.startLine}` : undefined);
}

/** A recorded value as the replay names it: an entity by its id, a vector in DST units. */
function luaValue(value: unknown, players: number, self: number): unknown {
  const v = value as { kind?: string; id?: string; entity?: number; x: number; y: number; z: number } | undefined;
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

const recordings = lua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const);
it.each(recordings)('replays %s as the Lua recording does', async (name, recording) => {
  const run = await replay(recording);
  const { context, inst } = run;
  try {
    const { operations } = recording.replay!;
    const self = operations.find(o => o.kind === 'transition')!.entity;
    const own = operations.filter(o => o.entity === self);
    const lcalls = (target: string, ...names: string[]) =>
      own.filter(o => o.kind === 'call' && o.target === target && names.includes(o.name));
    const id = (value: unknown) => {
      const v = value as { id?: string; kind?: string } | undefined;
      return v?.kind === 'nil' ? undefined : (v?.id ?? value);
    };

    // Lua's timeouts and timeline frames compare float sums of dt, which reach a frame's time on its tick or the next;
    // stategraph.ts compares them with an epsilon, on the tick. The order holds.
    expectNear(
      run.states,
      // init is the graph's constructor state, entered at spawn here.
      own.filter(o => o.kind === 'transition' && o.name !== 'init').map(o => [o.name, o.tick]),
    );
    expect(run.animations).toEqual(
      lcalls('AnimState', 'PlayAnimation', 'PushAnimation').map(o => [o.name, o.args[0], o.args[1] === true]),
    );
    // A frame on the replay's last ticks may fall on either side of its end.
    const toEnd = (actual: Timed[], expected: Timed[]) => {
      const both = Math.min(actual.length, expected.length);
      for (const [value, at] of [...actual.slice(both), ...expected.slice(both)]) {
        expect(at, `${String(value)} on one side only`).toBeGreaterThanOrEqual(run.tick - 3);
      }
      // A state's own frame a tick apart, on top of the state's two.
      expectNear(actual.slice(0, both), expected.slice(0, both), 3);
    };
    toEnd(
      run.sounds,
      lcalls('SoundEmitter', 'PlaySound').map(o => [o.args[0], o.tick]),
    );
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
      run.spawned,
      // Recorded on the fx it makes.
      operations
        .filter(o => o.name === 'SpawnPrefab' && o.args[0] === DEER_GROWANTLER_FX_ID)
        .map(o => [o.args[0], o.tick]),
    );
    expect(run.kept).toEqual(own.filter(o => o.kind === 'return' && o.target?.includes('combat')).map(o => o.args[0]));

    const last = run.tick - 2;
    expect(results(run.visits, last)).toEqual(
      results(
        own
          .filter(o => o.kind === 'visit')
          .flatMap((o): Visit[] => {
            const { path, after } = o.args[0] as { path: string; after: string };
            const ported = portPath(path);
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
      return typeof v === 'number' ? round(v) : (v ?? null);
    };
    // The recorder lists a function that is itself a timeline callback (FrameEvent(n, DoBellSound)) as `timeline`, and
    // not combat.lua's own calls of keeptargetfn, which run.kept compares.
    const callback = ({ name: called, depth }: LuaCall) =>
      called === 'KeepTargetFn' || (depth === 0 && /^Do(Chain|Bell)(Idle)?Sound$|^DoFootstep$/.test(called));
    const portCalled: Called[] = run.calls
      .filter(({ call }) => !callback(call))
      .map(({ call, ...when }) => ({
        name: call.name,
        args: trimmed(call.args.map(plain)),
        returns: plain(call.returns),
        ...when,
      }));
    // State by state: the same calls in order. A frame on the tick its state or the replay ends runs on one side only.
    const graph = (list: Called[], entered: number) =>
      list
        .filter(c => GRAPH_FUNCTIONS.has(c.name) && c.states === entered)
        .map(({ name: called, args, returns, tick }) => ({
          tick,
          // Event payloads and callbacks are objects of either side.
          call: [
            called,
            args.map(arg => (typeof arg === 'object' && arg !== null && !Array.isArray(arg) ? 'object' : arg)),
            returns,
          ],
        }));
    for (let entered = 0; entered <= run.states.length; entered++) {
      const [port, source] = [graph(portCalled, entered), graph(luaCalled, entered)];
      const both = Math.min(port.length, source.length);
      const during = `during ${run.states[entered - 1]?.[0]} (${entered})`;
      expect(
        port.slice(0, both).map(c => c.call),
        during,
      ).toEqual(source.slice(0, both).map(c => c.call));
      const end = run.states[entered]?.[1] ?? run.tick;
      for (const { call, tick } of [...port.slice(both), ...source.slice(both)]) {
        expect(Math.abs(end - tick), `${String(call[0])} on one side only, ${during}`).toBeLessThanOrEqual(2);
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
