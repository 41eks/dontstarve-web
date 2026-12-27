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
import {
  FRIENDLYFRUITFLY_ART,
  FRIENDLYFRUITFLY_ID as ID,
  friendlyFruitFlyPrefabs,
  FriendlyFruitFlyInstance,
} from '../src/friendlyfruitfly';
import { FRIENDLYFRUITFLY_CONFIG as CONFIG } from '../src/generated/friendlyfruitfly.schema';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';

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
  const fx = { spawn: vi.fn(), shatter: vi.fn(), collapse: vi.fn() };
  const { instance: player, display: playerDisplay } = createEmptyEntity('wilson');
  player.addTag('player');
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  prefabs.register(
    friendlyFruitFlyPrefabs({
      getWatchWorldContent: world.getWatchWorldContent,
      fx: fx as never,
      player: playerDisplay.model,
      worldEvents: { on: () => () => {} } as never,
      isPassableAtPoint: () => true,
      spawnLoot: () => undefined,
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.friendlyFruitFlies);
  return {
    area,
    fetch,
    world,
    prefabs,
    registry,
    fly(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
      if (!(inst instanceof FriendlyFruitFlyInstance)) {
        throw new Error('Expected a friendlyfruitfly in the shared manager');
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

it('loads a saved fly taunting with its tags, icon and art, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    const saved: EntitySaveRecord = {
      id: 'saved:fly',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: { health: { health: 40, maxhealth: 100 } },
    };
    await context.registry.restoreAll({ [ID]: [saved] });
    const fly = context.fly('saved:fly');
    const clip = () => fly.sprite.sprite.value.clip;
    expect(fly.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(fly.sg.stateName).toBe('taunt');
    expect(clip()).toMatchObject({ name: CONFIG.clips.plant_dance_pre.name, loop: false });
    expect(fly.scale.x).toBe(CONFIG.scale);
    const { base, variance } = CONFIG.sleeper.testPeriod;
    expect(Math.abs(fly.components.sleeper.testperiod - base)).toBeLessThanOrEqual(variance);
    await vi.waitFor(() => expect(fly.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archives[0],
          buildArchives: expect.arrayContaining([...FRIENDLYFRUITFLY_ART.buildArchives]),
          bank: CONFIG.bank,
        }),
      ]),
    );
    for (const archive of CONFIG.archives) {
      expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${archive}`);
    }

    fly.StopBrain('test');
    fly.sg.goToState('idle');
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(fly.status.value).toBe('asleep'));
    await context.area.visit(position);
    await vi.waitFor(() => expect(fly.status.value).toBe('active'));
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: false });
    expect(fly.sprite.loaded).toBe(true);
    expect(fly.components.health.currenthealth).toBe(40);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const fly = context.fly();
    id = fly.entityId!;
    fly.components.health.DoDelta(-30);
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
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [ID]: entities[ID] as EntitySaveRecord[] });
    const fly = restored.fly(id);
    expect(fly.position.toArray()).toEqual(position.toArray());
    expect(fly.components.health.currenthealth).toBe(70);
    expect(fly.components.health.maxhealth).toBe(100);
    expect(fly.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.plant_dance_pre.name });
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
  node?: string;
  function?: { name?: string };
  returns?: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    steps?: { run?: unknown[] }[];
    queries?: { freezable?: { IsFrozen: boolean } };
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      leader?: string;
      entities: {
        id: string;
        position: Triple;
        tags?: string[];
        farmplant?: { happiness: boolean; tendable?: boolean };
      }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/friendlyfruitfly.json', import.meta.url), 'utf8'),
);

/** What the fly does, one line an operation, and the tick it does it on. */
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
      return line('intent', (o.args[0] as { target?: string }).target);
    }
    if (o.kind === 'actionResult') {
      return line('result', o.args[0] === true);
    }
    if (o.kind !== 'call') {
      return [];
    }
    if (o.name === 'TendTo') {
      return line('TendTo', o.target!.split('.')[1]);
    }
    if (o.entity !== self) {
      return [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return line(o.name, o.args[0], o.args[1] === true);
      case 'SoundEmitter.PlaySound':
      case 'SoundEmitter.KillSound':
        return line(o.name, o.args[0]);
      default:
        return [];
    }
  });
}

/** Drives the TS fly with a scenario's steps. */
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
  for (const { id, position: where, tags, farmplant } of input.entities) {
    const entity = new PrefabInstance(id, new SpriteState({ name: '', none: true }));
    entity.entityId = id;
    entity.copyPosition(at(where));
    context.prefabs.track(entity);
    tags?.forEach(tag => entity.addTag(tag));
    if (farmplant) {
      const { happiness, tendable } = farmplant;
      const stressors = { happiness };
      (entity.components as Record<string, unknown>).farmplantstress = { stressors };
      if (tendable !== undefined) {
        entity.components.growable = { GetCurrentStageData: () => ({ tendable }) } as never;
      }
      entity.components.farmplanttendable = {
        TendTo(doer: unknown) {
          expect(doer).toBe(inst);
          line('TendTo', id);
          stressors.happiness = false;
          return true;
        },
      } as never;
    }
    targets.set(id, entity);
  }
  vi.spyOn(FriendlyFruitFlyInstance.prototype, 'random').mockImplementation(() => random);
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
  const playing = new Set<unknown>();
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string, name?: string) => {
    line('PlaySound', path);
    if (name) {
      playing.add(name);
    }
  }) as never);
  vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(name => {
    line('KillSound', name);
    playing.delete(name);
  });
  vi.spyOn(SoundEmitter.prototype, 'PlayingSound').mockImplementation(name => playing.has(name));

  const inst = context.prefabs.spawn(ID, position) as FriendlyFruitFlyInstance;
  inst.animstate.pause();
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  if (scenario.queries?.freezable?.IsFrozen) {
    vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(true);
  }
  if (input.leader) {
    inst.components.follower.SetLeader(targets.get(input.leader));
  }
  if (scenario.steps?.some(step => step.run?.[0] === 'hauntable')) {
    const ghost = new PrefabInstance('ghost', new SpriteState({ name: '', none: true }));
    ghost.addTag('playerghost');
    inst.components.hauntable.DoHaunt(ghost as never);
  }
  // The recording's fly stands still, and its locomotor is at an action's target at once.
  const { locomotor } = inst.components;
  vi.spyOn(locomotor, 'PushAction').mockImplementation(action => {
    line('intent', idOf(action!.target));
    inst.PushBufferedAction(action as never);
  });
  const goals: string[] = [];
  const GoToPoint = locomotor.GoToPoint.bind(locomotor);
  vi.spyOn(locomotor, 'GoToPoint').mockImplementation((point, ...rest) => {
    const { x, z } = point as Vector3;
    goals.push(`${((x - position.x) / WORLD_SCALE).toFixed(3)} ${((z - position.z) / WORLD_SCALE).toFixed(3)}`);
    GoToPoint(point, ...rest);
  });
  const PerformBufferedAction = inst.PerformBufferedAction.bind(inst);
  vi.spyOn(inst, 'PerformBufferedAction').mockImplementation(() => {
    const result = PerformBufferedAction();
    line('result', result === true);
    return result;
  });
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    line('state', name);
    enterState(name, params);
  };
  trace.length = 0;
  playing.clear();
  inst.sg.goToState('taunt');

  const calls: LuaCall[] = [];
  const stop = traceLuaCalls(call => void calls.push(call));
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
        inst.copyPosition(position);
      }
    } else if (step.event) {
      inst.PushEvent(step.event as never, step.data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.random !== undefined) {
      random = step.random;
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
  return { inst, trace, goals, calls, idOf };
}

const collapse = (values: string[]) => values.filter((value, i) => value !== values[i - 1]);

it.each(lua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (name, recording) => {
    const context = await setup();
    try {
      const run = await replay(context, recording);
      const { operations } = recording.replay!;
      const expected = recordedTrace(operations);
      // One sequence of states, clips, sounds, actions and tending. As in rook.test.ts, Lua compares float sums of dt with
      // a frame's time and stategraph.ts uses an epsilon, so a tick may differ by one, or by two where a frame follows a
      // state that itself came a tick earlier.
      expect(run.trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
      run.trace.forEach(([value, at], i) =>
        expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(2),
      );
      // Where it goes: the leader, or a point Wander draws.
      const goals = operations
        .filter(o => o.kind === 'call' && o.name === 'GoToPoint')
        .map(o => o.args[0] as { x: number; z: number })
        .map(({ x, z }) => `${x.toFixed(3)} ${z.toFixed(3)}`);
      expect(collapse(run.goals)).toEqual(collapse(goals));
      // Whom the brain follows and faces.
      const answers = (values: unknown[]) => collapse(values.map(value => String(value)));
      for (const fn of ['GetLeader', 'GetFaceTargetFn', 'KeepFaceTargetFn']) {
        expect(
          answers(run.calls.filter(call => call.name === fn).map(call => run.idOf(call.returns) ?? call.returns)),
          fn,
        ).toEqual(
          answers(
            operations
              .filter(o => o.function?.name === fn)
              .map(o => o.returns?.[0])
              .map(value => (typeof value === 'object' ? (value as { id?: string } | null)?.id : value)),
          ),
        );
      }

      const { inst } = run;
      if (name === 'replay-death') {
        // RemovePhysicsColliders, and LandFlyingCreature's limits after it.
        expect(inst.physics.json.value!.mask).toBe(COLLISION.GROUND | COLLISION.LIMITS);
        expect(inst.hasTag('flying')).toBe(false);
      } else if (name === 'replay-sleep' || name === 'replay-freeze') {
        expect(inst.hasTag('flying')).toBe(true);
      }
    } finally {
      context.dispose();
    }
  },
);

it('is a companion only of a fruitflyfruit, and sleeps at night near its leader', async () => {
  const context = await setup();
  try {
    const fly = context.prefabs.spawn(ID, position) as FriendlyFruitFlyInstance;
    const { follower, sleeper, combat } = fly.components;
    const leader = (tag: string, distance: number) => {
      const inst = new PrefabInstance(tag, new SpriteState({ name: '', none: true }));
      inst.addTag(tag);
      inst.setPosition(position.x + distance * WORLD_SCALE, 0, position.z);
      context.prefabs.track(inst);
      return inst;
    };
    follower.SetLeader(leader('player', 1));
    expect(fly.hasTag('companion')).toBe(false);
    follower.SetLeader(leader('fruitflyfruit', 6));
    expect(fly.hasTag('companion')).toBe(true);
    fly.sg.goToState('idle');
    expect([sleeper.sleeptestfn(fly, 'night'), sleeper.waketestfn(fly, 'night')]).toEqual([true, false]);
    expect([sleeper.sleeptestfn(fly, 'day'), sleeper.waketestfn(fly, 'day')]).toEqual([false, true]);
    follower.leader!.setPosition(position.x + 15 * WORLD_SCALE, 0, position.z);
    expect([sleeper.sleeptestfn(fly, 'night'), sleeper.waketestfn(fly, 'night')]).toEqual([false, true]);
    expect(combat.keeptargetfn!(fly, undefined as never)).toBe(false);
    follower.SetLeader(undefined);
    expect(fly.hasTag('companion')).toBe(false);
  } finally {
    context.dispose();
  }
});
