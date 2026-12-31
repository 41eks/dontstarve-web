import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { Reader } from '../../componets/src/reader';
import { Sanity } from '../../componets/src/sanity';
import { setAllPlayers } from '../../../tests/fixtures/mockAllPlayers';
import { testItem } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { BOOK_ITEM_SPECS, type BookWorld } from '../src/books';
import { addComponent } from '../src/components';
import { PigmanInstance, pigmanPrefabs } from '../src/pigman';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { TheSim } from '../src/TheSim';
import { TheWorld } from '../src/TheWorld';
import { TENTACLE_ID, TentacleInstance, tentaclePrefabs } from '../src/tentacle';
import { Update } from '../src/update';

/** What an entity did on a tick: a state it entered, an event it was told, or a strike (combat:DoAttack). */
interface Trace {
  tick: number;
  entity: string;
  kind: 'state' | 'event' | 'strike';
  name: string;
  damage?: number;
  /** The entity a newcombattarget names. */
  target?: string;
}
interface Operation {
  tick: number;
  entity?: string;
  kind: string;
  name: string;
  args?: unknown[];
  data?: { damage?: number; target?: { entity?: string }; oldpercent?: number; newpercent?: number };
}
const EVENTS = ['attacked', 'onmissother', 'newcombattarget', 'droppedtarget'] as const;
const TENTACLES = ['tentacle#1', 'tentacle#2', 'tentacle#3'];

/** The scenes the original book_tentacles, tentacles and pigmen were recorded in (tools/profile). */
const { scenes } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/book_tentacles.json', import.meta.url), 'utf8'),
) as { scenes: { name: string; operations: Operation[] }[] };
function recorded(name: string): Trace[] {
  return scenes
    .find(scene => scene.name === name)!
    .operations.flatMap(({ tick, entity, kind, name, data }): Trace[] => {
      if (entity === undefined) {
        return [];
      }
      if (kind === 'state') {
        return [{ tick, entity, kind, name }];
      }
      if (name === 'combat:DoAttack') {
        return [{ tick, entity, kind: 'strike', name }];
      }
      return kind === 'event' && (EVENTS as readonly string[]).includes(name)
        ? [{ tick, entity, kind, name, damage: data?.damage, target: data?.target?.entity }]
        : [];
    });
}

const dt = 1 / 30;
function setup() {
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {});
  prefabs.register(tentaclePrefabs());
  // The recording is in daylight, where a pigman keeps its target.
  prefabs.register(pigmanPrefabs({ isInLight: () => true }));
  const traces: Trace[] = [];
  const ids = new Map<unknown, string>();
  let tick = 0;
  /** Traces `spawned` as `entity`. */
  function watch(spawned: PrefabInstance, entity: string): PrefabInstance {
    const inst = spawned;
    if (!(inst instanceof PigmanInstance || inst instanceof TentacleInstance)) {
      throw new Error(`${spawned.prefab} is not of these scenes`);
    }
    ids.set(inst, entity);
    inst.sg!.onNewState(({ name }) => traces.push({ tick, entity, kind: 'state', name }));
    for (const name of EVENTS) {
      spawned.ListenForEvent(name, (_, data) => {
        const { damage, target }: { damage?: number; target?: unknown } = data ?? {};
        traces.push({ tick, entity, kind: 'event', name, damage, target: ids.get(target) });
      });
    }
    const { combat } = inst.components;
    const strike = combat.DoAttack.bind(combat);
    vi.spyOn(combat, 'DoAttack').mockImplementation((...args) => {
      traces.push({ tick, entity, kind: 'strike', name: 'combat:DoAttack' });
      return strike(...args);
    });
    return inst;
  }
  /** Spawns a prefab `x`, `z` DST units from the origin and traces it as `entity`. */
  const spawn = (prefab: string, entity: string, x: number, z: number) =>
    watch(prefabs.spawn(prefab, new THREE.Vector3(dstUnitsToWorld(x), 0, dstUnitsToWorld(z))), entity);
  return {
    watch,
    tick: () => tick,
    traces,
    /** What the book does for each tentacle: SpawnPrefab, then tentacle.sg:GoToState("attack_pre"). */
    raise(entity: string, x: number, z: number) {
      const inst = spawn(TENTACLE_ID, entity, x, z) as TentacleInstance;
      inst.sg!.goToState('attack_pre');
    },
    spawn,
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(dt);
        Update(dt);
      }
    },
    dispose() {
      prefabs.dispose();
      displays.dispose();
    },
  };
}

