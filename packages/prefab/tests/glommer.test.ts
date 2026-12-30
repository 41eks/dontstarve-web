import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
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
import { AnimPlayback } from '../../componets/src/animPlayback';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { COLLISION } from '../../componets/src/physicsState';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { GLOMMER_CONFIG as CONFIG } from '../src/generated/glommer.schema';
import { GLOMMER_ART, GLOMMER_ID as ID, glommerPrefabs, GlommerInstance } from '../src/glommer';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';

type Graph = { enterState(name: string, params: unknown): void };

const position = new Vector3(3, 0, -6);

async function setup() {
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
  const fx = { spawn: vi.fn(), shatter: vi.fn() };
  mockWorldFx(fx);
  /** periodicspawner's glommerfuel: an entity that is hidden and shown. */
  const fuels: PrefabInstance[] = [];
  const spawnGroundItem = vi.fn((definition: { itemId: string }) => {
    const fuel = new PrefabInstance(definition.itemId, new SpriteState({ name: '', none: true }));
    fuels.push(fuel);
    return fuel as never;
  });
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  prefabs.register(
    glommerPrefabs({
      isPassableAtPoint: () => true,
      spawnGroundItem,
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.glommers);
  return {
    area,
    fetch,
    world,
    prefabs,
    registry,
    fuels,
    spawnGroundItem,
    glommer(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
      if (!(inst instanceof GlommerInstance)) {
        throw new Error('Expected a glommer in the shared manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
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

it('loads a saved skinned glommer idling with its tags, art and fuel timer, and is the same after its tile sleeps', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    const saved: EntitySaveRecord = {
      id: 'saved:glommer',
      transform: { position: [3, 0, -6], rotationY: 0 },
      skinname: 'glommer_fantasy',
      components: { health: { health: 60, maxhealth: 100 }, periodicspawner: { time: 645 }, ShouldLeaveWorld: false },
    };
    await context.registry.restoreAll({ [ID]: [saved] });
    const glommer = context.glommer('saved:glommer');
    const clip = () => glommer.sprite.sprite.value.clip;
    expect(glommer.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'sleeper', 'sanityaura']));
    expect(glommer.sg.stateName).toBe('idle');
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: false });
    expect(glommer.sprite.sprite.value.skinId).toBe('glommer_fantasy');
    expect(glommer.physics.json.value!.mask).toBe(COLLISION.GROUND | COLLISION.CHARACTERS | COLLISION.GIANTS);
    expect(glommer.ShouldLeaveWorld).toBe(false);
    expect(glommer.components.periodicspawner.remainingSeconds).toBeCloseTo(645);
    const { base, variance } = CONFIG.sleeper.testPeriod;
    expect(Math.abs(glommer.components.sleeper.testperiod - base)).toBeLessThanOrEqual(variance);
    await vi.waitFor(() => expect(glommer.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archive,
          buildArchives: expect.arrayContaining([...GLOMMER_ART.buildArchives]),
          bank: CONFIG.bank,
        }),
      ]),
    );
    for (const archive of [CONFIG.archive, CONFIG.skins.glommer_fantasy]) {
      expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${archive}`);
    }

    glommer.StopBrain('test');
    glommer.sg.goToState('bored');
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(glommer.status.value).toBe('asleep'));
    await context.area.visit(position);
    await vi.waitFor(() => expect(glommer.status.value).toBe('active'));
    expect(clip()).toMatchObject({ name: CONFIG.clips.bored.name, loop: false });
    expect(glommer.sprite.sprite.value.skinId).toBe('glommer_fantasy');
    expect(glommer.components.health.currenthealth).toBe(60);
    expect(glommer.isRemoved).toBe(false);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save with its fuel timer and leave flag', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const glommer = context.glommer();
    id = glommer.entityId!;
    glommer.components.health.DoDelta(-30);
    glommer.components.periodicspawner.Start(300);
    glommer.ShouldLeaveWorld = true;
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
    expect(entities[ID]).toHaveLength(1);
    expect(entities[ID][0].components).toMatchObject({ periodicspawner: { time: 300 }, ShouldLeaveWorld: true });
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [ID]: entities[ID] as EntitySaveRecord[] });
    const glommer = restored.glommer(id);
    expect(glommer.position.toArray()).toEqual(position.toArray());
    expect(glommer.components.health.currenthealth).toBe(70);
    expect(glommer.components.health.maxhealth).toBe(100);
    expect(glommer.components.periodicspawner.remainingSeconds).toBeCloseTo(300);
    expect(glommer.ShouldLeaveWorld).toBe(true);
    expect(glommer.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_loop.name });
    // Lua 43-47: once its tile sleeps, a glommer whose flower is gone leaves the world.
    await restored.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(glommer.isRemoved).toBe(true));
  } finally {
    restored.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  animationDone?: string;
  random?: number;
  run?: unknown[];
  moveTarget?: [string, ...Triple];
  removeTarget?: string;
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
  function?: { name?: string };
  returns?: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    steps?: { run?: unknown[]; call?: unknown[] }[];
    queries?: { freezable?: { IsFrozen: boolean } };
    replay?: {
      startTick: number;
      random: number;
      leader?: string;
      entities: { id: string; position: Triple; tags?: string[] }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/glommer.json', import.meta.url), 'utf8'),
);

/** What the glommer does, one line an operation, and the tick it does it on. */
type Trace = [string, number][];

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  const self = operations.find(o => o.kind === 'transition')!.entity;
  return operations.flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [[parts.join(' '), o.tick]];
    if (o.kind === 'transition') {
      return line('state', o.name);
    }
    if (o.kind === 'actionIntent') {
      return line('intent', o.name);
    }
    if (o.kind !== 'call') {
      return [];
    }
    if (o.entity !== self) {
      return o.target === 'inst' && (o.name === 'Hide' || o.name === 'Show') ? line('fuel', o.name) : [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return line(o.name, o.args[0], o.args[1] === true);
      case 'SoundEmitter.PlaySound':
      case 'SoundEmitter.KillSound':
        return line(o.name, o.args[0]);
      case 'inst.RemoveTag':
      case 'inst.AddTag':
        return o.args[0] === 'flying' ? line(o.name, o.args[0]) : [];
      default:
        return [];
    }
  });
}

/** The SG and prefab functions whose calls the replay compares, with their Lua names. */
// The death state's deathanimfn is an anonymous Lua function (SGglommer.lua:252), recorded without a name: the trace
// compares what it returns as the death clip.
const TRACED = ['StartFlap', 'StopFlap', 'OnSpawnFuel'];

/** Drives the TS glommer with a scenario's steps. */
async function replay(context: Context, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const trace: Trace = [];
  let tick = 0;
  let done = false;
  let random = input.random;
  const line = (...parts: unknown[]) => trace.push([parts.join(' '), tick]);

  scheduler.advance(input.startTick * dt);
  const targets = new Map<string, PrefabInstance>();
  const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
  for (const { id, position: where, tags } of input.entities) {
    const entity = new PrefabInstance(id, new SpriteState({ name: '', none: true }));
    entity.entityId = id;
    entity.copyPosition(at(where));
    context.prefabs.track(entity);
    tags?.forEach(tag => entity.addTag(tag));
    targets.set(id, entity);
  }
  vi.spyOn(GlommerInstance.prototype, 'random').mockImplementation(() => random);
  vi.spyOn(Math, 'random').mockImplementation(() => random);

  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
    line('PlayAnimation', clip, loop === true);
    play.call(this, clip, loop);
    this.pause();
  });
  const push = AnimPlayback.prototype.PushAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    line('PushAnimation', clip, loop === true);
    push.call(this, clip, loop);
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string) => {
    line('PlaySound', path);
  }) as never);
  vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(name => line('KillSound', name));

  const enterState = (StateGraphInstance.prototype as unknown as Graph).enterState;
  vi.spyOn(StateGraphInstance.prototype as unknown as Graph, 'enterState').mockImplementation(function (
    this: Graph,
    name,
    params,
  ) {
    line('state', name);
    enterState.call(this, name, params);
  });
  const calls: LuaCall[] = [];
  const ticks = new Map<LuaCall, number>();
  const stop = traceLuaCalls(call => {
    calls.push(call);
    ticks.set(call, tick);
  });
  // The constructor enters init and idle on tick 0, as the recording's does; the recording starts at SetStateGraph,
  // after fn's PlayAnimation (Lua 94).
  const inst = context.prefabs.spawn(ID, position) as GlommerInstance;
  trace.splice(
    0,
    trace.findIndex(([value]) => value === 'state init'),
  );
  inst.animstate.pause();
  const RemoveTag = inst.removeTag.bind(inst);
  vi.spyOn(inst, 'removeTag').mockImplementation(tag => {
    if (tag === 'flying') {
      line('RemoveTag', tag);
    }
    RemoveTag(tag);
  });
  const AddTag = inst.addTag.bind(inst);
  vi.spyOn(inst, 'addTag').mockImplementation(tag => {
    if (tag === 'flying') {
      line('AddTag', tag);
    }
    AddTag(tag);
  });
  if (scenario.queries?.freezable?.IsFrozen) {
    vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(true);
  }
  if (input.leader) {
    inst.components.follower.SetLeader(targets.get(input.leader));
  }
  for (const step of scenario.steps ?? []) {
    if (step.call?.[0] === 'OnLoad') {
      inst.OnLoad!(inst, step.call[1] as never);
    } else if (step.run?.[0] === 'hauntable') {
      const ghost = new PrefabInstance('ghost', new SpriteState({ name: '', none: true }));
      ghost.addTag('playerghost');
      inst.components.hauntable.DoHaunt(ghost as never);
    }
  }
  // The recording's glommer stands still, and its locomotor reaches a target at once.
  const { locomotor } = inst.components;
  vi.spyOn(locomotor, 'PushAction').mockImplementation(action => {
    line('intent', `ACTIONS.${action!.action}`);
    inst.PushBufferedAction(action as never);
  });
  const goals: string[] = [];
  const GoToPoint = locomotor.GoToPoint.bind(locomotor);
  vi.spyOn(locomotor, 'GoToPoint').mockImplementation((point, ...rest) => {
    const { x, z } = point as Vector3;
    goals.push(`${((x - position.x) / WORLD_SCALE).toFixed(3)} ${((z - position.z) / WORLD_SCALE).toFixed(3)}`);
    GoToPoint(point, ...rest);
  });

  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
        if (!inst.isRemoved) {
          inst.copyPosition(position);
        }
      }
    } else if (step.event) {
      inst.PushEvent(step.event as never, step.data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.random !== undefined) {
      random = step.random;
    } else if (step.run?.[0] === 'periodicspawner') {
      // periodicspawner's onspawn with the glommerfuel it spawned.
      const fuel = new PrefabInstance('glommerfuel', new SpriteState({ name: '', none: true }));
      vi.spyOn(fuel, 'Hide').mockImplementation(() => line('fuel', 'Hide'));
      vi.spyOn(fuel, 'Show').mockImplementation(() => line('fuel', 'Show'));
      inst.components.periodicspawner.onspawn!(inst, fuel as never);
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.removeTarget) {
      targets.get(step.removeTarget)!.remove();
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return { inst, trace, goals, calls, ticks, idOf };
}

const collapse = (values: string[]) => values.filter((value, i) => value !== values[i - 1]);

it.each(lua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (name, recording) => {
    const context = await setup();
    try {
      const run = await replay(context, recording);
      const { operations } = recording.replay!;
      let expected = recordedTrace(operations);
      if (name === 'replay-death-corpse') {
        // health.is_corpsing needs CanEntityBecomeCorpse, which is not ported: the scenario sets it on the Lua
        // health, and the TS glommer stays in death after death2 instead of entering corpse.
        expected = expected.slice(
          0,
          expected.findIndex(([value]) => value === 'state corpse'),
        );
      }
      // One sequence of states, clips, sounds, flying tags and actions. stategraph.ts compares frame times with an
      // epsilon where Lua sums float dt, so a tick may differ by one, or two after a state that came a tick earlier.
      const FLAP = 'PlaySound dontstarve_DLC001/creatures/glommer/flap';
      const steps = (t: Trace) => t.filter(([value]) => value !== FLAP);
      const actual = steps(run.trace);
      const wanted = steps(expected);
      expect(actual.map(([value]) => value)).toEqual(wanted.map(([value]) => value));
      actual.forEach(([value, at], i) =>
        expect(Math.abs(at - wanted[i][1]), `${value} at ${at}, Lua ${wanted[i][1]}`).toBeLessThanOrEqual(2),
      );
      // The flap task's sounds (SGglommer.lua:24) every 4 frames from StartFlap. Within a tick the task and a
      // timeline event may run in either order, and a frame-10 StopFlap lands a tick later in Lua (the float sum
      // again), where the task has already flapped on that tick: that flap is not compared.
      const lastTick = Math.min(run.trace.at(-1)?.[1] ?? 0, expected.at(-1)?.[1] ?? 0) - 2;
      const stopTicks = operations.filter(o => o.function?.name === 'StopFlap').map(o => o.tick);
      const flaps = (t: Trace, skip: number[]) =>
        t.filter(([value, at]) => value === FLAP && at <= lastTick && !skip.includes(at)).map(([, at]) => at);
      const tsFlaps = flaps(run.trace, []);
      const luaFlaps = flaps(expected, stopTicks);
      expect(tsFlaps.length).toBe(luaFlaps.length);
      tsFlaps.forEach((at, i) => expect(Math.abs(at - luaFlaps[i]), `flap ${i}`).toBeLessThanOrEqual(1));
      // Where it goes: the leader, or a point Wander draws.
      const goals = operations
        .filter(o => o.kind === 'call' && o.name === 'GoToPoint')
        .map(o => o.args[0] as { x: number; z: number })
        .map(({ x, z }) => `${x.toFixed(3)} ${z.toFixed(3)}`);
      expect(collapse(run.goals)).toEqual(collapse(goals));
      // Function-level calls: whom the brain follows and faces, and the SG and prefab functions in their order, with
      // what they return.
      const value = (v: unknown) => {
        const ref = v as { kind?: string; id?: string } | null | undefined;
        return typeof v !== 'object' || ref === null || ref?.kind === 'nil'
          ? v === null
            ? undefined
            : ref?.kind === 'nil'
              ? undefined
              : v
          : ref!.id;
      };
      const answers = (values: unknown[]) => collapse(values.map(v => String(v)));
      for (const fn of ['GetLeader', 'GetFaceTargetFn', 'KeepFaceTargetFn']) {
        expect(
          answers(run.calls.filter(call => call.name === fn).map(call => run.idOf(call.returns) ?? call.returns)),
          fn,
        ).toEqual(
          answers(
            operations
              .filter(o => o.function?.name === fn)
              .map(o => o.returns?.[0])
              .map(value),
          ),
        );
      }
      // The SG and prefab functions in order, each within two ticks of Lua's, to the last tick both runs reach.
      const callsTo = Math.min(lastTick, name === 'replay-death-corpse' ? 30 : Infinity);
      const luaCalls = operations
        .filter(o => o.kind === 'functionCall' && TRACED.includes(o.function?.name ?? '') && o.tick <= callsTo)
        .map(o => [o.function!.name!, o.tick] as const);
      const tsCalls = run.calls
        .filter(call => TRACED.includes(call.name) && run.ticks.get(call)! <= callsTo)
        .map(call => [call.name, run.ticks.get(call)!] as const);
      expect(tsCalls.map(([fn]) => fn)).toEqual(luaCalls.map(([fn]) => fn));
      tsCalls.forEach(([fn, at], i) => expect(Math.abs(at - luaCalls[i][1]), fn).toBeLessThanOrEqual(2));
      // The brain's WanderOff: the action it returns on each visit (Lua nil, or a GOHOME BufferedAction).
      const action = (v: unknown) => (v as { action?: { id?: string } | string } | undefined)?.action;
      expect(
        collapse(
          run.calls.filter(call => call.name === 'WanderOff').map(call => String(action(call.returns) ?? 'nil')),
        ),
      ).toEqual(
        collapse(
          operations
            .filter(o => o.function?.name === 'WanderOff')
            .map(o => o.returns?.[0] as { kind?: string; class?: string } | undefined)
            // The recorder describes a BufferedAction by its class; the intent line above names its action, GOHOME.
            .map(r =>
              r === undefined || r.kind === 'nil' ? 'nil' : r.class === 'BufferedAction' ? 'GOHOME' : String(r.kind),
            ),
        ),
      );

      const { inst } = run;
      if (name === 'replay-death') {
        // RemovePhysicsColliders, then LandFlyingCreature's limits after it.
        expect(inst.physics.json.value!.mask).toBe(COLLISION.GROUND | COLLISION.LIMITS);
        expect(inst.hasTag('flying')).toBe(false);
      } else if (name === 'replay-flyaway') {
        expect(inst.isRemoved).toBe(true);
      } else if (name === 'replay-sleep' || name === 'replay-freeze') {
        expect(inst.hasTag('flying')).toBe(true);
      }
    } finally {
      context.dispose();
    }
  },
);

it('is a companion only of a glommerflower, and sleeps at night near its leader unless the moon is full', async () => {
  const context = await setup();
  try {
    const glommer = context.prefabs.spawn(ID, position) as GlommerInstance;
    const { follower, sleeper } = glommer.components;
    const leader = (tag: string, distance: number) => {
      const inst = new PrefabInstance(tag, new SpriteState({ name: '', none: true }));
      inst.addTag(tag);
      inst.setPosition(position.x + distance * WORLD_SCALE, 0, position.z);
      context.prefabs.track(inst);
      return inst;
    };
    follower.SetLeader(leader('player', 1));
    expect(glommer.hasTag('companion')).toBe(false);
    follower.SetLeader(leader('glommerflower', 6));
    expect(glommer.hasTag('companion')).toBe(true);
    glommer.sg.goToState('idle');
    expect([sleeper.sleeptestfn(glommer, 'night'), sleeper.waketestfn(glommer, 'night')]).toEqual([true, false]);
    expect([sleeper.sleeptestfn(glommer, 'day'), sleeper.waketestfn(glommer, 'day')]).toEqual([false, true]);
    context.world.moon.set({ phase: 'full', waxing: false });
    expect(sleeper.sleeptestfn(glommer, 'night')).toBe(false);
    context.world.moon.set({ phase: 'new', waxing: true });
    follower.leader!.setPosition(position.x + 15 * WORLD_SCALE, 0, position.z);
    expect([sleeper.sleeptestfn(glommer, 'night'), sleeper.waketestfn(glommer, 'night')]).toEqual([false, true]);
    follower.SetLeader(undefined);
    expect(glommer.hasTag('companion')).toBe(false);

    // periodicspawner: glommerfuel at its feet, which the goo state hides and shows.
    glommer.StopBrain('test');
    glommer.components.periodicspawner.DoSpawn();
    expect(context.spawnGroundItem).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: CONFIG.periodicspawner.prefab, count: 1 }),
      glommer.getPosition(),
    );
    expect(glommer.sg.stateName).toBe('goo');
    expect(glommer.components.periodicspawner.remainingSeconds).toBeGreaterThanOrEqual(CONFIG.periodicspawner.basetime);
  } finally {
    context.dispose();
  }
});
