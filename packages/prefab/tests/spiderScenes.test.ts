import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { Combat } from '../../componets/src/combat';
import type { Drownable } from '../../componets/src/drownable';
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
import { WalkablePlatformManager } from '../../componets/src/walkableplatform';
import { bishopPrefabs } from '../src/bishop';
import { boatPrefabs } from '../src/boat';
import { addComponent } from '../src/components';
import { fruitDragonPrefabs } from '../src/fruitdragon';
import { glommerPrefabs } from '../src/glommer';
import { grassGekkoPrefabs } from '../src/grassgekko';
import { InstanceAnimState } from '../src/instanceAnimState';
import { knightPrefabs } from '../src/knight';
import type { PrefabInstance } from '../src/prefabInstance';
import { mandrakeActivePrefabs } from '../src/mandrake_active';
import { monkeyPrefabs } from '../src/monkey';
import { leifPrefabs } from '../src/leif';
import { friendlyFruitFlyPrefabs } from '../src/friendlyfruitfly';
import { lordFruitFlyPrefabs } from '../src/lordfruitfly';
import { beeGuardPrefabs } from '../src/beeguard';
import { rookPrefabs } from '../src/rook';
import { slurtlePrefabs } from '../src/slurtle';
import { wormPrefabs } from '../src/worm';
import { chesterPrefabs } from '../src/chester';
import { shadowThrallHandsPrefabs } from '../src/shadowthrall_hands';
import { shadowThrallHornsPrefabs } from '../src/shadowthrall_horns';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { TheWorld } from '../src/TheWorld';
import { WORLD_TILES } from '../src/turfMap';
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
  'onsink',
  'on_washed_ashore',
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
async function replay(scene: RecordedScene, draw: () => number, cycle: 'day' | 'night' = 'night') {
  const { entities, steps, operations } = scene;
  const sources = bindTestWorld();
  sources.cycle.set(cycle);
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
  world.prefabs.register(boatPrefabs({}) as never);
  world.prefabs.register(knightPrefabs());
  world.prefabs.register(rookPrefabs({ physics }));
  world.prefabs.register(bishopPrefabs());
  world.prefabs.register(glommerPrefabs());
  world.prefabs.register(mandrakeActivePrefabs());
  world.prefabs.register(monkeyPrefabs({ FindVisualNodeAtPoint: () => ({ node: undefined, index: 0 }) }));
  world.prefabs.register(slurtlePrefabs());
  world.prefabs.register(wormPrefabs());
  world.prefabs.register(chesterPrefabs({ inventory, mountFx: () => {} } as never));
  world.prefabs.register(shadowThrallHandsPrefabs());
  world.prefabs.register(shadowThrallHornsPrefabs({}));
  world.prefabs.register(leifPrefabs());
  world.prefabs.register(friendlyFruitFlyPrefabs());
  world.prefabs.register(lordFruitFlyPrefabs());
  world.prefabs.register(beeGuardPrefabs({ physics }));
  world.prefabs.register(grassGekkoPrefabs({}));
  world.prefabs.register(fruitDragonPrefabs({}));
  const platforms = TheWorld.AddComponent('walkableplatformmanager', new WalkablePlatformManager());
  // hullhealth's leaks are not ported: the boat dies in the tick the recorded one does.
  const death = operations.find(({ entity, name }) => entity === 'boat' && name === 'death')?.tick;
  let tick = 0;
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
        tick += 1;
        if (tick === death) {
          (get('boat').components as { health: { Kill(): void } }).health.Kill();
        }
        scheduler.advance(1 / 30);
        Update(1 / 30);
        platforms.PostUpdate();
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
    fall: (id: string) => {
      get(id).setPosition(dstUnitsToWorld(-10), 0, 0);
      (get(id).components as { drownable?: Drownable }).drownable!.CheckDrownable();
    },
    knock: ([id, knocker]: [string, string]) =>
      void get(id).PushEvent('knockback', { knocker: get(knocker), radius: dstUnitsToWorld(3.5), strengthmult: 1 }),
    knockDown: ([id, knocker]: [string, string]) =>
      void get(id).PushEvent('knockback', {
        knocker: get(knocker),
        radius: dstUnitsToWorld(3.5),
        strengthmult: 1,
        forcelanded: true,
      }),
    // The leak's, above.
    health: () => {},
    leak: () => {},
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
    x: inst.getPosition().x / dstUnitsToWorld(1),
    wet: (inst as { GetIsWet?(): boolean }).GetIsWet?.(),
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
    expect(ends.map(({ entity, valid, health }) => ({ entity, valid, health }))).toEqual(
      scene.states.at(-1)!.entities.map(({ entity, valid, health }) => ({ entity, valid, health })),
    );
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
 * order, and that it runs.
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

/** The sea around the boat, and the land that the recorded world washes ashore at. */
function sea() {
  const land = (x: number) => x > dstUnitsToWorld(50);
  worldMap({
    IsVisualGroundAtPoint: land,
    GetTileAtPoint: x => (land(x) ? WORLD_TILES.GRASS : WORLD_TILES.OCEAN_ROUGH),
  });
  TheWorld.AddComponent('playerspawner', { GetAnySpawnPoint: () => [dstUnitsToWorld(100), 0, 0] });
}

// The water spider's graph has no sink state: it swims.
it.each([
  ...SPIDERS.filter(prefab => prefab !== 'spider_water'),
  'knight',
  'rook',
  'bishop',
  'rabbit',
  'grassgekko',
  'fruitdragon',
  'monkey',
  'slurtle',
  'snurtle',
  'leif',
])('sinks %s with its boat and washes it ashore, as the recorded one', async prefab => {
  const scene = await recorded(prefab, 'standard-sinking');
  sea();
  // The recorded ones stay awake by day; a leif that sleeps at night would be woken in the water.
  const { traces, ends } = await replay(scene, () => 0.5, prefab === 'leif' ? 'day' : 'night');
  /** From the sinking until it is up again; the fruit dragon may nap before. Whether the locomotor finds it over the water once more is drawn: it may stand. */
  const sinking = (lines: string[]) => {
    const from = lines.slice(lines.indexOf('state sink')).filter(line => line !== 'onsink');
    return from.slice(0, from.indexOf('state idle') + 1);
  };
  expect(sinking(traces.subject)).toEqual(sinking(luaTrace(scene, 'subject')));
  expect(sinking(traces.subject)).toContain('state washed_ashore');
  const end = ends.find(({ entity }) => entity === 'subject')!;
  const { health } = scene.states.at(-1)!.entities.find(({ entity }) => entity === 'subject')!;
  // Only what can be carried gets wet.
  expect(end).toMatchObject({
    valid: true,
    health,
    wet: prefab.startsWith('spider') || prefab === 'rabbit' || undefined,
  });
  // drownable.lua 121-129: up to 7.5 units from the shore it is sent to, and a few steps since.
  expect(Math.abs(end.x - 100)).toBeLessThan(15);
});

/** commonstates.lua AddKnockbackStates, which each of their graphs adds: the gekko's go on to `scare`, the others' to `idle`. */
it.each([
  ['rabbit', 'idle'],
  ['glommer', 'idle'],
  ['fruitdragon', 'idle'],
  ['monkey', 'idle'],
  ['slurtle', 'idle'],
  ['mandrake_active', 'idle'],
  ['friendlyfruitfly', 'idle'],
  ['lordfruitfly', 'idle'],
  ['bee', 'idle'],
  ['beeguard', 'idle'],
  ['grassgekko', 'scare'],
])('knocks a %s away', async (prefab, next) => {
  const entities: RecordedScene['entities'] = [
    { id: 'subject', prefab, position: [2, 0, 0] },
    { id: 'knocker', prefab: 'knight', position: [0, 0, 0] },
  ];
  const steps = [{ advance: 5 }, { knock: ['subject', 'knocker'] }, { advance: 60 }];
  const { traces, ends } = await replay({ name: '', entities, steps, operations: [], states: [] }, () => 0.5);
  const after = states(traces.subject.slice(traces.subject.indexOf('knockback')));
  expect(after.slice(0, 2)).toEqual(['state knockback', `state ${next}`]);
  expect(traces.subject).toContain('PlayAnimation knockback');
  expect(ends[0].x).toBeGreaterThan(3);
});

/** SGslurtle.lua 418-424: thrown down where it stood, its `hit_out` ends in a callback, as no other graph's does. */
it('lets a slurtle that was thrown down get up', async () => {
  const entities: RecordedScene['entities'] = [
    { id: 'subject', prefab: 'slurtle', position: [2, 0, 0] },
    { id: 'knocker', prefab: 'knight', position: [0, 0, 0] },
  ];
  const steps = [{ advance: 5 }, { knockDown: ['subject', 'knocker'] }, { advance: 60 }];
  const { traces } = await replay({ name: '', entities, steps, operations: [], states: [] }, () => 0.5);
  const after = states(traces.subject.slice(traces.subject.indexOf('knockback')));
  expect(after.slice(0, 2)).toEqual(['state knockbacklanded', 'state idle']);
  expect(traces.subject).toContain('PlayAnimation hit_out');
});

/** The void west of the spider, and the land that is found from there. */
function chasm() {
  const land = (x: number) => x > dstUnitsToWorld(-1);
  worldMap({
    IsVisualGroundAtPoint: land,
    GetTileAtPoint: x => (land(x) ? WORLD_TILES.GRASS : WORLD_TILES.IMPASSABLE),
  });
  TheWorld.AddComponent('playerspawner', { GetAnySpawnPoint: () => [dstUnitsToWorld(100), 0, 0] });
}

it.each(['spider', 'worm', 'shadowthrall_hands', 'shadowthrall_horns', 'chester'])(
  'drops a %s that gets over the void on land again',
  async prefab => {
    chasm();
    // It is back after 4 s; the worm then wanders on.
    const steps = [{ advance: 5 }, { fall: 'subject' }, { advance: 220 }];
    const scene = { name: '', entities: [{ id: 'subject', prefab }], steps, operations: [], states: [] };
    const { traces, ends } = await replay(scene, () => 0.5);
    const fall = states(traces.subject.slice(traces.subject.indexOf('state abyss_fall')));
    expect(fall.slice(0, 3)).toEqual(['state abyss_fall', 'state abyss_drop', 'state idle']);
    expect(ends[0].valid).toBe(true);
    // The others, no items, have no wetness at all.
    expect(ends[0].wet).toBe(prefab === 'spider' ? false : undefined);
    expect(Math.abs(ends[0].x - 100)).toBeLessThan(10);
  },
);

// inventoryitem.lua 513-549: a thrown spider is an item in flight. Leaving the knockback lands it, over the void, where it
// sinks as any other item does, before drownable could bring it back.
it('loses a spider that is thrown over the void', async () => {
  chasm();
  const { traces } = await replay(await recorded('spider', 'spider-bombed'), () => 0.5);
  expect(states(traces.spider)).toEqual(['state knockback', 'state abyss_fall']);
  expect(traces.spider.at(-1)).toBe('onremove');
});
