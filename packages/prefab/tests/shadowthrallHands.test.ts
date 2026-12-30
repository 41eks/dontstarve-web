import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { addPlayer, setAllPlayers } from '../../../tests/fixtures/mockAllPlayers';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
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
import { AnimState } from '../../animation/src/animState';
import { WORLD_SCALE } from '../../animation/src/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { STRINGS } from '../../componets/src/stringutil';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { ShadowThrallHandsStateName } from '../../stategraphs/src/SGshadowthrall_hands';
import { addComponent } from '../src/components';
import { SHADOWTHRALL_HANDS_CONFIG as CONFIG } from '../src/generated/shadowthrall_hands.schema';
import { Follower } from '../src/follower';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import {
  SHADOWTHRALL_HANDS_ID as ID,
  ShadowThrallHandsInstance,
  shadowThrallHandsPrefabs,
} from '../src/shadowthrall_hands';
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
  const spawnLoot = vi.fn(() => undefined);
  mockItemSpawner(spawnLoot);
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics,
  });
  prefabs.register(shadowThrallHandsPrefabs());
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.shadowthrallhands);
  return {
    area,
    fetch,
    player,
    prefabs,
    registry,
    spawnLoot,
    hands(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
      if (!(inst instanceof ShadowThrallHandsInstance)) {
        throw new Error('Expected a shadowthrall_hands in the shared manager');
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

const spawnpoint = { name: 'spawnpoint', x: 4, y: 0, z: -5 };
const saved: EntitySaveRecord = {
  id: 'saved:hands',
  transform: { position: [3, 0, -6], rotationY: 0 },
  components: {
    health: { health: 800, maxhealth: CONFIG.health },
    knownlocations: { locations: [spawnpoint] },
  },
};

it('loads a saved hands idle with its tags, art and three FX children, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  const lightOverrides = vi.spyOn(AnimState.prototype, 'SetSymbolLightOverride');
  const follows = vi.spyOn(Follower.prototype, 'FollowSymbol');
  try {
    await context.registry.restoreAll({ [ID]: [saved] });
    // Lua 214-216, then the flame's own two (Lua 154-155).
    expect(lightOverrides.mock.calls).toEqual([
      ...CONFIG.symbolLightOverrides,
      ...CONFIG.fx.children.flatMap(child => child.lightOverrides),
    ]);
    const hands = context.hands('saved:hands');
    const clip = () => hands.sprite.sprite.value.clip;
    expect(hands.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(hands.sg.stateName).toBe('idle');
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(hands.physicsRadiusOverride).toBe(CONFIG.physics.radiusOverride);
    expect(hands.displaynamefn?.(hands)).toBeUndefined();
    context.player.addTag('player_shadow_aligned');
    expect(hands.displaynamefn?.(hands)).toBe(STRINGS.NAMES.SHADOWTHRALL_HANDS_ALLEGIANCE);

    // Lua 222-234: one flame and two fabric FX, each following its symbol, not persisted, sleeping with the hands.
    const children = [...(hands.children ?? [])] as PrefabInstance[];
    expect(children).toHaveLength(CONFIG.fx.children.length);
    expect(follows.mock.calls.map(([target, symbol, , , , layered]) => [target, symbol, layered])).toEqual(
      CONFIG.fx.children.map(child => [hands, child.symbol, true]),
    );
    for (const [i, child] of children.entries()) {
      expect(child.hasTag('FX')).toBe(true);
      expect(child.persists).toBe(false);
      const { clip: childClip, frame } = child.sprite.sprite.value as { clip?: { name: string }; frame?: number };
      expect(childClip?.name).toBe(CONFIG.fx.children[i].clip);
      expect(frame).toBeGreaterThanOrEqual(0);
      expect(frame).toBeLessThan(CONFIG.fx.clips[CONFIG.fx.children[i].clip].frames);
    }

    // The first decode of the art takes over waitFor's second on a busy machine.
    await vi.waitFor(() => expect(hands.sprite.loaded).toBe(true), 30_000);
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ animationArchive: CONFIG.archives[0], bank: CONFIG.bank }),
        expect.objectContaining({ animationArchive: CONFIG.archives[1], bank: CONFIG.fx.bank }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining(CONFIG.archives.map(archive => `/dst/data/anim/${archive}`)),
    );

    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(hands.status.value).toBe('asleep'));
    expect(children.map(child => child.status.value)).toEqual(children.map(() => 'asleep'));
    scheduler.advance(1);
    await context.area.visit(position);
    await vi.waitFor(() => expect(hands.status.value).toBe('active'));
    expect(children.map(child => child.status.value)).toEqual(children.map(() => 'active'));
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(hands.components.health.currenthealth).toBe(800);
    expect(hands.components.knownlocations.GetLocation('spawnpoint')).toMatchObject({
      x: spawnpoint.x,
      y: spawnpoint.y,
      z: spawnpoint.z,
    });
  } finally {
    context.dispose();
  }
}, 40_000);

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const hands = context.hands();
    id = hands.entityId!;
    hands.components.health.DoDelta(-300);
    hands.components.knownlocations.RememberLocation('spawnpoint', spawnpoint);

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
    const hands = restored.hands(id);
    expect(hands.position.toArray()).toEqual(position.toArray());
    expect(hands.components.health.currenthealth).toBe(CONFIG.health - 300);
    expect(hands.components.knownlocations.GetLocation('spawnpoint')).toMatchObject({
      x: spawnpoint.x,
      y: spawnpoint.y,
      z: spawnpoint.z,
    });
    // OnLoadPostPass: with no team, the hands' own last attack is one second before the load.
    expect(hands.sg.mem.lastattack).toBe(scheduler.now - 1);
    expect(hands.sg.stateName).toBe('idle');
    expect(hands.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
  } finally {
    restored.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayEntity {
  id: string;
  position: Triple;
  tags?: string[];
  teammate?: { target?: string; cooldown?: number; lastattack?: number; stateTags?: string[]; devoured?: string };
}
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: unknown;
  dataTargets?: string[];
  animationDone?: string;
  goToState?: ShadowThrallHandsStateName;
  target?: string;
  moveTarget?: [string, ...Triple];
  removeTarget?: string;
  componentCall?: [string, string, ...string[]];
  instanceCall?: string;
  run?: [string, string, string, string];
  callback?: string;
  locomotor?: ['RunInDirection' | 'WalkInDirection', number] | ['Stop'];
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
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      locations?: Record<string, Triple>;
      entities?: ReplayEntity[];
      steps: ReplayStep[];
    };
    players?: { position: Triple }[];
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/shadowthrall_hands.json', import.meta.url), 'utf8'),
);
const idOf = (targets: Map<string, unknown>, x: unknown) => [...targets].find(([, e]) => e === x)?.[0];

