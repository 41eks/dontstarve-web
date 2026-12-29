import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { strFromU8, unzipSync } from 'fflate';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import type { BehaviourNode } from '../../packages/behaviours/src/behaviourtree';
import { Age } from '../../packages/componets/src/age';
import { AnimPlayback } from '../../packages/componets/src/animPlayback';
import { Combat } from '../../packages/componets/src/combat';
import { ElectricAttacks } from '../../packages/componets/src/electricattacks';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health, type HealthSaveData } from '../../packages/componets/src/health';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { Update } from '../../packages/prefab/src/update';
import { addComponent } from '../../packages/prefab/src/components';
import { EvergreenInstance, evergreenRegistration, type EvergreenWorld } from '../../packages/prefab/src/evergreens';
import { LEIF_CONFIG as CONFIG } from '../../packages/prefab/src/generated/leif.schema';
import {
  LEIF_ART,
  LEIF_ID,
  LEIF_IDS,
  LEIF_SPARSE_ID,
  LeifInstance,
  leifRegistration,
  type LeifWorld,
} from '../../packages/prefab/src/leif';
import {
  configurePineconeEntity,
  pineconeSaplingRegistration,
  PineconeSaplingInstance,
} from '../../packages/prefab/src/pinecone_sapling';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { SoundEmitter } from '../../packages/prefab/src/soundEmitter';
import { StateGraphInstance } from '../../packages/stategraphs/src/stategraph';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { createClusterSaveZip } from '../../src/save/download';
import { serializeSave } from '../../src/save/serialize';
import { registerPrefabFamily } from '../../src/scenePrefabs/registry';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const position = new Vector3(120, 0, -80);
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

let unbindMap: () => void;
let stopTrace: (() => void) | undefined;
beforeEach(() => {
  unbindMap = BindTileMapSize(2 ** 13);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  stopTrace?.();
  stopTrace = undefined;
  unbindMap();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const displays = new PrefabDisplayGroup(new Scene());
  const active = createSignal(true);
  const sources = bindTestWorld();
  const bag = createPickupInventory();
  const originTile = new TileTracker(() => new Vector3()).tile.value;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics: new World(),
    tickingarea: tile => createMemo(() => active.get() && tile.get() !== originTile),
  });
  const registry = new EntityRegistry([], prefabs, () => position);
  const { instance: player, display: playerDisplay } = createEmptyEntity('wilson');
  player.addTag('player');
  player.setPosition(900, 0, 900);
  prefabs.track(player);
  const world = {
    getWatchWorldContent: sources.getWatchWorldContent,
    player: playerDisplay.model,
    worldEvents: { emit: vi.fn() },
    fx: { spawn: vi.fn(), shatter: vi.fn(), collapse: vi.fn() },
    isWalkable: () => true,
    spawnLoot: vi.fn(),
  } as unknown as LeifWorld;
  registerPrefabFamily({ prefabs, registry }, leifRegistration, world);
  return {
    active,
    bag,
    player,
    prefabs,
    registry,
    sources,
    world,
    leif(id: string): LeifInstance {
      const inst = prefabs.get(id) ?? prefabs.instances(id).next().value;
      if (!(inst instanceof LeifInstance)) {
        throw new Error(`Expected the leif ${id}`);
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      bag.dispose();
      sources.unbind();
    },
  };
}

const saved: EntitySaveRecord = {
  id: 'saved:leif',
  transform: { position: [120, 0, -80], rotationY: 0 },
  components: {
    // A Lua save leaves out a maximum that is the default.
    health: { health: 1050 } as HealthSaveData,
    leifscale: 0.7,
    houndfriend: true,
  },
};

