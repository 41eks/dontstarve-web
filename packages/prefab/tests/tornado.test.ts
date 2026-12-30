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
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { WORLD_SCALE } from '../../animation/src/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Follower } from '../../componets/src/follower';
import { Health } from '../../componets/src/health';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { Workable, type WorkAction } from '../../componets/src/workable';
import type { TornadoStateName } from '../../stategraphs/src/SGtornado';
import { addComponent } from '../src/components';
import { TORNADO_CONFIG as CONFIG } from '../src/generated/tornado.schema';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { SoundEmitter } from '../src/soundEmitter';
import { TORNADO_ID as ID, TornadoInstance, tornadoPrefabs } from '../src/tornado';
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
  const fx = { spawn: vi.fn(), collapse: vi.fn((_size: string, _position: Vector3) => {}) };
  mockWorldFx(fx);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  prefabs.register(tornadoPrefabs({ isWalkable: () => true }));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.tornadoes);
  return {
    area,
    fetch,
    fx,
    prefabs,
    registry,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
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

it('draws its skin in front of its foot point, and keeps its clip across a tile sleep', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    const tornado = context.prefabs.spawn(ID, position, undefined, 'tornado_crow') as TornadoInstance;
    const state = () => tornado.sprite.sprite.value;
    expect(tornado.sg.stateName).toBe('empty');
    expect(state().skinId).toBe('tornado_crow');
    expect(tornado.components.locomotor).toMatchObject({ walkspeed: 8.25 * WORLD_SCALE, runspeed: 25 * WORLD_SCALE });
    await vi.waitFor(() => expect(tornado.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([expect.objectContaining({ animationArchive: CONFIG.archive, bank: CONFIG.bank })]),
    );
    expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.skins.tornado_crow}`);

    tornado.StopBrain('test');
    // idle queues the loop behind what plays, here the unseen clip of empty.
    tornado.sg.goToState('idle');
    scheduler.advance(CONFIG.clipSeconds.empty + 0.05);
    const clip = () => tornado.animstate.animation.value.name;
    expect([clip(), state().queue]).toEqual(['tornado_loop', [{ name: 'tornado_loop', loop: false }]]);
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(tornado.status.value).toBe('asleep'));
    await context.area.visit(position);
    await vi.waitFor(() => expect(tornado.status.value).toBe('active'));
    expect(clip()).toBe('tornado_loop');
    expect(state()).toMatchObject({ skinId: 'tornado_crow', depthOffset: true });
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, is no item, is not saved, and is gone after its life', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const tornado = context.prefabs.instances(ID).next().value as TornadoInstance;
    expect(tornado.persists).toBe(false);
    expect(context.registry.exportRecords()[ID] ?? []).toEqual([]);
    scheduler.advance(CONFIG.lifetime - 0.1);
    expect(tornado.sg.stateName).not.toBe('despawn');
    scheduler.advance(0.2);
    expect(tornado.sg.stateName).toBe('despawn');
    scheduler.advance(CONFIG.clipSeconds.tornado_pst + 0.1);
    expect(tornado.isRemoved).toBe(true);
  } finally {
    context.dispose();
    inventory.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayEntity {
  id: string;
  position: Triple;
  tags: string[];
  health?: { dead: boolean };
  struck: {
    combat?: { canBeAttacked?: boolean; dies?: boolean; removed?: boolean };
    follower?: { leader: string; keepleaderonattacked: boolean };
    work?: { action: WorkAction; left: number };
  };
}
interface ReplayStep {
  advance?: number;
  animationDone?: 'animover' | 'animqueueover';
  goToState?: TornadoStateName;
  locomotor?: ['WalkInDirection' | 'RunInDirection', number] | ['Stop'];
  componentCall?: [string, string, string, { vector: Triple }];
  instanceCall?: 'SetDuration';
  args?: [number];
  instanceField?: ['WINDSTAFF_CASTER', string] | ['WINDSTAFF_CASTER_ISPLAYER', boolean];
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    pvp?: boolean;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      entities: ReplayEntity[] | Record<string, never>;
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/tornado.json', import.meta.url), 'utf8'),
);

/** What the tornado does, one line an operation, and the tick it does it on. */
type Trace = [string, number][];
/** An argument as both sides write it: DST units to three places. */
const show = (value: unknown): string => (typeof value === 'number' ? String(+value.toFixed(3) || 0) : String(value));

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  return operations.flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [[parts.map(show).join(' '), o.tick]];
    if (o.kind === 'transition') {
      return line('state', o.name);
    }
    if (o.kind !== 'call') {
      return [];
    }
    if (o.target === 'Transform' && o.name === 'SetPosition' && o.entity !== 1) {
      return line('collapse_small', ...o.args);
    }
    const [, struck] = o.target?.match(/^target\.(\w+)\.(?:combat|workable)$/) ?? [];
    if (struck) {
      switch (o.name) {
        case 'GetAttacked':
          return line(o.name, struck, o.args[1], o.args[3]);
        case 'WorkedBy':
          return line(o.name, struck, o.args[1]);
        default:
          return line(o.name, struck);
      }
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return line(o.name, o.args[0], o.args[1] === true);
      case 'components.locomotor.GoToPoint': {
        const { x, z } = o.args[0] as { x: number; z: number };
        return line(o.name, x, z, o.args[2] === true);
      }
      case 'components.locomotor.Stop':
      case 'components.locomotor.StopMoving':
      case 'components.locomotor.RunForward':
      case 'components.locomotor.WalkForward':
      case 'Physics.Stop':
      case 'inst.Remove':
        return line(o.target === 'Physics' ? 'Physics.Stop' : o.name);
      default:
        return [];
    }
  });
}

/** Drives the TS tornado with a scenario's steps. The recording's entities do not move, so neither does it. */
function replay(context: Context, { scenario, replay: recorded }: Recording): Trace {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = ([x, y, z]: Triple) => new Vector3(x, y, z).multiplyScalar(WORLD_SCALE).add(position);
  const from = ({ x, z }: { x: number; z: number }) => [(x - position.x) / WORLD_SCALE, (z - position.z) / WORLD_SCALE];
  const trace: Trace = [];
  let tick = 0;
  const line = (...parts: unknown[]) => trace.push([parts.map(show).join(' '), tick]);
  /** Records the calls of `method` and runs it, or `instead` of it. */
  const spy = (
    on: object,
    method: string,
    args: (args: never[]) => unknown[],
    instead?: (...args: never[]) => unknown,
  ) => {
    const methods = on as Record<string, (...args: never[]) => unknown>;
    const call = instead ?? methods[method].bind(on);
    vi.spyOn(methods, method).mockImplementation((...values: never[]) => {
      line(...args(values));
      return call(...values);
    });
  };

  scheduler.advance(input.startTick * dt - scheduler.now);
  const targets = new Map<string, PrefabInstance>();
  const entities = Array.isArray(input.entities) ? input.entities : [];
  for (const { id, position: where, tags, health, struck } of entities) {
    const entity = new PrefabInstance(id, new SpriteState({ name: '', none: true }));
    entity.entityId = id;
    entity.copyPosition(at(where));
    context.prefabs.track(entity);
    // The components add the tags of their own: _combat and <ACTION>_workable.
    tags.filter(tag => !/^_combat$|_workable$/.test(tag)).forEach(tag => entity.addTag(tag));
    if (tags.includes('INLIMBO')) {
      entity.RemoveFromScene();
    }
    if (health) {
      const component = addComponent(entity, 'health', Health);
      component.SetMaxHealth(1000);
      if (health.dead) {
        component.SetVal(0);
      }
    }
    const { combat, work } = struck;
    if (combat) {
      const component = addComponent(entity, 'combat', Combat);
      if (combat.canBeAttacked === false) {
        vi.spyOn(component, 'CanBeAttacked').mockReturnValue(false);
      }
      spy(
        component,
        'GetAttacked',
        ([, damage, , stimuli]) => ['GetAttacked', id, damage, stimuli],
        () => {
          if (combat.dies) {
            entity.components.health!.SetVal(0);
          }
          if (combat.removed) {
            entity.remove();
          }
        },
      );
      spy(component, 'SuggestTarget', ([caster]) => {
        expect(caster).toBe(inst.WINDSTAFF_CASTER);
        return ['SuggestTarget', id];
      });
    }
    if (work) {
      const component = addComponent(entity, 'workable', Workable);
      component.SetWorkAction(work.action);
      component.WriteWorkLeft(work.left);
      spy(component, 'WorkedBy', ([worker, numworks]) => {
        expect(worker).toBe(inst);
        return ['WorkedBy', id, numworks];
      });
      // The recording's hive has a tag for work its action is not.
      tags
        .filter(tag => /_workable$/.test(tag) && tag !== `${work.action}_workable`)
        .forEach(tag => entity.addTag(tag));
    }
    targets.set(id, entity);
  }
  for (const { id, struck } of entities) {
    if (struck.follower) {
      const follower = addComponent(targets.get(id)!, 'follower', Follower<PrefabInstance>);
      follower.leader = targets.get(struck.follower.leader);
      if (struck.follower.keepleaderonattacked) {
        follower.KeepLeaderOnAttacked();
      }
    }
  }
  vi.spyOn(Math, 'random').mockReturnValue(input.random);
  context.fx.collapse.mockImplementation((size, where) => {
    const [x, z] = from(where);
    line(`collapse_${size}`, x, 0, z);
  });

  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  for (const method of ['PlayAnimation', 'PushAnimation'] as const) {
    const call = AnimPlayback.prototype[method];
    vi.spyOn(AnimPlayback.prototype, method).mockImplementation(function (this: AnimPlayback, clip, loop) {
      line(method, clip, loop === true);
      call.call(this, clip, loop);
      this.pause();
    });
  }
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation((() => undefined) as never);

  const inst = context.prefabs.spawn(ID, position) as TornadoInstance;
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  const { locomotor, knownlocations } = inst.components;
  spy(locomotor, 'GoToPoint', ([point, , run]) => ['GoToPoint', ...from(point), run === true]);
  // The recording's locomotor does not reach the engine, so a Physics:Stop() of its own is no line.
  let driving = false;
  for (const method of ['Stop', 'StopMoving', 'RunForward', 'WalkForward'] as const) {
    const call = locomotor[method].bind(locomotor);
    vi.spyOn(locomotor, method).mockImplementation(() => {
      line(method);
      driving = true;
      call();
      driving = false;
    });
  }
  const Stop = inst.physics.Stop.bind(inst.physics);
  vi.spyOn(inst.physics, 'Stop').mockImplementation(() => {
    if (!driving) {
      line('Physics.Stop');
    }
    Stop();
  });
  inst.onRemove(() => void line('Remove'));
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    line('state', name);
    enterState(name, params);
  };
  trace.length = 0;
  inst.sg.goToState('empty');

  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
      }
    } else if (step.animationDone) {
      inst.PushEvent(step.animationDone);
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState);
    } else if (step.locomotor) {
      const [method, direction] = step.locomotor;
      if (method === 'Stop') {
        locomotor.Stop();
      } else {
        locomotor[method](direction!);
      }
    } else if (step.componentCall) {
      const [, , name, { vector }] = step.componentCall;
      knownlocations.RememberLocation(name, at(vector));
    } else if (step.instanceCall) {
      inst.SetDuration(inst, step.args![0]);
    } else if (step.instanceField) {
      const [field, value] = step.instanceField;
      if (field === 'WINDSTAFF_CASTER') {
        inst.WINDSTAFF_CASTER = targets.get(value);
      } else {
        inst.WINDSTAFF_CASTER_ISPLAYER = value;
      }
    } else {
      throw new Error(`Unhandled replay step ${JSON.stringify(step)}`);
    }
  }
  return trace;
}

// TheNet:GetPVPEnabled() is false here, so replay-destroy-pvp has no counterpart.
const replays = lua.recordings.filter(({ scenario, replay: recorded }) => recorded && !scenario.pvp);

it.each(replays.map(recording => [recording.scenario.name, recording] as const))(
  '%s: does what the original Lua does',
  async (_name, recording) => {
    const context = await setup();
    try {
      const trace = replay(context, recording);
      const expected = recordedTrace(recording.replay!.operations);
      // The recording asks its stand-in locomotor's stategraph to move before the graph updates, update.lua's component
      // pass after it, so a state may enter up to two ticks apart, and the brain's repeated GoToPoint falls on another
      // side of it. Each of the two sequences keeps its order.
      const isPath = ([value]: Trace[number]) => value.startsWith('GoToPoint');
      for (const pick of [isPath, (line: Trace[number]) => !isPath(line)]) {
        const [actual, source] = [trace.filter(pick), expected.filter(pick)];
        expect(actual.map(([value]) => value)).toEqual(source.map(([value]) => value));
        actual.forEach(([value, at], i) =>
          expect(Math.abs(at - source[i][1]), `${value} at ${at}, Lua ${source[i][1]}`).toBeLessThanOrEqual(2),
        );
      }
    } finally {
      context.dispose();
    }
  },
);