/** The Lua replay's stand-ins (tools/profile/runtime/replay-world.lua), built on plain entities. */
function standIn(context: Context, e: ReplayEntity, at: (p: Triple) => Vector3) {
  const entity = new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
  // entitytracker tracks an entity by its GUID.
  entity.entityId = e.id;
  entity.copyPosition(at(e.position));
  context.prefabs.track(entity);
  e.tags?.forEach(tag => entity.addTag(tag));
  // The Lua replay's combat stand-in takes any target; combat.ts's SetTarget asks for a live one.
  addComponent(entity, 'health', Health).SetMaxHealth(10000);
  addComponent(entity, 'combat', Combat);
  return entity;
}

/** A teammate as the hands reads it (replay-world.lua teammate): its sg.mem, statemem, attack tags and combat. */
function teammate(e: ReplayEntity, targets: Map<string, PrefabInstance>, record: (e: unknown[]) => void) {
  const mate = e.teammate!;
  const entity = targets.get(e.id)!;
  const named = (id: string | undefined) => (id === undefined ? undefined : targets.get(id));
  entity.sg = {
    mem: { lastattack: mate.lastattack },
    statemem: { devoured: named(mate.devoured) },
    hasStateTag: (tag: string) => (mate.stateTags ?? []).includes(tag),
  } as never;
  const combat = {
    target: named(mate.target),
    GetCooldown: () => mate.cooldown ?? 0,
    OverrideCooldown: (cd: number) => record(['OverrideCooldown', e.id, cd]),
    SuggestTarget: (target: unknown) => record(['SuggestTarget', e.id, idOf(targets, target)]),
    SetTarget: (target: PrefabInstance) => {
      combat.target = target;
      record(['SetTarget', e.id, idOf(targets, target)]);
    },
  };
  entity.components.combat = combat as never;
}

