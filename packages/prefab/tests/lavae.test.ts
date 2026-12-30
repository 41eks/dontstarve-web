import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { mockItemSpawner, mockWorldFx, mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { createSignal, scheduler } from '@dontstarve-web/signals';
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
import { GroupTargeter } from '../../componets/src/grouptargeter';
import { Health } from '../../componets/src/health';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { COLLISION } from '../../componets/src/physicsState';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { LavaeStateName } from '../../stategraphs/src/SGlavae';
import { addComponent } from '../src/components';
import { LAVAE_CONFIG as CONFIG } from '../src/generated/lavae.schema';
import { LAVAE_ID as ID, LavaeInstance, lavaePrefabs } from '../src/lavae';
import { LAVAE_MOVE_FX_ID, LavaeMoveFx } from '../src/lavae_move_fx';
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
  mockWorldFx(fx);
  const spawnLoot = vi.fn((_prefab: string) => undefined);
  mockItemSpawner(spawnLoot);
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  mockSpawnPrefab((prefab, at) => (prefab === 'houndfire' ? spawnLoot(prefab) : prefabs.spawn(prefab, at)));
  prefabs.register(lavaePrefabs({}));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.lavaes);
  return {
    area,
    fetch,
    player,
    prefabs,
    registry,
    spawnLoot,
    lavae(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
      if (!(inst instanceof LavaeInstance)) {
        throw new Error('Expected a lavae in the shared manager');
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

/** A stand-in for the dragonfly in the save: anything the world knows by its id. */
const makeMother = (context: Context, id: string) => {
  const mother = new PrefabInstance('dragonfly', new SpriteState({ name: '', none: true }));
  mother.entityId = id;
  mother.copyPosition(position);
  context.prefabs.track(mother);
  return mother;
};

const saved: EntitySaveRecord = {
  id: 'saved:lavae',
  transform: { position: [3, 0, -6], rotationY: 0 },
  components: {
    health: { health: 320, maxhealth: CONFIG.health },
    timer: { timers: { selfdestruct: { timeleft: 12, paused: false, initial_time: 30 } } },
  },
};

it('loads a saved lavae idle with its tags, light and art, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    await context.registry.restoreAll({ [ID]: [saved] });
    const lavae = context.lavae('saved:lavae');
    // A mother keeps it in the world.
    lavae.components.entitytracker.TrackEntity('mother', makeMother(context, 'mother'));
    const clip = () => lavae.sprite.sprite.value.clip;
    expect(lavae.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(lavae.sg.stateName).toBe('idle');
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(lavae.light.json.value).toMatchObject({ ...CONFIG.light, radius: CONFIG.light.radius * WORLD_SCALE });
    await vi.waitFor(() => expect(lavae.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archive,
          buildArchives: expect.arrayContaining([CONFIG.archive]),
          bank: CONFIG.bank,
        }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);

    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(lavae.status.value).toBe('asleep'));
    scheduler.advance(1);
    await context.area.visit(position);
    await vi.waitFor(() => expect(lavae.status.value).toBe('active'));
    expect(lavae.isRemoved).toBe(false);
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(lavae.components.health.currenthealth).toBe(320);
    // The lifespan goes on while it is asleep, as timer.lua's task does.
    expect(lavae.components.timer.GetTimeLeft('selfdestruct')).toBeCloseTo(11, 1);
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
    const lavae = context.lavae();
    id = lavae.entityId!;
    lavae.components.health.DoDelta(-200);
    lavae.components.entitytracker.TrackEntity('mother', makeMother(context, 'mother'));
    scheduler.advance(2);
    expect(context.prefabs.spawn(LAVAE_MOVE_FX_ID, position).persists).toBe(false);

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
    expect(entities[LAVAE_MOVE_FX_ID]).toBeUndefined();
    expect(entities[ID]).toHaveLength(1);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    const mother = makeMother(restored, 'mother');
    await restored.registry.restoreAll({ [ID]: entities[ID] as EntitySaveRecord[] });
    const lavae = restored.lavae(id);
    expect(lavae.position.toArray()).toEqual(position.toArray());
    const { health, timer, entitytracker } = lavae.components;
    expect(health.currenthealth).toBe(CONFIG.health - 200);
    expect(timer.GetTimeLeft(CONFIG.selfdestruct.name)).toBeCloseTo(CONFIG.selfdestruct.time - 2, 1);
    entitytracker.LoadPostPass(guid => (guid === 'mother' ? mother : undefined), entitytracker.OnSave()!);
    expect(entitytracker.GetEntity('mother')).toBe(mother);
    expect(lavae.sg.stateName).toBe('idle');
    expect(lavae.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
  } finally {
    restored.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  animationDone?: string;
  goToState?: LavaeStateName;
  target?: string;
  moveTarget?: [string, ...Triple];
  removeTarget?: string;
  locomotor?: [string, ...unknown[]];
  componentCall?: [string, string, ...string[]];
  instanceCall?: 'LockTargetFn';
  targetEvent?: [string, string];
  args?: string[];
  collide?: string;
  run?: [string, string, ...string[]];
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
    state: { snowlevel: number; wetness: number };
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      entities: {
        id: string;
        position: Triple;
        tags?: string[];
        health?: { dead: boolean };
        burning?: boolean;
        fueled?: boolean;
        grouptargeter?: string[];
      }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/lavae.json', import.meta.url), 'utf8'),
);

/** What the lavae does, one line an operation, and the tick it does it on. */
type Trace = [string, number][];
/** An argument as both sides write it: DST units to three places, entities by id. */
const show = (value: unknown): string => (typeof value === 'number' ? String(+value.toFixed(3)) : String(value));

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  const self = operations.find(o => o.kind === 'transition')!.entity;
  return operations.flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [[parts.map(show).join(' '), o.tick]];
    if (o.kind === 'transition') {
      return line('state', o.name);
    }
    if (o.kind === 'event' && o.name === 'inevitabledeath') {
      return line(o.name);
    }
    if (o.kind === 'actionIntent') {
      const target = (o.args[0] as { target?: string }).target;
      return line('intent', target ?? 'inst');
    }
    if (o.kind === 'event' && o.name === 'onwenthome') {
      return line('onwenthome', o.args[0] ?? 'inst');
    }
    if (o.kind !== 'call') {
      return [];
    }
    if (o.name === 'SetVariation') {
      return line(o.name, ...o.args);
    }
    if (o.target?.startsWith('target.') && o.name === 'Ignite') {
      return line('Ignite', o.target.split('.')[1]);
    }
    if (o.entity !== self) {
      return [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return line(o.name, o.args[0], o.args[1] === true);
      case 'SoundEmitter.PlaySound':
        return line('sound', o.args[0]);
      case 'SoundEmitter.KillSound':
      case 'components.lootdropper.SetChanceLootTable':
      case 'components.combat.SetTarget':
        return line(o.name, o.args[0]);
      case 'components.combat.StartAttack':
      case 'components.combat.DoAttack':
      case 'components.lootdropper.DropLoot':
      case 'components.health.Kill':
      case 'Physics.ClearMotorVelOverride':
      case 'inst.Remove':
        return line(o.name);
      case 'Physics.SetMotorVelOverride':
        return line(o.name, ...o.args);
      case 'components.locomotor.EnableGroundSpeedMultiplier':
        return line(o.name, o.args[0]);
      default:
        return [];
    }
  });
}

/** Drives the TS lavae with a scenario's steps. */
async function replay(context: Context, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const trace: Trace = [];
  let tick = 0;
  let done = false;
  const line = (...parts: unknown[]) => trace.push([parts.map(show).join(' '), tick]);

  scheduler.advance(input.startTick * dt);
  const targets = new Map<string, PrefabInstance>();
  const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
  for (const e of input.entities) {
    const entity =
      e.id === 'player' ? context.player : new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
    entity.entityId ??= e.id;
    entity.copyPosition(at(e.position));
    context.prefabs.track(entity);
    e.tags?.forEach(tag => entity.addTag(tag));
    if (e.health) {
      addComponent(entity, 'health', Health).SetMaxHealth(10000);
    }
    if (entity.hasTag('_combat')) {
      addComponent(entity, 'combat', Combat);
    }
    if (e.burning !== undefined) {
      entity.components.burnable = {
        IsBurning: () => e.burning,
        Ignite: (_immediate: boolean, source: unknown) => {
          expect(source).toBe(inst);
          line('Ignite', e.id);
        },
      } as never;
    }
    if (e.fueled) {
      entity.components.fueled = {} as never;
    }
    entity.ListenForEvent('onwenthome', (_, data) => {
      expect(data).toEqual({ doer: inst });
      line('onwenthome', e.id);
    });
    targets.set(e.id, entity);
  }
  for (const { id, grouptargeter } of input.entities) {
    if (grouptargeter) {
      const mother = targets.get(id)! as PrefabInstance & {
        components: { grouptargeter?: GroupTargeter<PrefabInstance> };
      };
      const targeter = addComponent(mother, 'grouptargeter', GroupTargeter<PrefabInstance>, () => input.random);
      grouptargeter.forEach(target => targeter.AddTarget(targets.get(target)!));
    }
  }
  // math.random(m, n) and math.random(n) drew these; every draw of idle and FindHome is one, and the second of
  // SpawnMoveFx's three. The other draws are the scenario's number.
  const draws = recorded!.operations.filter(o => o.name === 'math.random' && o.args.length > 0);
  let puffs = 0;
  let started = false;
  vi.spyOn(LavaeInstance.prototype, 'random').mockImplementation(function (this: LavaeInstance) {
    const walking = this.sg.stateName === 'walk';
    if (!started || draws.length === 0 || (walking && (input.random >= 0.4 || puffs++ % 3 !== 1))) {
      return input.random;
    }
    const { args, returns } = draws.shift()!;
    const [low, high] = args.length === 2 ? (args as number[]) : [1, args[0] as number];
    return ((returns![0] as number) - low + 0.5) / (high - low + 1);
  });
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
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string) => {
    // PlayFootstep is a recorded global in Lua; its tile sound is worldtiledefs.ts's.
    if (!path.includes('/movement/')) {
      line('sound', path);
    }
  }) as never);
  vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(name => void line('KillSound', name));

  const inst = context.prefabs.spawn(ID, position) as LavaeInstance;
  inst.animstate.pause();
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  inst.snowlevel = createSignal(scenario.state.snowlevel);
  inst.wetness = createSignal(scenario.state.wetness);

  const { combat, health, lootdropper, locomotor } = inst.components;
  const spy = <T extends object>(on: T, method: keyof T & string, args: (args: unknown[]) => unknown[] = () => []) => {
    const call = (on[method] as (...args: unknown[]) => unknown).bind(on);
    vi.spyOn(on as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation((...values) => {
      line(method, ...args(values));
      return call(...values);
    });
  };
  spy(combat, 'SetTarget', ([target]) => [idOf(target)]);
  spy(combat, 'StartAttack');
  spy(combat, 'DoAttack');
  spy(lootdropper, 'SetChanceLootTable', args => args);
  spy(lootdropper, 'DropLoot');
  spy(locomotor, 'EnableGroundSpeedMultiplier', args => args);
  spy(inst.physics, 'SetMotorVelOverride', ([x, y, z]) => [(x as number) / WORLD_SCALE, y, z]);
  spy(inst.physics, 'ClearMotorVelOverride');
  // The steps push the death it causes, as the recording does.
  vi.spyOn(health, 'Kill').mockImplementation(() => void line('Kill'));
  inst.ListenForEvent('inevitabledeath', () => void line('inevitabledeath'));
  inst.ListenForEvent('onwenthome', () => void line('onwenthome', 'inst'));
  inst.onRemove(() => void line('Remove'));
  const tries: string[] = [];
  const TryAttack = combat.TryAttack.bind(combat);
  vi.spyOn(combat, 'TryAttack').mockImplementation(target => {
    const result = TryAttack(target);
    tries.push(`${idOf(target ?? combat.target)} ${result}`);
    return result;
  });
  // The recording's locomotor is at the action's target at once.
  vi.spyOn(locomotor, 'PushAction').mockImplementation(action => {
    line('intent', idOf(action!.target) ?? 'inst');
    inst.PushBufferedAction(action as never);
  });
  const SpawnMoveFx = inst.SpawnMoveFx;
  const trail: LavaeMoveFx[] = [];
  inst.SpawnMoveFx = where => {
    const fx = SpawnMoveFx(where);
    trail.push(fx);
    expect(fx.position).toEqual(inst.position);
    const { SetVariation } = fx;
    fx.SetVariation = (self, rand, scale) => {
      line('SetVariation', rand, scale);
      SetVariation(self, rand, scale);
    };
    return fx;
  };
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    line('state', name);
    enterState(name, params);
  };
  trace.length = 0;
  started = true;
  inst.sg.goToState('idle');

  const calls: LuaCall[] = [];
  const stop = traceLuaCalls(call => void calls.push(call));
  const returned: unknown[] = [];
  const inputs: number[] = [];
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
      }
      continue;
    }
    inputs.push(tick);
    if (step.event) {
      const data = step.data && { ...step.data };
      for (const key of step.dataTargets ?? []) {
        data![key] = targets.get(String(data![key]));
      }
      inst.PushEvent(step.event as never, data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState as 'idle');
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.removeTarget) {
      targets.get(step.removeTarget)!.remove();
    } else if (step.locomotor) {
      const [method, ...args] = step.locomotor;
      (locomotor as never as Record<string, (...args: unknown[]) => void>)[method](...args);
    } else if (step.componentCall) {
      const [component, method, name, target] = step.componentCall;
      (inst.components as never as Record<string, Record<string, (...args: unknown[]) => void>>)[component][method](
        name,
        ...(target ? [targets.get(target)] : []),
      );
    } else if (step.instanceCall) {
      inst[step.instanceCall](inst, targets.get(step.args![0]) as never);
    } else if (step.targetEvent) {
      targets.get(step.targetEvent[0])!.PushEvent(step.targetEvent[1] as never, undefined as never);
    } else if (step.collide) {
      inst.physics.OnCollide(targets.get(step.collide), {} as never); // The callback reads no contact.
    } else if (step.run) {
      if (step.run[0] === 'hauntable') {
        const ghost = new PrefabInstance('ghost', new SpriteState({ name: '', none: true }));
        ghost.addTag('playerghost');
        inst.components.hauntable.DoHaunt(ghost as never);
        returned.push(inst.components.hauntable.panic);
      } else {
        returned.push(combat.keeptargetfn!(inst, context.player as never));
      }
    } else if (step.target) {
      combat.SetTarget(targets.get(step.target) as never);
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  const homes = calls.filter(call => call.name === 'FindHome').map(call => idOf(call.returns));
  return { inst, targets, trace, tries, trail, homes, returned, inputs, tick };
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
      // One sequence of states, clips, sounds, attacks, targets, loot and trail. As in rook.test.ts, Lua compares float
      // sums of dt with a frame's time and stategraph.ts uses an epsilon, so a tick may differ by one, or by two where a
      // frame follows a state that itself came a tick earlier.
      expect(run.trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
      run.trace.forEach(([value, at], i) =>
        expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(2),
      );
      const calls = (kind: string, fn: string) => operations.filter(o => o.kind === kind && o.name === fn);
      expect(collapse(run.tries)).toEqual(
        collapse(calls('call', 'TryAttack').map(o => `${o.args[0]} ${o.returns?.[0]}`)),
      );
      expect(run.homes).toEqual(
        operations
          .filter(o => o.function?.name === 'FindHome')
          .map(o => (o.returns?.[0] as { id?: string } | undefined)?.id),
      );
      expect(run.returned).toEqual(operations.filter(o => o.kind === 'return').map(o => o.args[0]));

      const { inst } = run;
      if (name.startsWith('replay-gohome')) {
        expect(inst.isRemoved).toBe(true);
      } else if (name === 'replay-death') {
        expect(context.spawnLoot.mock.calls.map(([prefab]) => prefab)).toEqual(
          CONFIG.lootTables.lavae_lava.map(([prefab]) => prefab),
        );
        // RemovePhysicsColliders.
        expect(inst.physics.json.value!.mask).toBe(COLLISION.GROUND);
      } else if (name === 'replay-frozen-death') {
        expect(context.spawnLoot.mock.calls.map(([prefab]) => prefab)).toEqual(
          CONFIG.lootTables.lavae_frozen.map(([prefab]) => prefab),
        );
      } else if (name === 'replay-walk-snow') {
        // The first of the trail draws a frame after its variation, at the seventh its scale rounds to.
        const [fx] = run.trail;
        expect(fx.sprite.sprite.value.clip).toMatchObject({ name: `trail${calls('call', 'SetVariation')[0].args[0]}` });
        expect(fx.scale.x).toBeCloseTo((6 / 7) * 0.8 + 0.5, 5);
      }
    } finally {
      context.dispose();
    }
  },
);