let sources: ReturnType<typeof bindTestWorld>;
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  let seed = 42;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  });
  sources = bindTestWorld();
});
afterEach(() => {
  sources.unbind();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The ticks from entering `from` to its strikes, or to entering `to`, for each time the state ran that far. */
function lengths(traces: Trace[], entity: RegExp, from: string, to: string | 'strike'): number[] {
  const entered = new Map<string, Trace>();
  return traces.flatMap(trace => {
    if (!entity.test(trace.entity) || trace.kind === 'event') {
      return [];
    }
    const state = entered.get(trace.entity);
    if (trace.kind === 'state') {
      entered.set(trace.entity, trace);
    }
    return state?.name === from && (trace.kind === 'strike' ? 'strike' : trace.name) === to
      ? [trace.tick - state.tick]
      : [];
  });
}

/**
 * The TS graph leaves a state up to one tick before the Lua one, whose SGManager processes an elapsed clip or frame on
 * the next update (tentacleReplay.test.ts).
 */
function expectLengths(ts: Trace[], lua: Trace[], entity: RegExp, from: string, to: string) {
  const label = `${from} → ${to}`;
  const expected = lengths(lua, entity, from, to);
  const actual = lengths(ts, entity, from, to);
  expect(expected, label).not.toHaveLength(0);
  expect(actual, label).not.toHaveLength(0);
  for (const length of actual) {
    expect(length, label).toBeGreaterThanOrEqual(Math.min(...expected) - 1);
    expect(length, label).toBeLessThanOrEqual(Math.max(...expected));
  }
}

/** Whom an entity targets at the end of `tick`. */
function targetAt(traces: Trace[], entity: string, tick: number): string | undefined {
  return traces
    .filter(
      trace =>
        trace.entity === entity && trace.tick <= tick && ['newcombattarget', 'droppedtarget'].includes(trace.name),
    )
    .map(({ name, target }) => (name === 'newcombattarget' ? target : undefined))
    .at(-1);
}

/** A reader at the origin with the book, whose tentacles are traced as they rise. The effects are only counted. */
function setupReader(world: ReturnType<typeof setup>) {
  const reader = testPlayer({ tags: ['character'] });
  addComponent(reader, 'sanity', Sanity, 100);
  // The tentacle book reads none of the world's services.
  const component = new Reader<typeof reader, BookWorld>(reader, {} as BookWorld);
  const ShakeCamera = vi.fn();
  setAllPlayers({ ShakeCamera });
  const book = testItem({ itemId: 'book_tentacles', count: 1 });
  book.configure(BOOK_ITEM_SPECS.book_tentacles);
  const tentacles: PrefabInstance[] = [];
  const splashes: { tick: number; position: THREE.Vector3 }[] = [];
  const SpawnPrefab = TheSim.SpawnPrefab.bind(TheSim);
  vi.spyOn(TheSim, 'SpawnPrefab').mockImplementation((prefab, position, skin) => {
    if (prefab === 'splash_ocean') {
      splashes.push({ tick: world.tick(), position: new THREE.Vector3().copy(position) });
      return undefined;
    }
    const inst = SpawnPrefab(prefab, position, skin);
    if (inst && prefab === TENTACLE_ID) {
      tentacles.push(world.watch(inst, `tentacle#${tentacles.length + 1}`));
    }
    return inst;
  });
  return { reader, component, book, tentacles, splashes, ShakeCamera };
}

it('reads the book for three tentacles that strike twice without a target and sink back, as the recording does', () => {
  const { operations } = scenes.find(({ name }) => name === 'tentacles-alone')!;
  const lua = recorded('tentacles-alone').filter(({ entity }) => TENTACLES.includes(entity));
  const world = setup();
  try {
    const { reader, component, book, tentacles, splashes, ShakeCamera } = setupReader(world);
    const uses = book.components.finiteuses.GetUses();
    expect(component.Read(book)).toEqual([true]);
    // What the read costs is paid at once, before the first tentacle.
    const { args } = operations.find(({ name }) => name === 'finiteuses:Use')!;
    expect(uses - book.components.finiteuses.GetUses()).toBe(args![0]);
    const { data } = operations.find(({ name }) => name === 'sanitydelta')!;
    expect(reader.components.sanity!.GetPercent()).toBe(data!.newpercent);
    expect(tentacles).toHaveLength(0);

    reader.setPosition(dstUnitsToWorld(40), 0, 0);
    world.advance(150);
    const splashed = operations
      .filter(({ entity, name }) => entity?.startsWith('splash_ocean#') && name === 'SpawnPrefab')
      .map(({ tick }) => tick);
    expect(splashes.map(({ tick }) => tick)).toEqual(splashed);
    expect(splashes.map(({ position }) => position)).toEqual(tentacles.map(({ position }) => position));
    expect(ShakeCamera).toHaveBeenCalledTimes(3);
    for (const { position } of tentacles) {
      // math.random(3, 8) from where the book was read.
      const radius = position.length() / dstUnitsToWorld(1);
      expect(radius).toBeCloseTo(Math.round(radius), 6);
      expect(Math.round(radius)).toBeGreaterThanOrEqual(3);
      expect(Math.round(radius)).toBeLessThanOrEqual(8);
    }
    for (const entity of TENTACLES) {
      const [ts, expected] = [world.traces, lua].map(traces => traces.filter(trace => trace.entity === entity));
      expect(
        ts.map(({ kind, name }) => [kind, name]),
        entity,
      ).toEqual(expected.map(({ kind, name }) => [kind, name]));
      expect(ts[0].tick, entity).toBe(expected[0].tick);
      for (const [index, { tick, name }] of ts.entries()) {
        // Up to one tick for each of attack_pre, attack and attack_post.
        expect(expected[index].tick - tick, `${entity} ${name}`).toBeGreaterThanOrEqual(0);
        expect(expected[index].tick - tick, `${entity} ${name}`).toBeLessThanOrEqual(3);
      }
    }
  } finally {
    world.dispose();
  }
});

it('refuses to read where no tentacle can rise, at no cost', () => {
  const world = setup();
  try {
    const { reader, component, book, tentacles } = setupReader(world);
    TheWorld.BindMap(worldMap({ IsPassableAtPoint: () => false }));
    const uses = book.components.finiteuses.GetUses();
    expect(component.Read(book)).toEqual([false, 'NOTENTACLEGROUND']);
    world.advance(30);
    expect(tentacles).toHaveLength(0);
    expect(book.components.finiteuses.GetUses()).toBe(uses);
    expect(reader.components.sanity!.GetPercent()).toBe(1);
  } finally {
    world.dispose();
  }
});

it('fights the pigmen around it as the recording does', () => {
  const lua = recorded('tentacles-pigmen');
  const world = setup();
  try {
    // Within reach of each other: who walks where follows math.random, which the two do not share.
    const pigmen = ['pig1', 'pig2', 'pig3'];
    world.spawn('pigman', pigmen[0], 3, 0);
    world.spawn('pigman', pigmen[1], 0, 3);
    world.spawn('pigman', pigmen[2], -3, 0);
    world.raise('tentacle#1', 0, 0);
    world.advance(160);

    const pigman = /^pig/;
    const tentacle = /^tentacle#/;
    for (const traces of [world.traces, lua]) {
      const damage = (entity: RegExp) => [
        ...new Set(
          traces.filter(trace => trace.name === 'attacked' && entity.test(trace.entity)).map(trace => trace.damage),
        ),
      ];
      expect(damage(pigman)).toEqual([34]);
      expect(damage(tentacle)).toEqual([33]);
      // The first pigman struck is staggered at once, and by then every pigman fights a tentacle: it called for help.
      const { tick, entity: struck } = traces.find(({ name, entity }) => name === 'attacked' && pigman.test(entity))!;
      expect(traces).toContainEqual({ tick, entity: struck, kind: 'state', name: 'hit' });
      for (const entity of new Set(traces.map(trace => trace.entity).filter(entity => pigman.test(entity)))) {
        expect(targetAt(traces, entity, tick), entity).toMatch(tentacle);
      }
      // The first blow of a pigman staggers the tentacle too.
      const blow = traces.find(({ name, entity }) => name === 'attacked' && tentacle.test(entity))!;
      expect(traces).toContainEqual({ tick: blow.tick, entity: blow.entity, kind: 'state', name: 'hit' });
    }
    expectLengths(world.traces, lua, tentacle, 'attack_pre', 'attack');
    expectLengths(world.traces, lua, tentacle, 'attack', 'strike');
    expectLengths(world.traces, lua, tentacle, 'attack', 'attack');
    expectLengths(world.traces, lua, tentacle, 'hit', 'attack');
    expectLengths(world.traces, lua, pigman, 'hit', 'idle');
    expectLengths(world.traces, lua, pigman, 'attack', 'strike');
    expectLengths(world.traces, lua, pigman, 'attack', 'idle');
  } finally {
    world.dispose();
  }
});