it('loads a small lumpy leif, the same after its tile sleeps and wakes', async () => {
  const context = setup();
  try {
    await context.registry.restoreAll({ [LEIF_SPARSE_ID]: [saved] });
    const inst = context.leif(saved.id);
    const [grey] = inst.sprite.getMultColour();
    expect(grey).toBeGreaterThanOrEqual(0.5);
    expect(grey).toBeLessThanOrEqual(1);
    for (const round of ['loaded', 'woken']) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
      expect(prefabDisplay(inst.transform.model)!.resolveFrame().length, round).toBeGreaterThan(0);
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'houndfriend']));
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: CONFIG.clips.idle_loop.name, loop: true },
      });
      expect(inst.sprite.getMultColour()).toEqual([grey, grey, grey, 1]);
      expect(inst.GetPersistData()).toMatchObject(saved.components);
      if (round === 'loaded') {
        context.active.set(false);
        await settle();
        expect(inst.status.value).toBe('asleep');
        context.active.set(true);
        await settle();
        expect(inst.status.value).toBe('active');
      }
    }
    // SetLeifScale
    const { combat, health, locomotor } = inst.components;
    expect(inst.transform.scale.x).toBeCloseTo(0.7);
    expect(inst.getPhysicsRadius()).toBeCloseTo(dstUnitsToWorld(0.35));
    expect([health.maxhealth, combat.defaultdamage]).toEqual([2100, 105]);
    expect(combat.attackrange).toBeCloseTo(dstUnitsToWorld(2.1));
    expect(locomotor.walkspeed).toBeCloseTo(dstUnitsToWorld(1.05));
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining(`/dst/data/anim/${LEIF_ART[LEIF_SPARSE_ID].buildArchives[0]}`),
    );
  } finally {
    context.dispose();
  }
});

/** The evergreens and pinecone saplings on the leifs' manager, and a player `days` old who chops them. */
function forest(context: ReturnType<typeof setup>, days: number) {
  const spawnPrefab = (id: string, at: Vector3) =>
    id === 'pine_needles_chop' ? createEmptyEntity(id).instance : context.prefabs.spawn(id, at);
  const world = {
    camera: new PerspectiveCamera(),
    worldEvents: { emit: vi.fn() },
    spawnPrefab,
    spawnGroundItem: vi.fn(),
    isOcean: () => false,
    dropLoot: vi.fn(),
    getWatchWorldContent: context.sources.getWatchWorldContent,
  };
  const target = { prefabs: context.prefabs, registry: context.registry };
  registerPrefabFamily(target, evergreenRegistration, world as unknown as EvergreenWorld);
  registerPrefabFamily(target, pineconeSaplingRegistration, world as never);
  const { player } = context;
  addComponent(player, 'health', Health).SetMaxHealth(1000);
  addComponent(player, 'combat', Combat);
  player.setPosition(position.x + dstUnitsToWorld(2), 0, position.z);
  const age = addComponent(player, 'age', Age);
  vi.spyOn(age, 'GetAgeInDays').mockReturnValue(days);
  const tree = (id: string, x: number) =>
    context.prefabs.spawn(id, position.clone().add(new Vector3(dstUnitsToWorld(x), 0, 0))) as EvergreenInstance;
  return { player, tree };
}

it('wakes a tree near the felled one as a leif of its size after the chopper', async () => {
  const context = setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { player, tree } = forest(context, 3);
    const felled = tree('evergreen_normal', 0);
    const target = tree('evergreen_sparse_tall', 5);
    const old = tree('evergreen_normal', 14.9);
    await settle();
    felled.components.workable!.WorkedBy(player, 100);
    expect(target.noleif).toBe(true);
    expect(old.noleif).toBeUndefined();
    const at = target.position.toArray();
    scheduler.advance(1);
    expect(target.isRemoved).toBe(true);
    const inst = context.leif(LEIF_SPARSE_ID);
    expect(inst.position.toArray()).toEqual(at);
    expect(inst.sg.stateName).toBe('spawn');
    expect(inst.components.combat.target).toBe(player);
    expect(inst.components.health.maxhealth).toBe(CONFIG.health * 1.25);
    expect(inst.sprite.getMultColour()).toEqual([0.5, 0.5, 0.5, 1]);
  } finally {
    context.dispose();
  }
});