/** Drives the TS hands with a scenario's steps; what it does is recorded per tick, as the Lua recording is. */
async function replay(context: Context, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const targets = new Map<string, PrefabInstance>();
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  let tick = 0;
  /** The engine and teammate calls, in order. */
  const effects: [string, number][] = [];
  const record = (entry: unknown[]) => effects.push([entry.join(' '), tick]);
  scheduler.advance(input.startTick * dt);
  setAllPlayers(...(scenario.players?.length ? [context.player] : []));
  // AllPlayers: the world's player, alive and targetable as the Lua replay's player stand-in is.
  for (const p of scenario.players ?? []) {
    context.player.copyPosition(at(p.position));
    context.prefabs.track(context.player);
    addComponent(context.player, 'health', Health).SetMaxHealth(10000);
    addComponent(context.player, 'combat', Combat);
    targets.set('scenarioPlayer', context.player);
  }
  for (const e of input.entities ?? []) {
    targets.set(e.id, standIn(context, e, at));
  }
  for (const e of input.entities ?? []) {
    if (e.teammate) {
      teammate(e, targets, record);
    }
  }
  vi.spyOn(ShadowThrallHandsInstance.prototype, 'random').mockReturnValue(input.random);
  vi.spyOn(Math, 'random').mockReturnValue(input.random);
  let done = false;
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const animations: [string, boolean][] = [];
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
    animations.push([clip, loop === true]);
    play.call(this, clip, loop);
    this.pause();
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  const calls: (LuaCall & { tick: number })[] = [];
  const stop = traceLuaCalls(call => calls.push(Object.assign(call, { tick })));
  const inst = context.prefabs.spawn(ID, position) as ShadowThrallHandsInstance;
  inst.animstate.pause();
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  for (const [key, p] of Object.entries(input.locations ?? {})) {
    inst.components.knownlocations.RememberLocation(key, at(p));
  }
  const { combat, locomotor } = inst.components;
  /** How deep in a recorded call: the Lua recording has the graph's own calls only, not StartAttack's. */
  let depth = 0;
  /** Records a call of the hands' own engine object or component, then makes it. */
  const spy = (host: object, method: string, name: string, describe: (args: any[]) => unknown[] = args => args) => {
    const methods = host as Record<string, (...args: unknown[]) => unknown>;
    const original = methods[method].bind(host);
    vi.spyOn(methods, method).mockImplementation((...args) => {
      if (depth === 0) {
        record([name, ...describe(args)]);
      }
      depth++;
      try {
        return original(...args);
      } finally {
        depth--;
      }
    });
  };
  spy(combat, 'DoAttack', 'DoAttack', ([target]) => [idOf(targets, target)]);
  spy(combat, 'SetRange', 'SetRange', ([range]) => [range / WORLD_SCALE]);
  spy(combat, 'StartAttack', 'StartAttack');
  spy(combat, 'RestartCooldown', 'RestartCooldown');
  spy(locomotor, 'RunForward', 'RunForward', () => []);
  spy(inst.physics, 'ClearCollidesWith', 'ClearCollidesWith');
  spy(inst.AnimState, 'Hide', 'Hide');
  spy(inst.AnimState, 'Show', 'Show');
  const playing = new Set<string>();
  spy(inst.SoundEmitter, 'KillSound', 'KillSound', ([name]) => {
    playing.delete(name);
    return [name];
  });
  // No sound is loaded here, so the emitter's own bookkeeping would never have the wind playing.
  vi.spyOn(inst.SoundEmitter, 'PlayingSound').mockImplementation(name => playing.has(name));
  vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation((path, name, volume) => {
    if (name) {
      playing.add(name);
    }
    record(['PlaySound', path, name ?? '', volume ?? '']);
  });
  animations.length = 0;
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
  const tests: unknown[] = [];
  const resolve = (data: unknown, keys: readonly string[] = []) => {
    if (data === undefined || typeof data !== 'object') {
      return data;
    }
    const copy: Record<string, unknown> = { ...(data as object) };
    for (const key of keys) {
      copy[key] = targets.get(String(copy[key]));
    }
    return copy;
  };
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        // update.lua: the scheduler and stategraph ticks, and the locomotor's OnUpdate.
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
      }
    } else if (step.event) {
      inst.PushEvent(step.event as never, resolve(step.data, step.dataTargets) as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState as 'spawndelay', step.data as number);
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.removeTarget) {
      targets.get(step.removeTarget)!.remove();
    } else if (step.componentCall) {
      const [, method, name, entity] = step.componentCall;
      if (method === 'TrackEntity') {
        inst.components.entitytracker.TrackEntity(name, targets.get(entity)!);
      } else {
        inst.components.entitytracker.ForgetEntity(name);
      }
    } else if (step.instanceCall) {
      inst.OnLoadPostPass!(inst, new Map() as never, {});
    } else if (step.run) {
      tests.push(combat.keeptargetfn!(inst, targets.get(step.run[3].slice('target:'.length)) as never));
    } else if (step.locomotor) {
      const [method, direction] = step.locomotor;
      if (method === 'Stop') {
        locomotor.Stop();
      } else {
        locomotor[method](direction!);
      }
    } else if (step.callback) {
      // Not ported: lootdropper.GetWintersFeastOrnaments (shadowthrall_hands.lua 127-132).
    } else if (step.target) {
      combat.SetTarget(targets.get(step.target) as never);
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return { inst, targets, states, animations, calls, effects, tests };
}

