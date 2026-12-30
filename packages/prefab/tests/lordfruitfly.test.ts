import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi, type MockInstance } from 'vitest';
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
import { Combat } from '../../componets/src/combat';
import { Follower } from '../../componets/src/follower';
import { Health } from '../../componets/src/health';
import { COLLISION } from '../../componets/src/physicsState';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { FruitFlyEntity } from '../src/fruitfly_common';
import { LORDFRUITFLY_CONFIG as CONFIG } from '../src/generated/lordfruitfly.schema';
import {
  FRUITFLY_ID,
  FruitFlyInstance,
  LORDFRUITFLY_ART,
  LORDFRUITFLY_ID as ID,
  lordFruitFlyPrefabs,
  LordFruitFlyInstance,
} from '../src/lordfruitfly';
import { addComponent } from '../src/components';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { Update } from '../src/update';
import { TheWorld } from '../src/TheWorld';
import { mockSpawnPrefab, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';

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
  mockWorldFx(fx);
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  addComponent(player, 'health', Health).SetMaxHealth(10000);
  addComponent(player, 'combat', Combat);
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  const loot: string[] = [];
  const emit = vi.fn();
  TheWorld.ListenForEvent('ms_lordfruitflykilled', data => emit('ms_lordfruitflykilled', data));
  /** SpawnPrefab of what is not registered: the weed. */
  const spawnPrefab = vi.fn((prefab: string, at: { x: number; y: number; z: number }): PrefabInstance | undefined => {
    if (prefabs.has(prefab)) {
      return prefabs.spawn(prefab, at as Vector3);
    }
    const inst = new PrefabInstance(prefab, new SpriteState({ name: '', none: true }));
    inst.setPosition(at.x, at.y, at.z);
    prefabs.track(inst);
    return inst;
  });
  mockSpawnPrefab(spawnPrefab);
  prefabs.register(
    lordFruitFlyPrefabs({
      isPassableAtPoint: () => true,
      spawnLoot: prefab => void loot.push(prefab),
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.lordFruitFlies);
  return {
    area,
    fetch,
    world,
    prefabs,
    registry,
    player,
    loot,
    emit,
    spawnPrefab,
    lord(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
      if (!(inst instanceof LordFruitFlyInstance)) {
        throw new Error('Expected a lordfruitfly in the shared manager');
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

it('loads a saved lord with his swarm, his home and his art, and is the same after his tile sleeps and wakes', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    const saved: EntitySaveRecord = {
      id: 'saved:lord',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: {
        health: { health: 900, maxhealth: 1500 },
        knownlocations: { locations: [{ name: 'home', x: 9, y: 4, z: -6 }] },
        leader: { followers: ['saved:mini'] },
      },
    };
    const mini: EntitySaveRecord = {
      id: 'saved:mini',
      transform: { position: [4, 0, -6], rotationY: 0 },
      components: { health: { health: 100, maxhealth: 100 } },
    };
    await context.registry.restoreAll({ [ID]: [saved], [FRUITFLY_ID]: [mini] });
    const lord = context.lord('saved:lord');
    const follower = context.prefabs.get('saved:mini') as FruitFlyInstance;
    const clip = () => lord.sprite.sprite.value.clip;
    expect(lord.listTags()).toEqual(expect.arrayContaining([...CONFIG.lord.tags]));
    expect(follower.listTags()).toEqual(expect.arrayContaining([...CONFIG.minion.tags]));
    expect(follower.components.follower.GetLeader()).toBe(lord);
    expect([lord.scale.x, follower.scale.x]).toEqual([CONFIG.lord.scale, CONFIG.minion.scale]);
    expect(lord.sg.stateName).toBe('taunt');
    expect(clip()).toMatchObject({ name: CONFIG.clips.plant_dance_pre.name, loop: false });
    scheduler.advance(0);
    expect(lord.components.knownlocations.GetLocation('home')).toMatchObject({ x: 9, y: 4, z: -6 });
    await vi.waitFor(() => expect(lord.sprite.loaded && follower.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.lord.archives[0],
          buildArchives: expect.arrayContaining([...LORDFRUITFLY_ART.buildArchives]),
          bank: CONFIG.bank,
        }),
      ]),
    );
    for (const archive of [...CONFIG.lord.archives, ...CONFIG.minion.archives]) {
      expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${archive}`);
    }

    for (const fly of [lord, follower]) {
      fly.StopBrain('test');
      fly.sg.goToState('idle');
    }
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(lord.status.value).toBe('asleep'));
    await context.area.visit(position);
    await vi.waitFor(() => expect(lord.status.value).toBe('active'));
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: false });
    expect(lord.sprite.loaded).toBe(true);
    expect(lord.components.health.currenthealth).toBe(900);
  } finally {
    context.dispose();
  }
});

it('spawns both with c_spawn, refuses c_give, and comes back through c_save as they were', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let ids: string[] = [];
  try {
    for (const prefab of [ID, FRUITFLY_ID]) {
      const spawned = await executeDebugCommand(`c_spawn("${prefab}")`, inventory, p => context.registry.spawn(p));
      expect(spawned.ok).toBe(true);
      expect((await executeDebugCommand(`c_give("${prefab}")`, inventory)).ok).toBe(false);
    }
    scheduler.advance(0);
    const lord = context.lord();
    const mini = context.prefabs.instances(FRUITFLY_ID).next().value as FruitFlyInstance;
    ids = [lord.entityId!, mini.entityId!];
    mini.components.follower.SetLeader(lord);
    lord.components.health.DoDelta(-300);
    mini.components.health.DoDelta(-30);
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
    expect(command.ok, JSON.stringify(command)).toBe(true);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({
      [ID]: entities[ID] as EntitySaveRecord[],
      [FRUITFLY_ID]: entities[FRUITFLY_ID] as EntitySaveRecord[],
    });
    const lord = restored.lord(ids[0]);
    const mini = restored.prefabs.get(ids[1]) as FruitFlyInstance;
    expect(lord.position.toArray()).toEqual(position.toArray());
    expect([lord.components.health.currenthealth, mini.components.health.currenthealth]).toEqual([1200, 70]);
    expect(mini.components.follower.GetLeader()).toBe(lord);
    expect(lord.components.knownlocations.GetLocation('home')).toMatchObject({
      x: position.x,
      y: CONFIG.homeHeight * WORLD_SCALE,
      z: position.z,
    });
    expect(lord.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.plant_dance_pre.name });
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
  dataTargets?: string[];
  goToState?: 'buzz' | 'land';
  height?: number;
  asleep?: boolean;
  instanceField?: ['hascausedhavoc', boolean];
  moveTarget?: [string, ...Triple];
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
    prefab?: string;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      leader?: string;
      timeAlive?: number;
      locations?: { home: Triple };
      flies?: { followers?: string[]; weed?: string; height?: number };
      entities: {
        id: string;
        position: Triple;
        tags?: string[];
        planttarget?: string;
        targeting?: string[];
        farmplant?: { happiness: boolean; tendable?: boolean };
      }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/lordfruitfly.json', import.meta.url), 'utf8'),
);

/** What the fly does, one line an operation, and the tick it does it on. */
type Trace = [string, number][];
const n = (value: number) => (Math.abs(value) < 5e-4 ? 0 : value).toFixed(3);

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  const self = operations.find(o => o.kind === 'transition')!.entity;
  return operations.flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [[parts.join(' '), o.tick]];
    if (o.kind === 'transition') {
      return line('state', o.name);
    }
    if (o.kind === 'actionIntent') {
      return line('intent', o.name.replace('ACTIONS.', ''), (o.args[0] as { target?: string }).target);
    }
    if (o.kind === 'actionResult') {
      return line('result', o.args[0] === true);
    }
    if (o.kind !== 'call') {
      return [];
    }
    const [first, second] = o.args as [never, never];
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return o.entity === self ? line(o.name, first, second === true) : [];
      case 'SoundEmitter.PlaySound':
      case 'SoundEmitter.KillSound':
        return line(o.name, first);
      case 'Physics.SetMotorVelOverride':
        return line(o.name, ...(o.args as number[]).map(n));
      case 'Physics.ClearMotorVelOverride':
      case 'Physics.Teleport':
      case 'inst.DropDeathLoot':
        return line(o.name);
      case 'TheWorld.PushEvent':
      case 'spawned.sg.GoToState':
        return line(o.name, first);
      case 'global.SpawnPrefab':
      case 'components.combat.SetTarget':
      case 'components.combat.DoAttack':
        return line(o.name, first);
      case 'spawned.Transform.SetPosition':
        return line(o.name, ...(o.args as number[]).map(n));
      case 'spawned.follower.SetLeader':
      case 'spawned.on_planted':
        return line(o.name);
      default:
        return o.target?.startsWith('target.') && ['SetStressed', 'SetTendable'].includes(o.name)
          ? line(o.name, o.target.split('.')[1], o.name === 'SetStressed' ? `${first} ${second}` : first)
          : [];
    }
  });
}

/** Drives the TS fly with a scenario's steps. */
async function replay(context: Context, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const units = (p: { x: number; y: number; z: number }) =>
    [p.x - position.x, p.y, p.z - position.z].map(value => n(value / WORLD_SCALE));
  const trace: Trace = [];
  let tick = 0;
  let done = false;
  const line = (...parts: unknown[]) => void trace.push([parts.join(' '), tick]);
  const isLord = (scenario.prefab ?? ID) === ID;

  scheduler.advance(input.startTick * dt);
  const targets = new Map<string, PrefabInstance>();
  const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
  for (const e of input.entities) {
    const entity =
      e.id === 'player' ? context.player : new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
    entity.entityId ??= e.id;
    entity.copyPosition(at(e.position));
    context.prefabs.track(entity);
    if (entity !== context.player) {
      e.tags?.forEach(tag => entity.addTag(tag));
    }
    if (e.farmplant) {
      const { happiness, tendable } = e.farmplant;
      const stressors = { happiness };
      (entity.components as Record<string, unknown>).farmplantstress = {
        stressors,
        SetStressed(name: 'happiness', stressed: boolean, doer: unknown) {
          expect(doer).toBe(inst);
          line('SetStressed', e.id, name, stressed);
          stressors[name] = stressed;
        },
      };
      entity.components.growable = { GetCurrentStageData: () => ({ tendable }) } as never;
      entity.components.farmplanttendable = {
        SetTendable: (value: boolean) => line('SetTendable', e.id, value),
      } as never;
    }
    if (e.targeting) {
      Object.assign(entity, {
        IsTargetedByOther: (_: unknown, target: unknown) => e.targeting!.includes(idOf(target)!),
      });
    }
    targets.set(e.id, entity);
  }
  for (const { id, planttarget } of input.entities) {
    if (planttarget) {
      Object.assign(targets.get(id)!, { planttarget: targets.get(planttarget) });
    }
  }
  vi.spyOn(Math, 'random').mockReturnValue(input.random);

  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  let subject: FruitFlyEntity | undefined;
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    if (this === subject?.animstate) {
      done = false;
      line('PlayAnimation', clip, loop === true);
    }
    play.call(this, clip, loop);
    this.pause();
  });
  const push = AnimPlayback.prototype.PushAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    if (this === subject?.animstate) {
      line('PushAnimation', clip, loop === true);
    }
    push.call(this, clip, loop);
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);

  const inst = context.prefabs.spawn(isLord ? ID : FRUITFLY_ID, position) as LordFruitFlyInstance | FruitFlyInstance;
  subject = inst;
  inst.animstate.pause();
  // The recording's fly stands still, its locomotor never arrives at a point, and what it makes only answers.
  const standing = position.clone().setY((input.flies?.height ?? 0) * WORLD_SCALE);
  inst.copyPosition(standing);
  (inst.components.locomotor as unknown as { options: { arriveDistance: number } }).options.arriveDistance = NaN;
  vi.spyOn(inst, 'GetTimeAlive').mockReturnValue(input.timeAlive ?? 0);
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  if (input.locations) {
    inst.components.knownlocations!.RememberLocation('home', at(input.locations.home));
  }
  if (input.leader) {
    inst.components.follower!.SetLeader(targets.get(input.leader));
  }
  for (const id of input.flies?.followers ?? []) {
    const mini = targets.get(id)!;
    addComponent(mini, 'follower', Follower);
    inst.components.leader!.AddFollower(mini);
  }

  const playing = new Set<unknown>();
  vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation(((path: string, name?: string) => {
    line('PlaySound', path);
    if (name) {
      playing.add(name);
    }
  }) as never);
  vi.spyOn(inst.SoundEmitter, 'KillSound').mockImplementation(name => {
    line('KillSound', name);
    playing.delete(name);
  });
  vi.spyOn(inst.SoundEmitter, 'PlayingSound').mockImplementation(name => playing.has(name));
  const spawn = context.spawnPrefab.getMockImplementation()!;
  context.spawnPrefab.mockImplementation((prefab, where) => {
    line('SpawnPrefab', prefab);
    const spawned = spawn(prefab, where)!;
    if (spawned instanceof FruitFlyInstance) {
      spawned.StopBrain('replay');
      vi.spyOn(spawned.SoundEmitter, 'PlaySound').mockReturnValue(undefined as never);
      const { sg, components } = spawned;
      const goToState = sg.goToState.bind(sg);
      vi.spyOn(sg, 'goToState').mockImplementation((name, params) => {
        line('SetPosition', ...units(spawned.getPosition()));
        line('GoToState', name);
        goToState(name, params);
        // It takes no part in the rest.
        sg.Stop();
      });
      const SetLeader = components.follower.SetLeader.bind(components.follower);
      vi.spyOn(components.follower, 'SetLeader').mockImplementation(leader => {
        // The lord's AddFollower sets it again, and it is undefined as the world is disposed.
        if (leader !== undefined && spawned.components.follower.GetLeader() === undefined) {
          expect(leader).toBe(inst);
          line('SetLeader');
        }
        SetLeader(leader);
      });
    } else {
      line('SetPosition', ...units(spawned.getPosition()));
      spawned.SoundEmitter = { PlaySound: () => {} } as never;
      spawned.ListenForEvent('on_planted', (_, data) => {
        expect(data).toMatchObject({ in_soil: true, doer: inst });
        line('on_planted');
      });
    }
    return spawned;
  });
  context.emit.mockImplementation(name => line('PushEvent', name));

  const { locomotor, combat } = inst.components;
  const spy = <T extends object>(
    owner: T,
    name: keyof T & string,
    show: (...args: never[]) => unknown[] = () => [],
  ) => {
    const method = (owner[name] as (...args: unknown[]) => unknown).bind(owner);
    (vi.spyOn(owner as never, name as never) as unknown as MockInstance).mockImplementation(((...args: never[]) => {
      line(name, ...show(...args));
      return method(...args);
    }) as never);
  };
  spy(inst.physics, 'SetMotorVelOverride', (...v: number[]) => v.map(value => n(value / WORLD_SCALE)));
  spy(inst.physics, 'ClearMotorVelOverride');
  spy(inst.physics, 'Teleport');
  spy(inst, 'DropDeathLoot');
  spy(combat, 'SetTarget', target => [idOf(target)]);
  // The recorded DoAttack names the target it hits by default.
  spy(combat, 'DoAttack', target => [idOf(target ?? combat.target)]);
  const tries: string[] = [];
  const TryAttack = combat.TryAttack.bind(combat);
  vi.spyOn(combat, 'TryAttack').mockImplementation(target => {
    const result = TryAttack(target);
    tries.push(`${idOf(target ?? combat.target)} ${result}`);
    return result;
  });
  vi.spyOn(locomotor, 'PushAction').mockImplementation((action, run) => {
    const id = String(action!.action);
    line('intent', id, idOf(action!.target));
    // The recording walks to a point, and is at an action's target at once.
    if (id === 'WALKTO') {
      locomotor.GoToPoint(undefined, action as never, run);
    } else {
      inst.PushBufferedAction(action as never);
    }
  });
  const goals: string[] = [];
  const GoToPoint = locomotor.GoToPoint.bind(locomotor);
  vi.spyOn(locomotor, 'GoToPoint').mockImplementation((point, action, shouldRun) => {
    const [x, , z] = units((point ?? action!.pos) as Vector3);
    goals.push(`${x} ${z}`);
    GoToPoint(point, action, shouldRun);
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
  inst.sg.goToState('taunt');

  const calls: LuaCall[] = [];
  const stop = traceLuaCalls(call => void calls.push(call));
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
        if (inst.sg.stateName === 'land') {
          inst.copyPosition(standing);
        } else {
          inst.setPosition(position.x, inst.getPosition().y, position.z);
        }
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
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState);
    } else if (step.height !== undefined) {
      standing.setY(step.height * WORLD_SCALE);
      inst.copyPosition(standing);
    } else if (step.asleep !== undefined) {
      vi.spyOn(inst, 'IsAsleep').mockReturnValue(step.asleep);
    } else if (step.instanceField) {
      inst.hascausedhavoc = step.instanceField[1];
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return { inst, trace, goals, tries, calls, idOf };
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
      // One sequence of states, clips, sounds, actions, attacks and what it makes. As in rook.test.ts, Lua compares float
      // sums of dt with a frame's time and stategraph.ts uses an epsilon, so a tick may differ by one, or by two where a
      // frame follows a state that itself came a tick earlier.
      expect(run.trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
      run.trace.forEach(([value, at], i) =>
        expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(2),
      );
      const calls = (method: string) => operations.filter(o => o.kind === 'call' && o.name === method);
      expect(collapse(run.tries)).toEqual(collapse(calls('TryAttack').map(o => `${o.args[0]} ${o.returns?.[0]}`)));
      // Where it goes: home, its prey, or a point Wander draws.
      const goals = calls('GoToPoint')
        .map(o => o.args[0] as { x: number; z: number })
        .map(({ x, z }) => `${n(x)} ${n(z)}`);
      expect(collapse(run.goals)).toEqual(collapse(goals));
      // What its functions answer.
      const answers = (values: unknown[]) => collapse(values.map(value => String(value ?? undefined)));
      const answer = (value: unknown) => (typeof value === 'object' ? (value as { id?: string } | null)?.id : value);
      // `not leader and self.hascausedhavoc` is nil before the first havoc.
      const nil = (fn: string) => (fn === 'CanTargetAndAttack' ? false : undefined);
      for (const fn of [
        'ShouldGoHome',
        'ShouldSowWeeds',
        'IsNearFollowPos',
        'CanTargetAndAttack',
        'RetargetFn',
        'MiniRetargetFn',
        'NumFruitFliesToSpawn',
        'CanSpawnChild',
        'GetRunAwayTarget',
      ]) {
        expect(
          answers(
            run.calls
              .filter(
                call => call.name === fn && !(call.args[0] instanceof FruitFlyInstance && call.args[0] !== run.inst),
              )
              .map(call => run.idOf(call.returns) ?? call.returns),
          ),
          fn,
        ).toEqual(answers(operations.filter(o => o.function?.name === fn).map(o => answer(o.returns?.[0]) ?? nil(fn))));
      }
      // Which plants it may have. The brain's quarter second is 7.5 ticks, so it may look once more than in Lua.
      const plants = (values: unknown[][]) => [...new Set(values.map(value => value.join(' ')))];
      expect(
        plants(
          run.calls
            .filter(call => call.name === 'ShouldTargetPlant')
            .map(call => [run.idOf(call.args[1]), call.returns]),
        ),
      ).toEqual(
        plants(
          operations
            .filter(o => o.function?.name === 'ShouldTargetPlant')
            .map(o => [answer(o.args[1]), answer(o.returns?.[0])]),
        ),
      );

      const { inst } = run;
      if (name === 'replay-death') {
        // RemovePhysicsColliders, and LandFlyingCreature's limits after it.
        expect(inst.physics.json.value!.mask).toBe(COLLISION.GROUND | COLLISION.LIMITS);
        expect(inst.hasTag('flying')).toBe(false);
      } else if (name.startsWith('replay-land')) {
        expect(inst.getPosition()).toEqual(position);
      } else if (['replay-attackplant', 'replay-minion-sow'].includes(name)) {
        expect(inst.hascausedhavoc).toBe(true);
      }
    } finally {
      context.dispose();
    }
  },
);

it('drops the fruit only while no friendly fruit fly lives, and seeds of the season otherwise', async () => {
  const context = await setup();
  try {
    const { lootdropper } = context.lord(
      (context.prefabs.spawn(ID, position) as LordFruitFlyInstance).entityId!,
    ).components;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(lootdropper.GenerateLoot().sort()).toEqual([CONFIG.fruit[0], 'plantmeat']);
    const friend = new PrefabInstance('friendlyfruitfly', new SpriteState({ name: '', none: true }));
    friend.addTag('friendlyfruitfly');
    context.prefabs.track(friend);
    const loot = lootdropper.GenerateLoot();
    expect(loot).toHaveLength(1 + CONFIG.seedChances.length);
    expect(loot.filter(prefab => prefab.endsWith('_seeds'))).toHaveLength(CONFIG.seedChances.length);
  } finally {
    context.dispose();
  }
});