it('leaves the trees alone before the third day', async () => {
  const context = setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { player, tree } = forest(context, 2);
    const felled = tree('evergreen_normal', 0);
    const target = tree('evergreen_tall', 5);
    await settle();
    felled.components.workable!.WorkedBy(player, 100);
    scheduler.advance(4);
    expect([target.isRemoved, target.noleif]).toEqual([false, undefined]);
  } finally {
    context.dispose();
  }
});

it('is put to sleep by a planted pinecone through the day, and woken by a chop', async () => {
  const context = setup();
  try {
    const { player, tree } = forest(context, 1);
    const chopped = tree('evergreen_tall', 10);
    const inst = context.prefabs.spawn(LEIF_ID, position) as LeifInstance;
    await settle();
    const PlaySound = vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(() => {});
    const plant = (roll: number) => {
      const item = context.bag.entities.create({ itemId: 'pinecone', count: 1 });
      configurePineconeEntity(item);
      vi.spyOn(Math, 'random').mockReturnValue(roll);
      const point = position.clone().add(new Vector3(dstUnitsToWorld(4), 0, 0));
      const SpawnPrefab = (id: string, at: Vector3) => context.prefabs.spawn(id, at) as PineconeSaplingInstance;
      expect(item.components.deployable!['ondeploy'](point, player as never, { SpawnPrefab } as never, 0)).toBe(true);
    };
    plant(0.9);
    expect(inst.components.sleeper.IsAsleep()).toBe(false);
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/creatures/leif/taunt_VO');
    plant(0.3);
    expect(inst.components.sleeper.IsAsleep()).toBe(true);
    scheduler.advance(1 / 30);
    expect(inst.sg.stateName).toBe('sleeping');
    // The 1000 seconds outlast the phases.
    context.sources.cycle.set('dusk');
    await settle();
    context.sources.cycle.set('day');
    await settle();
    scheduler.advance(20);
    expect(inst.components.sleeper.IsAsleep()).toBe(true);
    expect(inst.GetPersistData()).toMatchObject({ sleeping: true, sleep_time: expect.any(Number) });

    chopped.components.workable!.WorkedBy(player, 1);
    scheduler.advance(1);
    expect(inst.components.sleeper.IsAsleep()).toBe(false);
    expect(inst.sg.stateName).toBe('wake');
    expect(inst.components.combat.target).toBe(player);
  } finally {
    context.dispose();
  }
});

it('spawns both with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const context = setup();
  const reload = setup();
  const inventory = createPickupInventory();
  try {
    for (const id of LEIF_IDS) {
      expect(
        (await executeDebugCommand(`c_spawn("${id}")`, inventory, prefab => context.registry.spawn(prefab))).ok,
      ).toBe(true);
      expect((await executeDebugCommand(`c_give("${id}")`, inventory)).ok).toBe(false);
    }
    const inst = context.leif(LEIF_ID);
    inst.SetLeifScale(inst, 1.25);
    inst.components.health.SetPercent(0.5);
    inst.components.sleeper.GoToSleep(1000);
    let zip: Uint8Array | undefined;
    const save = async () => {
      const json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 40,
          playerTransform: { position: [120, 0, -80], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
      zip = await createClusterSaveZip(json, 'forest');
    };
    expect((await executeDebugCommand('c_save()', inventory, undefined, save)).ok).toBe(true);
    const entries = unzipSync(zip!);
    const text = strFromU8(entries['Cluster_1/Master.json']);
    const { session } = JSON.parse(text) as { session: { playerFile: string } };
    const { player } = JSON.parse(strFromU8(entries[`Cluster_1/${session.playerFile}`])) as { player: unknown };
    const { entities } = deserializeSave(text, SAVE_CATALOG, player).world;
    expect(entities[LEIF_SPARSE_ID]).toHaveLength(1);
    const [record] = entities[LEIF_ID]!;
    await reload.registry.restoreAll({ [LEIF_ID]: [record] });
    const restored = reload.leif(record.id);
    const { sleep_time, ...data } = inst.GetPersistData();
    expect(sleep_time).toEqual(expect.any(Number));
    // GoToSleep sets a new testtime as it is loaded, as SetTest does in Lua.
    expect(restored.GetPersistData()).toMatchObject(data);
    expect(restored.position.toArray()).toEqual(inst.position.toArray());
    expect(restored.components.health.currenthealth).toBeCloseTo((CONFIG.health * 1.25) / 2);
    expect(restored.components.sleeper.IsAsleep()).toBe(true);
    scheduler.advance(1 / 30);
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.transform_tree.name, loop: false });
  } finally {
    context.dispose();
    reload.dispose();
    inventory.dispose();
  }
}, 20_000);

