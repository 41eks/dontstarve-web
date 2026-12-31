import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { GROUND_COLLISION_GROUP } from '../../componets/src/physicsBinding';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import type { ItemEntity } from '../../inventory/src';
import { addComponent } from '../src/components';
import { InstanceAnimState } from '../src/instanceAnimState';
import type { PrefabInstance } from '../src/prefabInstance';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { Update } from '../src/update';

type Position = [number, number, number];
interface Operation {
  tick: number;
  entity: string;
  kind: string;
  name: string;
  args?: unknown[];
}
interface RecordedScene {
  name: string;
  entities: { id: string; prefab?: string; position?: Position; health?: number; damage?: number; radius?: number }[];
  steps: Record<string, unknown>[];
  operations: Operation[];
  states: { entities: { entity: string; valid: boolean; health?: number; state?: string }[] }[];
}

const recorded = async (profile: string, name: string): Promise<RecordedScene> => {
  const file = new URL(`../../../tools/profile/snapshots/${profile}.json`, import.meta.url);
  const { scenes } = JSON.parse(await readFile(file, 'utf8')) as { scenes: RecordedScene[] };
  return scenes.find(scene => scene.name === name)!;
};

/** What happens to an entity that the scenes compare, in order. How long it walks, and in how many strides, is not. */
const EVENTS = [
  'attacked',
  'knockback',
  'death',
  'oneat',
  'oneaten',
  'trapped',
  'ontrapped',
  'springtrap',
  'harvesttrap',
  'dropitem',
  'onremove',
  'ms_enterwater',
  'onignite',
  'onburnt',
  'onextinguish',
  'firedamage',
];
const CLIPS = ['PlayAnimation', 'PushAnimation'] as const;
/** `lines` with one stride of each walk. */
const strides = (lines: string[]) =>
  lines.filter((line, i) => i < 2 || !/moving$|walk_loop/.test(line) || line !== lines[i - 2]);
/** The states among `lines`, of a walk one. */
const states = (lines: string[]) => strides(lines).filter(line => line.startsWith('state '));

