import { worldMap } from '../../../tests/fixtures/worldMap';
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
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { traceLuaCalls } from '../../componets/src/luaTrace';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import type { ShadowCreatureStateName } from '../../stategraphs/src/SGshadowcreature';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';
import { addComponent } from '../src/components';
import { TERRORBEAK_CONFIG as CONFIG } from '../src/generated/terrorbeak.schema';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { ShadowCreatureInstance, shadowCreaturePrefabs, type ShadowCreatureWorld } from '../src/shadowcreature';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';

const ID = 'terrorbeak';
const position = new Vector3(3, 0, -6);

async function setup(services: Partial<ShadowCreatureWorld> = {}) {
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
  const spawnLoot = vi.fn((_prefab: string) => undefined);
  const players: PrefabInstance[] = [];
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  prefabs.register(
    shadowCreaturePrefabs({
      getPlayers: () => players,
      has_ocean: true,
      spawnLoot,
      ...services,
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.shadowCreatures);
  return {
    area,
    fetch,
    players,
    prefabs,
    registry,
    spawnLoot,
    /** A player whose sanity is `mind`. */
    player(mind: { percent: number }) {
      const player = new PrefabInstance('wilson', new SpriteState({ name: '', none: true }));
      player.addTag('player');
      player.copyPosition(position);
      addComponent(player, 'health', Health).SetMaxHealth(150);
      addComponent(player, 'combat', Combat);
      player.components.sanity = {
        IsInsanityMode: () => true,
        GetPercent: () => mind.percent,
        IsCrazy: () => mind.percent < 0.15,
      } as never;
      prefabs.track(player);
      players.push(player);
      return player;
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

const run = (seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 30) {
    scheduler.advance(1 / 30);
    Update(1 / 30);
  }
};

it('shows itself by the viewer’s sanity, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    const mind = { percent: 1 };
    const player = context.player(mind);
    const inst = context.prefabs.spawn(ID, position) as ShadowCreatureInstance;
    const opacity = () => inst.sprite.getMultColour()![3];
    expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(inst.sg!.stateName).toBe('appear');
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.appear.name });
    // No oceanhorror is there to take over, so it does not follow to sea.
    expect(inst.followtosea).toBeUndefined();
    // A sane player sees nothing and cannot strike it.
    expect(opacity()).toBe(0);
    expect(inst.components.combat.CanBeAttacked(player as never)).toBe(false);

    mind.percent = 0;
    run(1);
    expect(opacity()).toBeGreaterThan(0.1);
    expect(opacity()).toBeLessThanOrEqual(0.4);
    expect(inst.components.combat.CanBeAttacked(player as never)).toBe(true);
    // Its target sees it best, and can strike it when sane too.
    inst.components.combat.SetTarget(player as never);
    mind.percent = 1;
    run(0.5);
    expect(opacity()).toBeCloseTo(0.4, 5);
    expect(inst.components.combat.CanBeAttacked(player as never)).toBe(true);

    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archive,
          buildArchives: [CONFIG.archive],
          bank: CONFIG.bank,
          pointFiltering: true,
        }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);

    inst.sg!.goToState('idle');
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
    inst.components.combat.DropTarget();
    scheduler.advance(1);
    expect(opacity()).toBeCloseTo(0.4, 5);
    await context.area.visit(position);
    await vi.waitFor(() => expect(inst.status.value).toBe('active'));
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: true });
    // Waking looks at the viewer at once.
    expect(opacity()).toBe(0);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and c_save leaves it out', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const inst = context.prefabs.instances(ID).next().value as ShadowCreatureInstance;
    expect(inst.position.toArray()).toEqual(position.toArray());
    expect(inst.components.health.currenthealth).toBe(CONFIG.health);

    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    let entities: Record<string, readonly unknown[]> = {};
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
    expect(entities[ID] ?? []).toEqual([]);
    expect(inst.isRemoved).toBe(false);
  } finally {
    context.dispose();
    inventory.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  animationDone?: string;
  goToState?: ShadowCreatureStateName;
  target?: string;
  moveTarget?: [string, ...Triple];
  removeTarget?: string;
  targetEvent?: [string, string];
  locomotor?: ['WalkInDirection', number];
  instanceField?: ['wantstodespawn' | '_shadow_creature_panic_task', true];
  instanceCall?: 'ExchangeWithOceanTerror' | 'HostileToPlayerTest';
  callback?: 'sanityaura.aurafn' | 'combat.onkilledbyother';
  args?: string[];
  sanity?: [string, boolean];
  bufferedAction?: { name: 'GOHOME'; target: string };
}
interface Operation {
  kind: string;
  entity: number;
  target: string;
  name: string;
  tick: number;
  args: unknown[];
  function?: { name?: string; file: string };
  returns?: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      land?: number;
      reflects?: boolean;
      entities: {
        id: string;
        position: Triple;
        tags?: string[];
        health?: { dead: boolean };
        sanity?: { crazy: boolean };
        lastAttackTime?: number;
        spawnedFor?: boolean;
      }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[]; localFunctions: { name: string }[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/terrorbeak.json', import.meta.url), 'utf8'),
);
/** The vault's targets and loot (shadowcreature.lua 41-43, 48, 57-87 and 184-191) are not ported. */
const UNPORTED = ['replay-vault', 'replay-death-vault'];

/** What the terrorbeak does, one line an operation, and the tick it does it on. */
type Trace = [string, number][];
/** An argument as both sides write it: numbers to three places, entities by id. */
const show = (value: unknown): string => {
  if (typeof value === 'number') {
    return String(+value.toFixed(3) + 0);
  }
  if (Array.isArray(value)) {
    return `[${value.map(show).join(',')}]`;
  }
  return String(value);
};
const isEmpty = (value: unknown) => typeof value === 'object' && value !== null && Object.keys(value).length === 0;
/** A recorded value: a reference to a target is its id. */
const plain = (value: unknown): unknown => {
  const { kind, target, x, z } = (value ?? {}) as { kind?: string; target?: string; x?: number; z?: number };
  if (kind === 'nil') {
    return undefined;
  }
  if (kind === 'reference') {
    return target!.replace('target.', '');
  }
  // An empty Lua table is an empty list.
  return x !== undefined ? [x, 0, z] : isEmpty(value) ? [] : value;
};

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  const self = operations.find(o => o.kind === 'transition')!.entity;
  // What the recorder still runs of a removed entity is not its behaviour.
  const removed = operations.find(o => o.entity === self && o.kind === 'call' && o.name === 'Remove');
  return operations.slice(0, removed ? operations.indexOf(removed) + 1 : undefined).flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [[parts.map(show).join(' '), o.tick]];
    const args = o.args.map(plain);
    if (o.kind === 'transition') {
      return line('state', o.name);
    }
    if (o.kind === 'actionCommit') {
      return line('commit', ...args);
    }
    if (o.kind === 'event' && o.target === 'target' && o.name === 'onwenthome') {
      return line(o.name, ...args);
    }
    if (o.kind !== 'call') {
      return [];
    }
    if (o.name === 'DoDelta') {
      return line(o.name, o.target.split('.')[1], ...args);
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return line(o.name, args[0], args[1] === true);
      case 'global.SpawnPrefab':
      case 'SoundEmitter.PlaySound':
      case 'SoundEmitter.KillSound':
      case 'components.combat.SetTarget':
      case 'components.combat.DoAttack':
      case 'components.lootdropper.SetLoot':
      case 'components.lootdropper.SetChanceLootTable':
      case 'components.health.SetPercent':
      case 'sg.GoToState':
        return line(o.name, args[0]);
      case 'components.combat.ShareTarget':
        return line(o.name, args[0], args[1], args[2], args[3]);
      case 'components.locomotor.RunInDirection':
        return line(o.name, args[0]);
      case 'Transform.SetPosition':
      case 'Physics.Teleport':
        return line(o.name, args);
      case 'components.combat.StartAttack':
      case 'components.combat.DropTarget':
      case 'components.lootdropper.DropLoot':
      case 'inst.Hide':
      case 'inst.Remove':
        return line(o.name);
      default:
        return [];
    }
  });
}