/**
 * The states in Lua's order, each a tick at most from Lua's, or as long after the state before as in Lua. Lua's
 * sleeping stategraph wakes at ceil(time / FRAMES), a tick late where the float quotient is just above a whole number,
 * so a looping walk drifts by a tick a loop, while the brain ends it at its own time.
 */
function expectStates(actual: [string, number][], expected: [string, number][]) {
  expect(actual.map(([name]) => name)).toEqual(expected.map(([name]) => name));
  for (let i = 1; i < actual.length; i++) {
    const off = (at: number) => actual[at][1] - expected[at][1];
    const near = Math.min(Math.abs(off(i)), Math.abs(off(i) - off(i - 1)));
    expect(near, `${actual[i][0]} (${i})`).toBeLessThanOrEqual(1);
  }
}

/**
 * The same calls, each as often as in Lua, within two ticks of Lua's once the entry of the state it falls in is
 * aligned. Calls a tick apart have no order of their own here, as the state's frames carry its entry's tick.
 */
function expectCalls(actual: [string, number][], expected: [string, number][], states: [number, number][]) {
  const sorted = (list: [string, number][]) => [...list].sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
  const ts = sorted(actual);
  const luaCalls = sorted(expected);
  expect(ts.map(([value]) => value)).toEqual(luaCalls.map(([value]) => value));
  ts.forEach(([value, at], i) => {
    const luaTick = luaCalls[i][1];
    const [entered, luaEntered] = states.findLast(([, tick]) => tick <= luaTick) ?? [0, 0];
    const off = at - luaTick - (entered - luaEntered);
    expect(Math.abs(off), `${value} at ${at}, Lua ${luaTick}`).toBeLessThanOrEqual(2);
  });
}

/** The SG and prefab functions compared call for call: their names, ticks and returns. */
const FUNCTIONS = new Set([
  'ChooseAttack',
  'DoAOEAttack',
  'SetTeamAttackCooldown',
  'OnAttacked',
  'OnNewCombatTarget',
  'OnLoadPostPass',
]);
/** The hands' engine and component calls compared, as `spy` names them. */
const CALLS: Record<string, readonly string[]> = {
  AnimState: ['Hide', 'Show'],
  SoundEmitter: ['PlaySound', 'KillSound'],
  Physics: ['ClearCollidesWith'],
  'components.combat': ['DoAttack', 'SetRange', 'StartAttack', 'RestartCooldown'],
  'components.locomotor': ['RunForward'],
};
/** Not ported: AddVoidFallStates (no drownable). */
const SKIPPED = new Set(['replay-voidfall']);