const luaTrace = ({ operations }: RecordedScene, id: string): string[] =>
  strides(
    operations.flatMap(({ entity, kind, name, args = [] }) => {
      if (entity !== id) {
        return [];
      }
      if (kind === 'state') {
        return [`state ${name}`];
      }
      const method = name.split(':')[1];
      if (name.startsWith('AnimState:') && (CLIPS as readonly string[]).includes(method)) {
        return [`${method} ${String(args[0])}${args[1] === true ? ' loop' : ''}`];
      }
      return kind === 'event' && EVENTS.includes(name) ? [name] : [];
    }),
  );

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Runs the recorded scene's entities and steps on the ported prefabs, and returns what happened to each entity. */
async function replay(scene: RecordedScene, draw: () => number) {
  const { entities, steps, operations } = scene;
  const sources = bindTestWorld();
  sources.cycle.set('night');
  vi.spyOn(Math, 'random').mockImplementation(draw);
  const inventory = createPickupInventory();
  const physics = new PhysicsWorld({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: new CANNON.Material('ground') });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.collisionFilterGroup = GROUND_COLLISION_GROUP;
  physics.addBody(ground);
  const world = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
    {},
    {},
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    physics,
  );
  const carried = createInventoryStore([]);
  const insts = new Map<string, PrefabInstance>();
  const traces: Record<string, string[]> = {};
  for (const { id, prefab, position = [0, 0, 0], health = 1, damage = 0, radius } of entities) {
    const at = new THREE.Vector3(...position.map(value => dstUnitsToWorld(value)));
    let inst: PrefabInstance;
    if (prefab) {
      inst = SpawnPrefab(prefab, at)!;
    } else {
      inst = testPlayer({ tags: ['character'], position: at, inventory: carried }) as unknown as PrefabInstance;
      addComponent(inst, 'health', Health, health);
      addComponent(inst, 'combat', Combat).SetDefaultDamage(damage);
      inst.physicsRadiusOverride = radius;
    }
    insts.set(id, inst);
    const trace: string[] = (traces[id] = []);
    const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
    vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data?: unknown) => {
      if (EVENTS.includes(event)) {
        trace.push(event);
      }
      PushEvent(event, data);
    }) as never);
    // The recording has a state before what its onenter does.
    const sg = (inst as { sg?: object }).sg as { enterState(name: string, data: unknown): void } | undefined;
    if (sg) {
      const enterState = sg.enterState.bind(sg);
      vi.spyOn(sg, 'enterState').mockImplementation((state, data) => {
        trace.push(`state ${state}`);
        enterState(state, data);
      });
    }
    const PushEventImmediate = inst.PushEventImmediate.bind(inst) as (event: string, data?: unknown) => boolean;
    vi.spyOn(inst, 'PushEventImmediate').mockImplementation(((event: string, data?: unknown) => {
      if (EVENTS.includes(event)) {
        trace.push(event);
      }
      return PushEventImmediate(event, data);
    }) as never);
  }
  for (const method of CLIPS) {
    const original = InstanceAnimState.prototype[method];
    vi.spyOn(InstanceAnimState.prototype, method).mockImplementation(function (this: InstanceAnimState, clip, loop) {
      for (const [id, inst] of insts) {
        if (inst.AnimState === this) {
          traces[id].push(`${method} ${clip}${loop === true ? ' loop' : ''}`);
        }
      }
      original.call(this, clip, loop);
    });
  }

  const get = (id: string) => insts.get(id)!;
  /**
   * How long the spider takes to get somewhere is drawn. What is done to it on the recorded `tick` is done here once it is
   * in the state it was in there, for as long. A scene without `spider` goes by the ticks.
   */
  const reached = (tick: number) => {
    if (!traces.spider) {
      return () => false;
    }
    const before = operations.filter(op => op.entity === 'spider' && op.tick <= tick);
    const since = before.findLast(({ kind }) => kind === 'state')?.tick ?? 0;
    const count = states(luaTrace({ ...scene, operations: before }, 'spider')).length;
    let ticks = 0;
    return () => states(traces.spider).length >= count && ticks++ >= tick - since;
  };
  let recordedTick = 0;
  const run: Record<string, (value: never) => void | Promise<void>> = {
    async advance(ticks: number) {
      recordedTick += ticks;
      const done = reached(recordedTick);
      for (let i = 0; i < (traces.spider ? 2 : 1) * ticks && !done(); i++) {
        scheduler.advance(1 / 30);
        Update(1 / 30);
        physics.step(1 / 30);
        // The effects that take a change of physics to its body run in a microtask, as between two frames.
        await Promise.resolve();
      }
    },
    carry: ([item, owner]: [string, string]) => void get(owner).components.inventory!.GiveItem(get(item) as ItemEntity),
    setTrap: ([id, bait]: [string, string?]) => {
      const { trap } = (get(id) as ItemEntity).components;
      trap!.Set();
      if (bait) {
        trap!.SetBait(get(bait) as ItemEntity);
      }
    },
    checkTrap: ([id, doer]: [string, string]) => (get(id) as ItemEntity).components.trap!.Harvest(get(doer) as never),
    ignite: ([id, source]: [string, string]) => get(id).components.burnable!.Ignite(undefined, get(source)),
    target: ([id, target]: [string, string]) => void get(id).components.combat!.SetTarget(get(target)),
    hit: ([id, by, damage]: [string, string, number]) => void get(id).components.combat!.GetAttacked(get(by), damage),
    call: ([id, method]: [string, string]) => {
      const inst = get(id) as unknown as Record<string, (inst: unknown) => void>;
      inst[method](inst);
    },
  };
  for (const step of steps) {
    const [[kind, value]] = Object.entries(step);
    await run[kind](value as never);
  }
  const ends = [...insts].map(([entity, inst]) => ({
    entity,
    valid: inst.isValid(),
    health: inst.components.health?.currenthealth,
  }));
  const happened = Object.fromEntries(Object.entries(traces).map(([id, trace]) => [id, strides(trace)]));
  world.dispose();
  carried.dispose();
  inventory.dispose();
  sources.unbind();
  return { traces: happened, ends };
}