/** Drives the TS terrorbeak with a scenario's steps. */
async function replay({ scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const local = (p: Vector3) => p.clone().sub(position).divideScalar(WORLD_SCALE).toArray();
  const ground = (p: Vector3) => input.land === undefined || local(p)[0] <= input.land;
  const trace: Trace = [];
  let tick = 0;
  let done = false;
  const line = (...parts: unknown[]) => trace.push([parts.map(show).join(' '), tick]);
  const targets = new Map<string, PrefabInstance>();
  const idOf = (x: unknown): string | undefined => [...targets].find(([, e]) => e === x)?.[0];

  mockWorldFx({
    spawn: ((prefab: string, point: Vector3) => {
      line('SpawnPrefab', prefab);
      line('SetPosition', local(point));
    }) as never,
  });
  worldMap({
    IsPassableAtPoint: (x, y, z) => ground(new Vector3(x, y, z)),
    IsVisualGroundAtPoint: (x, y, z) => ground(new Vector3(x, y, z)),
  });
  const context: Context = await setup({
    spawnOceanHorror() {
      line('SpawnPrefab', 'oceanhorror');
      return {
        components: {
          health: { SetPercent: percent => void line('SetPercent', percent) },
          combat: { SetTarget: target => void line('SetTarget', idOf(target)) },
        },
        sg: { goToState: name => void line('GoToState', name) },
        setPosition: (x, y, z) => void line('SetPosition', local(new Vector3(x, y, z))),
      };
    },
  });
  scheduler.advance(input.startTick * dt);
  const crazy = new Map<string, boolean>();
  for (const e of input.entities) {
    const entity = new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
    entity.entityId = e.id;
    entity.copyPosition(at(e.position));
    context.prefabs.track(entity);
    e.tags?.forEach(tag => entity.addTag(tag));
    if (e.health) {
      const health = addComponent(entity, 'health', Health);
      health.SetMaxHealth(1000);
      if (e.health.dead) {
        health.IsDead = () => true;
      }
    }
    if (entity.hasTag('_combat')) {
      const combat = addComponent(entity, 'combat', Combat);
      if (e.lastAttackTime !== undefined) {
        combat.laststartattacktime = e.lastAttackTime;
        combat.IsRecentTarget = () => true;
      }
    }
    if (e.sanity) {
      crazy.set(e.id, e.sanity.crazy);
      entity.components.sanity = {
        IsCrazy: () => crazy.get(e.id)!,
        IsInsanityMode: () => true,
        GetPercent: () => 0.5,
        DoDelta: (delta: number) => void line('DoDelta', e.id, delta),
      } as never;
    }
    if (entity.hasTag('player')) {
      context.players.push(entity);
    }
    entity.ListenForEvent('onwenthome', () => void line('onwenthome', e.id));
    targets.set(e.id, entity);
  }
  vi.spyOn(Math, 'random').mockReturnValue(input.random);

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
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string) =>
    line('PlaySound', path)) as never);
  vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(name => void line('KillSound', name));
  const graph = StateGraphInstance.prototype as unknown as { enterState(name: string, params: unknown): void };
  const { enterState } = graph;
  vi.spyOn(graph, 'enterState').mockImplementation(function (this: unknown, name, params) {
    if (name === 'appear' && tick === 0) {
      // What the constructor played before its graph is not the replay's.
      trace.length = 0;
    }
    line('state', name);
    enterState.call(this, name, params);
  });
  const calls: { name: string; args: readonly unknown[]; returns?: unknown }[] = [];
  const stop = traceLuaCalls(call => void calls.push(call));

  const inst = context.prefabs.spawn(ID, position) as ShadowCreatureInstance;
  targets.set('inst', inst);
  inst.spawnedforplayer = targets.get(input.entities.find(e => e.spawnedFor)?.id ?? '');
  // The brain starts anew: with spawnedforplayer set, as shadowcreaturespawner.lua does before the first brain tick.
  inst.StopBrain('replay');
  if (!input.stategraphOnly) {
    inst.RestartBrain('replay');
  }
  const { combat, health, lootdropper, locomotor } = inst.components;
  health.SetCurrentHealth(CONFIG.health / 2);
  const spy = <T extends object>(on: T, method: keyof T & string, args: (args: unknown[]) => unknown[] = () => []) => {
    const call = (on[method] as (...args: unknown[]) => unknown).bind(on);
    vi.spyOn(on as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation((...values) => {
      line(method, ...args(values));
      return call(...values);
    });
  };
  spy(combat, 'SetTarget', ([target]) => [idOf(target)]);
  // combat.lua SetTarget drops the last target itself, which the recording's stand-in leaves out.
  const DropTarget = combat.DropTarget.bind(combat);
  vi.spyOn(combat, 'DropTarget').mockImplementation(hasnexttarget => {
    if (!hasnexttarget) {
      line('DropTarget');
    }
    DropTarget(hasnexttarget);
  });
  spy(combat, 'StartAttack');
  vi.spyOn(combat, 'DoAttack').mockImplementation((target => {
    line('DoAttack', idOf(target));
    if (input.reflects) {
      inst.PushEvent('attacked', { attacker: target, damage: 1 } as never);
    }
  }) as typeof combat.DoAttack);
  const ShareTarget = combat.ShareTarget.bind(combat);
  vi.spyOn(combat, 'ShareTarget').mockImplementation((target, range, fn, maxnum) => {
    const helpers: unknown[] = [];
    const index = trace.length;
    ShareTarget(
      target,
      range,
      (dude, self) => {
        const helps = fn!(dude, self);
        if (helps) {
          helpers.push(idOf(dude));
        }
        return helps;
      },
      maxnum,
    );
    trace.splice(index, 0, [
      ['ShareTarget', idOf(target), range / WORLD_SCALE, maxnum, helpers].map(show).join(' '),
      tick,
    ]);
  });
  spy(lootdropper, 'SetLoot', args => args);
  spy(lootdropper, 'SetChanceLootTable', args => args);
  spy(lootdropper, 'DropLoot');
  spy(locomotor, 'RunInDirection', args => [args[0]]);
  spy(inst.physics, 'Teleport', () => [local(inst.getPosition())]);
  spy(inst, 'Hide');
  inst.onRemove(() => void line('Remove'));
  const tries: string[] = [];
  const TryAttack = combat.TryAttack.bind(combat);
  vi.spyOn(combat, 'TryAttack').mockImplementation(target => {
    const result = TryAttack(target);
    tries.push(`${idOf(target ?? combat.target)} ${result}`);
    return result;
  });
  const goals: Vector3[] = [];
  const GoToPoint = locomotor.GoToPoint.bind(locomotor);
  vi.spyOn(locomotor, 'GoToPoint').mockImplementation((...args) => {
    const { x, y, z } = args[0]!;
    goals.push(new Vector3(x, y, z));
    GoToPoint(...args);
  });
  const PerformBufferedAction = inst.PerformBufferedAction.bind(inst);
  inst.PerformBufferedAction = () => {
    line('commit', idOf(inst.bufferedaction?.target));
    return PerformBufferedAction();
  };

  const returned: unknown[] = [];
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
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
    } else if (step.goToState) {
      inst.sg!.goToState(step.goToState as 'idle');
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.targetEvent) {
      targets.get(step.targetEvent[0])!.PushEvent(step.targetEvent[1] as never, undefined as never);
    } else if (step.sanity) {
      crazy.set(...step.sanity);
    } else if (step.locomotor) {
      locomotor.WalkInDirection(step.locomotor[1]);
    } else if (step.instanceField) {
      Reflect.set(inst, ...step.instanceField);
    } else if (step.instanceCall === 'ExchangeWithOceanTerror') {
      inst.ExchangeWithOceanTerror!();
    } else if (step.instanceCall) {
      returned.push(inst.HostileToPlayerTest(targets.get(step.args![0])!));
    } else if (step.callback === 'sanityaura.aurafn') {
      returned.push(inst.components.sanityaura.aurafn!(inst as never, targets.get(step.args![0]) as never));
    } else if (step.callback) {
      combat.onkilledbyother!(inst as never, targets.get(step.args![0]) as never);
    } else if (step.bufferedAction) {
      const { target, name } = step.bufferedAction;
      inst.PushBufferedAction(CreateBufferedAction(inst as never, targets.get(target) as never, name) as never);
    } else if (step.target) {
      combat.SetTarget(targets.get(step.target) as never);
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return {
    context,
    inst,
    trace,
    tries,
    goals: goals.map(goal => local(goal)),
    returned,
    calls: calls.map(({ name, args, returns }) => ({
      name,
      args: args.map(arg => idOf(arg)),
      returns: (Array.isArray(returns) ? returns : [returns]).map(value => idOf(value) ?? value),
    })),
  };
}