interface ReplayStep {
  advance?: number;
  animationDone?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  event?: string;
  goToState?: string;
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
  returns?: unknown[];
  function?: { file: string; name?: string; parameters?: string[]; startLine: number };
}
interface Recording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      entities: {
        id: string;
        prefab?: string;
        position: [number, number, number];
        tags?: string[];
        health?: object;
        electricattacks?: boolean;
      }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const recordings = await Promise.all(
  LEIF_IDS.map(async id => {
    const url = new URL(`../../tools/profile/snapshots/${id}.json`, import.meta.url);
    return (JSON.parse(await readFile(url, 'utf8')) as { recordings: Recording[] }).recordings.map(r => ({ id, ...r }));
  }),
);
// Not ported: spawn_from_wintertree, which only winter_tree.lua enters.
const replays = recordings
  .flat()
  .filter(r => r.replay && r.scenario.name !== 'replay-spawn-wintertree')
  .map(r => [r.id, r.scenario.name, r] as const);

type Timed = [value: unknown, tick: number];
/** The same values in the same order, each within two ticks of Lua's, whose timeline compares float sums of dt. */
function expectNear(actual: readonly Timed[], expected: readonly Timed[], ticks = 2) {
  expect(actual.map(([value]) => value)).toEqual(expected.map(([value]) => value));
  actual.forEach(([value, at], i) =>
    expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(ticks),
  );
}
const rounded = (value: number) => Number(value.toFixed(4));
/** What a value is in both: inst, an entity's id, a primitive; nil and false alike; other objects only by being there. */
function plain(value: unknown, idOf: (value: object) => string | undefined, self?: number): unknown {
  if (typeof value === 'number') {
    return rounded(value);
  }
  if (typeof value !== 'object' || value === null) {
    return value || null;
  }
  const { kind, id, entity } = value as { kind?: string; id?: string; entity?: number };
  return kind === 'nil'
    ? null
    : kind === 'reference'
      ? entity === self
        ? 'inst'
        : 'player'
      : kind === 'entity'
        ? id
        : (idOf(value) ?? 'object');
}
/** Each entry without the repeats of an unchanged answer. */
const changes = (entries: readonly (readonly [string, unknown, ...unknown[]])[]) => {
  const byName: Record<string, unknown[]> = {};
  for (const [name, answer] of entries) {
    const list = (byName[name] ??= []);
    if (JSON.stringify(list.at(-1)) !== JSON.stringify(answer)) {
      list.push(answer);
    }
  }
  return byName;
};