/** What is drawn in a scene, if not 0.5: when a trap looks, here before the spider has its head down. */
const DRAWS: Readonly<Record<string, number>> = { 'spider spider-killed-in-trap': 0.1 };

/** The scenes of tools/profile/spider-scenes.mjs. The other spiders share spider's stategraph and brain. */
describe.each(['spider', 'spider_water'])('%s', prefab => {
  it.each([
    'spider-eats',
    'spider-eats-interrupted',
    'spider-trapped',
    'spider-trapped-unbaited',
    'spider-killed-in-trap',
    'spider-bombed-in-trap',
    'spider-bombed',
  ])('goes through %s as the recorded one', async name => {
    const scene = await recorded(prefab, name);
    const { traces, ends } = await replay(scene, () => DRAWS[`${prefab} ${name}`] ?? 0.5);
    for (const { id } of scene.entities.filter(entity => !['player', 'bomb'].includes(entity.id))) {
      expect(traces[id], id).toEqual(luaTrace(scene, id));
    }
    expect(ends).toEqual(scene.states.at(-1)!.entities.map(({ entity, valid, health }) => ({ entity, valid, health })));
  });
});

// commonstates.lua 3172-3177 and 3331-3341: what lands in the water swims there, instead of lying until its clip is over.
it('lets the water spider that is thrown into the water swim', async () => {
  const scene = await recorded('spider_water', 'spider-bombed');
  worldMap({ IsPassableAtPoint: x => x > dstUnitsToWorld(-1) });
  const { traces } = await replay(scene, () => 0.5);
  expect(states(traces.spider).slice(0, 2)).toEqual(['state knockback', 'state idle']);
  expect(traces.spider.filter(line => line.startsWith('ms_'))).toEqual(['ms_enterwater']);
});

/** Those that burn alike: MakeMediumBurnableCharacter, and the panic of their brain. */
const SPIDERS = [
  'spider',
  'spider_dropper',
  'spider_healer',
  'spider_hider',
  'spider_moon',
  'spider_spitter',
  'spider_warrior',
  'spider_water',
];

/**
 * How hot the fire gets, and where the burning one runs, is drawn: what is compared is what the fire does to it, in its
 * order, and that it runs. Their `standard-sinking` is recorded but not replayed: there is no drownable, which sinks them and washes
 * them ashore.
 */
it.each(SPIDERS)('burns %s, and lets it run, as the recorded one', async prefab => {
  const scene = await recorded(prefab, 'standard-set-on-fire');
  // Both panic, the burning one and the one its fire hurts: with the same draws they would run side by side.
  // The seed is one with which none taunts first and the hider runs, as recorded: at times it hides in its shell, there too.
  let seed = 8 * 7919;
  const { traces, ends } = await replay(scene, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const burns = (lines: string[]) => lines.filter(line => /^(onignite|onburnt|onextinguish)$/.test(line));
  const damage = (lines: string[]) => lines.filter(line => line === 'firedamage').length;
  /** The states it goes through until the fire is out, however many strides it takes. */
  const running = (lines: string[]) =>
    lines
      .slice(0, lines.indexOf('onburnt'))
      .filter(line => line.startsWith('state '))
      .filter((line, i, all) => line !== all[i - 1]);
  const lua = (id: string) => luaTrace(scene, id);
  expect(burns(traces.subject)).toEqual(burns(lua('subject')));
  expect(running(traces.subject)).toEqual(running(lua('subject')));
  // It hurts every half second, once it has for more than 1 s: whether the third is past that is a matter of rounding.
  expect(Math.abs(damage(traces.subject) - damage(lua('subject')))).toBeLessThanOrEqual(1);
  expect(damage(traces.near) > 0).toBe(damage(lua('near')) > 0);
  expect(damage(traces.far)).toBe(0);
  const health = Object.fromEntries(ends.map(end => [end.entity, end.health!]));
  expect(health.subject).toBeLessThan(health.near);
  expect(health.near).toBeLessThan(health.far);
});
