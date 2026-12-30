import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { World } from 'cannon-es';
import { Scene, Vector3 } from 'three';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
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
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { ShadowLeechStateName } from '../../stategraphs/src/SGshadow_leech';
import { Follower } from '../src/follower';
import { SHADOW_LEECH_CONFIG as CONFIG } from '../src/generated/shadow_leech.schema';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import {
  SHADOW_LEECH_ID as ID,
  ShadowLeechInstance,
  shadowLeechPrefabs,
  type ShadowLeechDaywalker,
} from '../src/shadow_leech';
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
  const physics = new World();
  const spawnLoot = vi.fn((_prefab: string, _at: ReadonlyVector3) => undefined);
  mockItemSpawner(spawnLoot);
  const ground = { passable: true };
  worldMap({ IsPassableAtPoint: () => ground.passable });
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics,
  });
  prefabs.register(shadowLeechPrefabs());
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.shadowLeeches);
  return {
    area,
    fetch,
    ground,
    prefabs,
    registry,
    spawnLoot,
    leech(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
      if (!(inst instanceof ShadowLeechInstance)) {
        throw new Error('Expected a shadow_leech in the shared manager');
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

const saved: EntitySaveRecord = {
  id: 'saved:leech',
  transform: { position: [3, 0, -6], rotationY: 0 },
  components: { health: { health: 40, maxhealth: CONFIG.health.max } },
};

it('loads a saved leech idling with its tags, art, physics and aura, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    await context.registry.restoreAll({ [ID]: [saved] });
    const leech = context.leech('saved:leech');
    const clip = () => leech.sprite.sprite.value.clip;
    expect(leech.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(leech.sg.stateName).toBe('idle');
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(leech.brain).toBeDefined();
    expect(leech.persists).toBe(true);
    // Lua 66-71: the SANITY group, colliding with SANITY and the world.
    expect(leech.physics.json.value?.group).toBe(COLLISION.SANITY);
    expect(leech.physics.GetCollisionMask()).toBe(COLLISION.SANITY | COLLISION.WORLD);
    expect(leech.components.locomotor.runspeed).toBe(CONFIG.locomotor.runspeed * WORLD_SCALE);
    expect(leech.components.transparentonsanity.most_alpha).toBe(CONFIG.transparentOnSanity.mostAlpha);
    // Lua 15-19, as the master-daywalker and master recordings found them.
    const observer = (crazy: boolean) => ({ components: { sanity: { IsCrazy: () => crazy } } });
    expect(leech.components.sanityaura.GetBaseAura(observer(true))).toBe(CONFIG.sanityAuraCrazy);
    expect(leech.components.sanityaura.GetBaseAura(observer(false))).toBe(0);

    await vi.waitFor(() => expect(leech.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ animationArchive: CONFIG.archive, bank: CONFIG.bank, pointFiltering: true }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);

    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(leech.status.value).toBe('asleep'));
    expect(leech.brain).toBeUndefined();
    scheduler.advance(1);
    await context.area.visit(position);
    await vi.waitFor(() => expect(leech.status.value).toBe('active'));
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(leech.brain).toBeDefined();
    expect(leech.components.health.currenthealth).toBe(40);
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
    const leech = context.leech();
    id = leech.entityId!;
    leech.components.health.DoDelta(-30);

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
    const leech = restored.leech(id);
    expect(leech.position.toArray()).toEqual(position.toArray());
    expect(leech.components.health.currenthealth).toBe(CONFIG.health.max - 30);
    expect(leech.sg.stateName).toBe('idle');
    expect(leech.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
  } finally {
    restored.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayEntity {
  id: string;
  position: Triple;
  rotation?: number;
  tags?: string[];
  methods?: string[];
}
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: unknown;
  animationDone?: string;
  goToState?: ShadowLeechStateName;
  moveTarget?: [string, ...Triple];
  removeTarget?: string;
  targetEvent?: [string, string];
  componentCall?: [string, string, string, string?];
  instanceCall?: 'OnSpawnFor' | 'OnFlungFrom' | 'OnLoadPostPass';
  args?: unknown[];
  ocean?: boolean;
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
  function?: { name?: string; file?: string };
  returns?: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      entities?: ReplayEntity[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/shadow_leech.json', import.meta.url), 'utf8'),
);

const idOf = (targets: Map<string, unknown>, x: unknown) => [...targets].find(([, e]) => e === x)?.[0];

/**
 * The Lua replay's daywalker (tools/profile/runtime/replay-world.lua make_target with `methods`): a plain entity whose
 * leech methods only record their calls, as daywalker.lua is not ported.
 */
function daywalker(context: Context, e: ReplayEntity, at: (p: Triple) => Vector3, record: (e: unknown[]) => void) {
  const entity = new PrefabInstance(e.id, new SpriteState({ name: '', none: true })) as ShadowLeechDaywalker;
  entity.entityId = e.id;
  entity.copyPosition(at(e.position));
  entity.setRotation(e.rotation ?? 0);
  context.prefabs.track(entity);
  e.tags?.forEach(tag => entity.addTag(tag));
  for (const method of e.methods ?? []) {
    (entity as unknown as Record<string, unknown>)[method] = () => record([`${method} ${e.id}`]);
  }
  entity.ListenForEvent('incoming_jump', () => record([`incoming_jump ${e.id}`]));
  return entity;
}

/** Drives the TS leech with a scenario's steps; what it does is recorded per tick, as the Lua recording is. */
async function replay(context: Context, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const targets = new Map<string, ShadowLeechDaywalker>();
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  let tick = 0;
  const effects: [string, number][] = [];
  const record = ([entry]: unknown[]) => effects.push([String(entry), tick]);
  scheduler.advance(input.startTick * dt);
  for (const e of input.entities ?? []) {
    targets.set(e.id, daywalker(context, e, at, record));
  }
  vi.spyOn(Math, 'random').mockReturnValue(input.random);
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
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  const sounds: [string, number][] = [];
  const emitter: { own?: SoundEmitter } = {};
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, path: string) {
    if (this === emitter.own) {
      sounds.push([path, tick]);
    }
  } as never);
  vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(function (this: SoundEmitter, name: string) {
    if (this === emitter.own) {
      effects.push([`KillSound ${name}`, tick]);
    }
  } as never);
  vi.spyOn(Follower.prototype, 'StopFollowing').mockImplementation(() => effects.push(['StopFollowing', tick]));
  // luaFunction sets a call's returns on the object it recorded, once the function returns.
  const calls: [LuaCall, number][] = [];
  const stop = traceLuaCalls(call => calls.push([call, tick]));
  const inst = context.prefabs.spawn(ID, position) as ShadowLeechInstance;
  emitter.own = inst.SoundEmitter;
  inst.animstate.pause();
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  const motor: [number, number][] = [];
  const physics = inst.physics;
  const override = physics.SetMotorVelOverride.bind(physics);
  vi.spyOn(physics, 'SetMotorVelOverride').mockImplementation((x, y, z) => {
    motor.push([x / WORLD_SCALE, tick]);
    override(x, y, z);
  });
  for (const name of ['ClearMotorVelOverride', 'SetActive', 'CollidesWith', 'ClearCollidesWith'] as const) {
    const original = (physics[name] as (...args: unknown[]) => void).bind(physics);
    vi.spyOn(physics, name).mockImplementation(((...args: unknown[]) => {
      effects.push([[name, ...args].join(' '), tick]);
      original(...args);
    }) as never);
  }
  const SetBrain = inst.SetBrain.bind(inst);
  vi.spyOn(inst, 'SetBrain').mockImplementation(brainfn => {
    effects.push([`SetBrain ${brainfn ? 'brain' : 'nil'}`, tick]);
    SetBrain(brainfn);
  });
  const teleports: [number[], number][] = [];
  const Teleport = physics.Teleport.bind(physics);
  vi.spyOn(physics, 'Teleport').mockImplementation(() => {
    const p = inst.position.clone().sub(position).divideScalar(WORLD_SCALE);
    teleports.push([[p.x, p.y, p.z].map(v => Number(v.toFixed(6)) + 0), tick]);
    Teleport();
  });
  animations.length = 0;
  sounds.length = 0;
  calls.length = 0;
  effects.length = 0;
  const states: [string, number][] = [];
  // Recorded as it is entered: onNewState comes after onenter, so after the state an onenter goes on to.
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    states.push([name, tick]);
    enterState(name, params);
  };
  inst.sg.goToState('idle');
  const arg = (value: unknown) => (value === 'nil' ? undefined : (targets.get(value as string) ?? value));
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        // update.lua: the scheduler and stategraph ticks, and the locomotor's OnUpdate.
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
      }
    } else if (step.event) {
      inst.PushEvent(step.event as never, step.data as never);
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
    } else if (step.targetEvent) {
      // remove() pushed onremove itself: entitytracker has already forgotten the daywalker.
    } else if (step.componentCall) {
      const [, method, name, entity] = step.componentCall;
      if (method === 'TrackEntity') {
        inst.components.entitytracker.TrackEntity(name, targets.get(entity!)!);
      } else {
        inst.components.entitytracker.ForgetEntity(name);
      }
    } else if (step.instanceCall === 'OnSpawnFor') {
      const [dw, delay] = (step.args ?? []).map(arg);
      inst.OnSpawnFor(inst, dw as ShadowLeechDaywalker, delay as number);
    } else if (step.instanceCall === 'OnFlungFrom') {
      const [dw, speedmult, randomdir] = (step.args ?? []).map(arg);
      inst.OnFlungFrom(inst, dw as ShadowLeechDaywalker, speedmult as number | undefined, randomdir as boolean);
    } else if (step.instanceCall === 'OnLoadPostPass') {
      inst.OnLoadPostPass!(inst, new Map() as never, {});
    } else if (step.ocean !== undefined) {
      context.ground.passable = !step.ocean;
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return { inst, targets, states, animations, sounds, calls, effects, motor, teleports };
}

/** The same values in the same order, each within `within` ticks of Lua's. */
function expectNear(actual: [unknown, number][], expected: [unknown, number][], within: number) {
  expect(actual.map(([value]) => value)).toEqual(expected.map(([value]) => value));
  actual.forEach(([value, at], i) =>
    expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(within),
  );
}

/** What each turn of run's loop does: it enters run, plays run_loop, starts the walk sound and kills it on exit. */
const RUN_LOOP = new Set(['run', 'PlayAnimation,run_loop,true', 'daywalker/leech/walk', 'KillSound walkloop']);

/** A turn of run's loop repeating the one before is the same run: see the state comparison. */
const runs = <T extends [unknown, ...unknown[]]>(list: T[], key = (entry: T) => String(entry[0])) =>
  list.filter((entry, i) => i === 0 || !RUN_LOOP.has(key(entry)) || key(entry) !== key(list[i - 1]));

/** Values recorded within a tick of each other come in either order: sort them by tick, then by value. */
const byTick = <T extends [string, number]>(list: T[]) =>
  [...list].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));