it.each(replays)('replays %s %s as the Lua recording does', async (id, name, { scenario, replay }) => {
  const context = setup();
  try {
    const input = scenario.replay!;
    const { operations, secondsPerTick: dt } = replay!;
    const at = (p: readonly number[]) => new Vector3(p[0], p[1], p[2]).multiplyScalar(WORLD_SCALE).add(position);
    scheduler.advance(input.startTick * dt);
    const targets = new Map<string, PrefabInstance>();
    for (const e of input.entities) {
      let entity = context.player;
      if (e.id !== 'player') {
        entity = createEmptyEntity(e.prefab!).instance;
        context.prefabs.track(entity);
      }
      entity.copyPosition(at(e.position));
      e.tags?.forEach(tag => entity.addTag(tag));
      if (e.health) {
        addComponent(entity, 'health', Health).SetMaxHealth(10000);
        addComponent(entity, 'combat', Combat);
      }
      if (e.electricattacks) {
        addComponent(
          entity as PrefabInstance & { components: { electricattacks?: ElectricAttacks } },
          'electricattacks',
          ElectricAttacks,
          () => {},
        );
      }
      targets.set(e.id, entity);
    }
    vi.spyOn(LeifInstance.prototype, 'random').mockReturnValue(input.random);
    vi.spyOn(Math, 'random').mockReturnValue(input.random);

    let tick = 0;
    let done = false;
    const states: Timed[] = [];
    const animations: unknown[] = [];
    // The Lua engine delivers clip completion explicitly: pause only the clip clock.
    const play = AnimPlayback.prototype.PlayAnimation;
    vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
      done = false;
      animations.push(['PlayAnimation', clip, loop === true]);
      play.call(this, clip, loop);
      this.pause();
    });
    const push = AnimPlayback.prototype.PushAnimation;
    vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
      animations.push(['PushAnimation', clip, loop === true]);
      push.call(this, clip, loop);
    });
    vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
    vi.spyOn(AnimPlayback.prototype, 'resume').mockImplementation(() => {});
    const sounds: Timed[] = [];
    const playing = new Set<string>();
    vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation((path, name) => {
      sounds.push([path, tick]);
      if (name) {
        playing.add(name);
      }
    });
    vi.spyOn(SoundEmitter.prototype, 'PlayingSound').mockImplementation(name => playing.has(name));
    vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(name => void playing.delete(name));
    vi.spyOn(SoundEmitter.prototype, 'KillAllSounds').mockImplementation(() => playing.clear());
    const graph = StateGraphInstance.prototype as unknown as { enterState(name: string, params: unknown): void };
    const { enterState } = graph;
    vi.spyOn(graph, 'enterState').mockImplementation(function (this: object, state, params) {
      states.push([state, tick]);
      enterState.call(this, state, params);
    });
    const traced: { call: LuaCall; tick: number }[] = [];

    const inst = context.prefabs.spawn(id, position) as LeifInstance;
    stopTrace = traceLuaCalls(call => traced.push({ call, tick }));
    // The recording's freezable is frozen throughout its scenario, and its electric hit leaves no fire.
    vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(name === 'replay-freeze');
    const visits: [string, string, number][] = [];
    if (input.stategraphOnly) {
      inst.StopBrain('replay');
    } else {
      const watch = (node: BehaviourNode, path: string) => {
        const visit = node.Visit.bind(node);
        node.Visit = () => {
          visit();
          visits.push([path, String(node.status), tick]);
        };
        node.children?.forEach((child, i) => watch(child, `${path}.${i + 1}`));
      };
      const brain = inst.brain as unknown as { _Start_Internal(): void };
      const start = brain._Start_Internal.bind(brain);
      vi.spyOn(brain, '_Start_Internal').mockImplementation(() => {
        start();
        watch(inst.brain!.bt!.root, '1');
      });
      if (inst.brain!.bt) {
        watch(inst.brain!.bt.root, '1');
      }
    }
    const idOf = (value: object) => (value === inst ? 'inst' : [...targets].find(([, e]) => e === value)?.[0]);
    const { burnable, combat, lootdropper } = inst.components;
    // The recording only notes the hit, the fire and the loot.
    const recordedOnly: Record<string, Timed[]> = { DoAttack: [], Ignite: [], DropLoot: [] };
    for (const [host, method] of [
      [combat, 'DoAttack'],
      [burnable, 'Ignite'],
      [lootdropper, 'DropLoot'],
    ] as const) {
      vi.spyOn(host as unknown as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation(
        () => void recordedOnly[method].push([method, tick]),
      );
    }

    for (const step of input.steps) {
      if (step.advance) {
        for (let i = 0; i < step.advance; i++) {
          tick++;
          scheduler.advance((input.startTick + tick) * dt - scheduler.now);
          Update(dt);
          // The recording's Physics does not move the inst.
          inst.copyPosition(position);
        }
      } else if (step.goToState) {
        inst.sg.goToState(step.goToState as 'idle', step.data as never);
      } else if (step.event) {
        const data = step.data && { ...step.data };
        for (const key of step.dataTargets ?? []) {
          data![key] = targets.get(String(data![key]));
        }
        inst.PushEvent(step.event as never, data as never);
      } else if (step.animationDone) {
        done = true;
        inst.PushEvent(step.animationDone);
      } else {
        throw new Error(`Unknown step ${JSON.stringify(step)}`);
      }
    }

    // What falls on the last ticks may fall on either side of the replay's end.
    const last = tick - 3;
    const ticks = 2;
    const until = (entries: readonly Timed[]) => entries.filter(([, when]) => when <= last);
    const self = operations.find(o => o.kind === 'transition')!.entity;
    const own = operations.filter(o => o.entity === self);
    const calls = (...names: string[]) => own.filter(o => o.kind === 'call' && names.includes(o.name));
    const transitions = own.filter(o => o.kind === 'transition').map((o): Timed => [o.name, o.tick]);
    expectNear(until(states), until(transitions), ticks);
    const clips = calls('PlayAnimation', 'PushAnimation');
    const expectedClips = clips.filter(o => o.tick <= last).map(o => [o.name, o.args[0], o.args[1] === true]);
    // The recording starts after the constructor, whose own clip comes first.
    expect(animations.slice(1, expectedClips.length + 1)).toEqual(expectedClips);
    // The wander stops as its second stride lands (frames 18 and 19), a tick before it in Lua and after it here.
    const landing = ([, when]: Timed) => name === 'replay-wander' && when >= 182 && when <= 185;
    const heard = (entries: readonly Timed[]) => until(entries).filter(entry => !landing(entry));
    expectNear(heard(sounds), heard(calls('PlaySound').map((o): Timed => [o.args[0], o.tick])), ticks);
    for (const [method, actual] of Object.entries(recordedOnly)) {
      expectNear(until(actual), until(calls(method).map(o => [method, o.tick])), ticks);
    }
    // What each node of the tree answered; READY is a priority node visited before its period is due.
    const answered = (entries: readonly [string, string, number][]) =>
      changes(entries.filter(([, status, when]) => when <= last && status !== 'READY'));
    expect(answered(visits)).toEqual(
      answered(
        own
          .filter(o => o.kind === 'visit')
          .map(o => {
            const { path, after } = o.args[0] as { path: string; after: string };
            return [path, after, o.tick];
          }),
      ),
    );

    // The named functions of leif.lua and commonstates.lua: what each was asked and answered, in its order.
    const named = own.filter(
      o =>
        o.kind === 'functionCall' &&
        o.tick <= last &&
        o.function?.name &&
        /leif|commonstates/i.test(o.function.file) &&
        !['get_loco_anim', 'spawn_electrocute_fx'].includes(o.function.name),
    );
    const names = new Set(named.map(o => o.function!.name!));
    const asked = (args: readonly unknown[], self?: number) =>
      args.map(arg => plain(arg, idOf, self)).filter(arg => arg !== null);
    expect(
      traced
        .filter(({ call, tick: when }) => names.has(call.name) && when <= last)
        .map(({ call }) => [call.name, asked(call.args), plain(call.returns, idOf)]),
    ).toEqual(named.map(o => [o.function!.name!, asked(o.args, self), plain(o.returns?.[0], idOf, self)]));
  } finally {
    context.dispose();
  }
});