/** A recorded value as the TS replay names it: an entity by its stand-in id, nil as undefined. */
function luaValue(value: unknown): unknown {
  const v = value as { kind?: string; id?: string; target?: string } | undefined;
  return v?.kind === 'nil' ? undefined : v?.kind === 'entity' ? v.id : v?.kind === 'reference' ? v.target : value;
}
const luaArgs = (o: Operation) =>
  o.name === 'PlaySound'
    ? [0, 1, 2].map(i => luaValue(o.args[i]) ?? '')
    : [luaValue(o.args[0])].filter(a => a !== undefined);

it.each(lua.recordings.filter(r => r.replay && !SKIPPED.has(r.scenario.name)).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (name, recording) => {
    const context = await setup();
    try {
      const run = await replay(context, recording);
      const { operations } = recording.replay!;
      const self = operations.find(o => o.kind === 'transition')!.entity;
      const own = operations.filter(o => o.entity === self);
      const luaStates = own.filter(o => o.kind === 'transition').map((o): [string, number] => [o.name, o.tick]);
      expectStates(run.states, luaStates);
      const entries = run.states.map(([, tick], i): [number, number] => [tick, luaStates[i][1]]);
      expect(run.animations).toEqual(
        own
          .filter(o => o.kind === 'call' && o.target === 'AnimState' && o.name === 'PlayAnimation')
          .map(o => [o.args[0], o.args[1] === true]),
      );
      const luaEffects = operations.flatMap((o): [string, number][] => {
        if (o.kind !== 'call') {
          return [];
        }
        if (o.entity === self && CALLS[o.target ?? '']?.includes(o.name)) {
          return [[[o.name, ...luaArgs(o)].join(' '), o.tick]];
        }
        const mate = /^target\.(thrall_\w+)\.combat$/.exec(o.target ?? '');
        return mate ? [[[o.name, mate[1], ...luaArgs(o)].join(' '), o.tick]] : [];
      });
      // The wandering walk has drifted four ticks by its sixth loop, so it takes the step of frame 6 before the brain
      // stops it and Lua does not: compared up to that loop. replay-run-walk compares the end of a walk.
      const [until, luaUntil] = name === 'replay-wander' ? entries[7] : [Infinity, Infinity];
      expectCalls(
        run.effects.filter(([, tick]) => tick < until),
        luaEffects.filter(([, tick]) => tick < luaUntil),
        entries,
      );

      // Function-level calls: each traced function as often as in Lua, with what it returned. The Lua combat stand-in
      // reports the target RetargetFn found at 225 but does not engage it, so nothing after that is Lua's.
      const engages = name === 'replay-devoured-retarget' ? 225 : Infinity;
      expectCalls(
        run.calls
          .filter(c => FUNCTIONS.has(c.name) && c.tick < engages)
          .map(c => [`${c.name} ${String(c.returns)}`, c.tick]),
        own
          .filter(o => o.kind === 'functionCall' && FUNCTIONS.has(o.function?.name ?? ''))
          .map(o => [`${o.function!.name} ${String(luaValue(o.returns?.[0]))}`, o.tick]),
        entries,
      );
      expect(run.tests).toEqual(
        own.filter(o => o.kind === 'return' && o.target === 'components.combat').map(o => o.args[0]),
      );

      if (name === 'replay-devoured-retarget') {
        // RetargetFn waits twice for the target the horns devours, then takes the scenario's player.
        const retargets = run.calls.filter(c => c.name === 'RetargetFn').map(c => c.returns);
        expect(retargets.map(player => player !== undefined)).toEqual(
          own
            .filter(o => o.kind === 'functionCall' && o.function?.name === 'RetargetFn')
            .map(o => luaValue(o.returns?.[0]) !== undefined),
        );
        expect(retargets.at(-1)).toBe(context.player);
      }
      if (name === 'replay-devoured') {
        // The waiting hands faces the player the horns devoured, and lets the horns attack first.
        const turns = run.calls.filter(c => c.name === 'IsTheirTurnToAttack').map(c => c.returns);
        expect(turns).toContain(true);
        const angle = run.inst.GetAngleToPoint(run.targets.get('player')!.getPosition());
        expect(run.inst.rotation).toBeCloseTo(angle);
      }
      if (name === 'replay-death') {
        expect(context.spawnLoot).toHaveBeenCalled();
        expect(run.inst.isRemoved).toBe(true);
      }
    } finally {
      context.dispose();
    }
  },
);