const collapse = (values: string[]) => values.filter((value, i) => value !== values[i - 1]);

it.each(
  lua.recordings.filter(r => r.replay && !UNPORTED.includes(r.scenario.name)).map(r => [r.scenario.name, r] as const),
)('replays %s as the Lua recording does', async (_name, recording) => {
  const { context, trace, tries, goals, returned, calls } = await replay(recording);
  try {
    const { operations } = recording.replay!;
    const expected = recordedTrace(operations);
    // One sequence of states, clips, sounds, targets, attacks, loot, fx and teleports. As in lavae.test.ts, Lua compares
    // float sums of dt with a frame's time and stategraph.ts uses an epsilon, so a tick may differ by one, or by two
    // where a frame follows a state that itself came a tick earlier. idle and walk restart on such a timeout, so each
    // restart before an operation can add one more.
    expect(trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
    trace.forEach(([value, at], i) => {
      const restarts = operations.filter(o => o.kind === 'timeout' && o.tick <= expected[i][1]).length;
      expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(
        2 + restarts,
      );
    });
    const luaCalls = (method: string) => operations.filter(o => o.kind === 'call' && o.name === method);
    expect(collapse(tries)).toEqual(collapse(luaCalls('TryAttack').map(o => `${o.args[0]} ${o.returns?.[0]}`)));
    expect(collapse(goals.map(show))).toEqual(collapse(luaCalls('GoToPoint').map(o => show(plain(o.args[0])))));
    expect(returned).toEqual(operations.filter(o => o.kind === 'return').map(o => o.args[0]));
    // The calls of each prefab function in order, with the entities it takes and what it returns. Across functions the
    // retarget task and a restarted state may swap, by the ticks above.
    const values = (list: readonly unknown[]) => list.filter(value => value !== undefined).map(show);
    for (const { name } of lua.localFunctions) {
      const recorded = operations.filter(
        o =>
          o.kind === 'functionCall' && o.function!.file === 'prefabs/shadowcreature.lua' && o.function!.name === name,
      );
      expect(
        calls.filter(call => call.name === name).map(call => [values(call.args), values(call.returns)]),
        name,
      ).toEqual(
        recorded.map(o => [
          values(o.args.map(plain).filter(arg => typeof arg === 'string')),
          values(o.returns!.map(plain)),
        ]),
      );
    }
  } finally {
    context.dispose();
  }
});