/** The prefab, SG and brain functions compared call for call: their names, ticks and returns. */
const FUNCTIONS = new Set([
  'OnSpawnFor',
  'StartTrackingDaywalker',
  'OnFlungFrom',
  'OnLoadPostPass',
  'ToggleBrain',
  'TryAttach',
  'ShouldJump',
  'GetTarget',
  'GetTargetPos',
  'KeepTarget',
  'CalcSanityAura',
]);

/** A recorded value as the TS replay names it: an entity by its stand-in id. */
function luaValue(value: unknown): unknown {
  const v = value as { kind?: string; id?: string } | undefined;
  if (v?.kind === 'nil') {
    return undefined;
  }
  if (v?.kind === 'entity') {
    return v.id;
  }
  return value;
}

it.each(lua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (name, recording) => {
    const context = await setup();
    try {
      const run = await replay(context, recording);
      const { operations } = recording.replay!;
      const self = operations.find(o => o.kind === 'transition')!.entity;
      const own = operations.filter(o => o.entity === self);
      const calls = (target: string, ...names: string[]) =>
        own.filter(o => o.kind === 'call' && o.target === target && names.includes(o.name));

      // Lua's replay ticks are exactly 1 / 30 s, so StateGraphWrangler:Sleep wakes a stategraph a tick after a timeout
      // of whole ticks; stategraph.ts models the engine's float tick, a little longer, and wakes on it. Each state with a
      // timeout ends a tick earlier here, so run's loop (a clip length of timeout, commonstates.lua 619) goes round once
      // more before the brain stops it: consecutive loops are one run.
      expectNear(runs(run.states), runs(own.filter(o => o.kind === 'transition').map(o => [o.name, o.tick])), 1);
      const plays = (list: [string, string, boolean][]) => runs(list, play => play.join());
      expect(plays(run.animations)).toEqual(
        plays(
          calls('AnimState', 'PlayAnimation', 'PushAnimation').map(o => [
            o.name,
            String(o.args[0]),
            o.args[1] === true,
          ]),
        ),
      );
      expectNear(runs(run.sounds), runs(calls('SoundEmitter', 'PlaySound').map(o => [String(o.args[0]), o.tick])), 1);
      // The jump and fling speeds, in DST units per second.
      expectNear(
        run.motor.map(([v, t]) => [Number(v.toFixed(6)), t]),
        calls('Physics', 'SetMotorVelOverride').map(o => [Number((o.args[0] as number).toFixed(6)), o.tick]),
        1,
      );
      expectNear(
        run.teleports,
        calls('Physics', 'Teleport').map(o => [(o.args as number[]).map(v => Number(v.toFixed(6)) + 0), o.tick]),
        1,
      );

      // The daywalker's side, the brain stopped and restarted, the body and the named sounds.
      const luaEffects: [string, number][] = operations.flatMap((o): [string, number][] => {
        const target = /^target\.(.+)$/.exec(o.target ?? '')?.[1];
        if (o.kind === 'call' && target) {
          return [[`${o.name} ${target}`, o.tick]];
        }
        if (o.kind === 'event' && o.target === 'target' && o.name === 'incoming_jump') {
          return [[`incoming_jump ${o.args[0]}`, o.tick]];
        }
        if (o.entity !== self || o.kind !== 'call') {
          return [];
        }
        if (
          o.target === 'Physics' &&
          ['ClearMotorVelOverride', 'SetActive', 'CollidesWith', 'ClearCollidesWith'].includes(o.name)
        ) {
          return [[[o.name, ...o.args].join(' '), o.tick]];
        }
        if (o.target === 'inst' && o.name === 'SetBrain') {
          return [[`SetBrain ${(o.args[0] as { kind?: string })?.kind === 'nil' ? 'nil' : 'brain'}`, o.tick]];
        }
        if (o.target === 'SoundEmitter' && o.name === 'KillSound') {
          return [[`KillSound ${o.args[0]}`, o.tick]];
        }
        if (o.target === 'Follower' && o.name === 'StopFollowing') {
          return [['StopFollowing', o.tick]];
        }
        return [];
      });
      expectNear(runs(byTick(run.effects)), runs(byTick(luaEffects)), 1);

      // Function-level calls: each traced function in Lua's order, within a tick, with what it returned.
      const luaCalls = own
        .filter(o => o.kind === 'functionCall' && FUNCTIONS.has(o.function?.name ?? ''))
        .map((o): [string, number] => [`${o.function!.name} ${String(luaValue(o.returns?.[0]))}`, o.tick]);
      const returned = (value: unknown) => (value instanceof PrefabInstance ? idOf(run.targets, value) : value);
      const tsCalls = run.calls
        .filter(([c]) => FUNCTIONS.has(c.name))
        .map(([c, at]): [string, number] => [`${c.name} ${String(returned(c.returns))}`, at]);
      expectNear(byTick(tsCalls), byTick(luaCalls), 1);

      if (name === 'replay-death') {
        // Lua 165-167: the loot drops from a point one unit up.
        expect(context.spawnLoot.mock.calls.map(([prefab, at]) => [prefab, at.y])).toEqual([
          [CONFIG.loot[0], CONFIG.deathLootHeight * WORLD_SCALE],
        ]);
        expect(run.inst.isRemoved).toBe(true);
        expect(run.inst.persists).toBe(false);
      }
    } finally {
      context.dispose();
    }
  },
);
