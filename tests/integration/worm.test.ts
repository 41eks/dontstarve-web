import { Edible } from '../../packages/componets/src/edible';
import { addPlayer } from '../fixtures/mockAllPlayers';
import type { PickActor } from '../../packages/stategraphs/src/pick';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { strFromU8, unzipSync } from 'fflate';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import type { BehaviourNode } from '../../packages/behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../packages/behaviours/src/bufferedaction';
import { AnimPlayback } from '../../packages/componets/src/animPlayback';
import { Combat } from '../../packages/componets/src/combat';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health, type HealthSaveData } from '../../packages/componets/src/health';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { PlayerProx } from '../../packages/componets/src/playerprox';
import { STRINGS } from '../../packages/componets/src/stringutil';
import { Update } from '../../packages/prefab/src/update';
import { addComponent } from '../../packages/prefab/src/components';
import { COLLISION } from '../../packages/componets/src/physicsState';
import { WORM_CONFIG as CONFIG } from '../../packages/prefab/src/generated/worm.schema';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { WORM_ID, WormInstance, wormRegistration, type WormWorld } from '../../packages/prefab/src/worm';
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
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  player.setPosition(900, 0, 900);
  prefabs.track(player);
  const world = {
    restoreItem: bag.entities.restore.bind(bag.entities),
  } as unknown as WormWorld;
  registerPrefabFamily({ prefabs, registry }, wormRegistration, world);
  return {
    active,
    bag,
    player,
    prefabs,
    registry,
    sources,
    world,
    worm(id: string): WormInstance {
      const inst = prefabs.get(id) ?? prefabs.instances(id).next().value;
      if (!(inst instanceof WormInstance)) {
        throw new Error(`Expected the worm ${id}`);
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
  id: 'saved:worm',
  transform: { position: [120, 0, -80], rotationY: 0 },
  components: {
    // A Lua save leaves out a maximum that is the default.
    health: { health: 450 } as HealthSaveData,
    knownlocations: { locations: [{ name: 'home', x: 100, y: 0, z: -90 }] },
    pickable: { picked: true, caninteractwith: true },
  },
};

it('loads a saved worm under its mound, the same after its tile sleeps and wakes', async () => {
  const context = setup();
  try {
    await context.registry.restoreAll({ [WORM_ID]: [saved] });
    const inst = context.worm(saved.id);
    for (const round of ['loaded', 'woken']) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
      expect(prefabDisplay(inst.transform.model)!.resolveFrame().length, round).toBeGreaterThan(0);
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: CONFIG.clips.mound_idle.name, loop: true },
        source: { bank: CONFIG.bank, buildArchive: CONFIG.buildArchive },
      });
      expect(inst.GetPersistData()).toMatchObject(saved.components);
      expect(inst.components.locomotor.walkspeed).toBeCloseTo(dstUnitsToWorld(CONFIG.walkspeed));
      if (round === 'loaded') {
        context.active.set(false);
        await settle();
        expect(inst.status.value).toBe('asleep');
        context.active.set(true);
        await settle();
        expect(inst.status.value).toBe('active');
      }
    }
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${CONFIG.buildArchive}`));
  } finally {
    context.dispose();
  }
});

/** A worm at `position` with its brain stopped, and someone alive next to it. */
function encounter(context: ReturnType<typeof setup>) {
  const inst = context.prefabs.spawn(WORM_ID, position) as WormInstance;
  inst.StopBrain('test');
  const { player } = context;
  player.addTag('character');
  addComponent(player, 'health', Health).SetMaxHealth(1000);
  addComponent(player, 'combat', Combat);
  player.setPosition(position.x + dstUnitsToWorld(1), 0, position.z);
  return { inst, player };
}

it('lures as a glowing plant that can be picked, and bites whoever picks it', () => {
  const context = setup();
  try {
    const { inst, player } = encounter(context);
    scheduler.advance(CONFIG.combat.attackPeriod);
    const { pickable, sanityaura, combat } = inst.components;
    const name = () => [inst.displaynamefn(inst), inst.components.inspectable.getstatus!()];
    expect(name()).toEqual([STRINGS.NAMES.WORM_DIRT, 'DIRT']);
    expect(combat.CanBeAttacked()).toBe(false);
    expect([pickable.canbepicked, sanityaura.aura]).toEqual([false, -CONFIG.tuning.SANITYAURA_SMALL]);
    inst.PushEvent('dolure');
    scheduler.advance(1 / 30);
    expect(name()).toEqual([STRINGS.NAMES.WORM_PLANT, 'PLANT']);
    expect([pickable.canbepicked, sanityaura.aura]).toEqual([true, 0]);
    expect(inst.light.json.value?.radius ?? 0).toBeLessThan(dstUnitsToWorld(0.2));
    scheduler.advance(1);
    expect(inst.light.json.value!.radius).toBeCloseTo(dstUnitsToWorld(1.5));
    expect(inst.physics.json.value!.mask & COLLISION.CHARACTERS).toBe(0);

    pickable.Pick(player);
    expect(combat.target).toBe(player);
    scheduler.advance(1 / 30);
    expect(inst.sg.stateName).toBe('attack_pre');
    expect([pickable.canbepicked, sanityaura.aura]).toEqual([false, -CONFIG.tuning.SANITYAURA_SMALL]);
    expect(inst.physics.json.value!.mask & COLLISION.CHARACTERS).not.toBe(0);
    scheduler.advance(1);
    expect(inst.light.json.value).toBeUndefined();
    scheduler.advance(1);
    expect(player.components.health!.currenthealth).toBe(1000 - CONFIG.combat.damage);
  } finally {
    context.dispose();
  }
});

it('walks to the home it knows and lies there as a lure', () => {
  const context = setup();
  try {
    const inst = context.prefabs.spawn(WORM_ID, position) as WormInstance;
    inst.components.knownlocations.RememberLocation('home', position);
    scheduler.advance(CONFIG.tuning.WORM_LURE_COOLDOWN);
    for (let i = 0; i < 60 && !inst.hasTag('lure'); i++) {
      scheduler.advance(1 / 30);
      Update(1 / 30);
    }
    expect(inst.sg.stateName).toBe('lure_enter');
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const context = setup();
  const reload = setup();
  const inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand(`c_spawn("${WORM_ID}")`, inventory, prefab => context.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand(`c_give("${WORM_ID}")`, inventory)).ok).toBe(false);
    const inst = context.worm(WORM_ID);
    inst.components.health.SetPercent(0.5);
    const rock = context.bag.entities.create({ itemId: 'rocks', count: 3 });
    context.bag.configureItem(rock);
    inst.components.inventory.GiveItem(rock);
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
    const [record] = deserializeSave(text, SAVE_CATALOG, player).world.entities[WORM_ID]!;
    await reload.registry.restoreAll({ [WORM_ID]: [record] });
    const restored = reload.worm(record.id);
    expect(restored.position.toArray()).toEqual(inst.position.toArray());
    expect(restored.GetPersistData()).toEqual(inst.GetPersistData());
    expect(restored.components.health.currenthealth).toBeCloseTo(CONFIG.health / 2);
    expect(
      restored.components.inventory.GetItems().map(item => [item.prefab, item.components.stackable.stacksize]),
    ).toEqual([['rocks', 3]]);
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.mound_idle.name, loop: true });
  } finally {
    context.dispose();
    reload.dispose();
    inventory.dispose();
  }
}, 20_000);

interface ReplayStep {
  advance?: number;
  arrive?: true;
  componentField?: [string, string, 'now'];
  periodic?: true;
  run?: ['playerprox' | 'hauntable', string, ...string[]];
  animationDone?: string;
  bufferedAction?: { name: 'EAT'; target: string };
  data?: Record<string, unknown>;
  dataTargets?: string[];
  event?: string;
  goToState?: string;
  locomotor?: [string, ...unknown[]];
  target?: string;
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
      locations: 'source' | { home?: [number, number, number] };
      walkTo?: boolean;
      entities: {
        id: string;
        prefab?: string;
        position: [number, number, number];
        tags?: string[];
        health?: object;
        timeAlive: number;
        pickable?: boolean;
      }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const { recordings } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/worm.json', import.meta.url), 'utf8'),
) as { recordings: Recording[] };
const replays = recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const);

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

it.each(replays)('replays %s as the Lua recording does', async (name, { scenario, replay }) => {
  const context = setup();
  try {
    const input = scenario.replay!;
    const { operations, secondsPerTick: dt } = replay!;
    const at = (p: readonly number[]) => new Vector3(p[0], p[1], p[2]).multiplyScalar(WORLD_SCALE).add(position);
    scheduler.advance(input.startTick * dt);
    const targets = new Map<string, PrefabInstance>();
    for (const e of input.entities) {
      let entity: PrefabInstance;
      if (e.id === 'player') {
        entity = context.player;
      } else if (e.prefab === 'meat') {
        const item = context.bag.entities.create({ itemId: 'meat', count: 1 });
        context.bag.configureItem(item);
        // The scene has no item prefabs, whose fn makes the meat edible.
        addComponent(item, 'edible', Edible).foodtype = 'MEAT';
        entity = item;
        context.prefabs.track(entity);
      } else {
        entity = createEmptyEntity(e.prefab!).instance;
        context.prefabs.track(entity);
      }
      vi.spyOn(entity, 'GetTimeAlive').mockReturnValue(e.timeAlive);
      entity.copyPosition(at(e.position));
      e.tags?.forEach(tag => entity.addTag(tag));
      if (e.health) {
        addComponent(entity, 'health', Health).SetMaxHealth(10000);
        addComponent(entity, 'combat', Combat);
      }
      targets.set(e.id, entity);
      if (e.pickable) {
        const pickable = {
          caninteractwith: true,
          canbepicked: true,
          Pick(picker: PickActor) {
            pickable.canbepicked = false;
            picker.components.inventory!.GiveItem(context.bag.entities.create({ itemId: 'cave_banana', count: 1 }));
            return true;
          },
        };
        Object.assign(entity.components, { pickable });
      }
    }
    vi.spyOn(WormInstance.prototype, 'random').mockReturnValue(input.random);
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

    // The steps run HomeTask, and call what the worm gave playerprox and hauntable.
    let lookforhome: ((inst: WormInstance) => void) | undefined;
    const periodic = WormInstance.prototype.DoPeriodicTask;
    vi.spyOn(WormInstance.prototype, 'DoPeriodicTask').mockImplementation(function (
      this: WormInstance,
      time,
      fn,
      ...rest
    ) {
      const task = periodic.call(this, time, time === 3 ? () => {} : (fn as never), ...rest);
      if (time === 3) {
        lookforhome = fn as never;
      }
      return task;
    });
    vi.spyOn(PlayerProx.prototype, 'ForceUpdate').mockImplementation(() => {});
    const SetOnPlayerNear = vi.spyOn(PlayerProx.prototype, 'SetOnPlayerNear');
    const SetOnPlayerFar = vi.spyOn(PlayerProx.prototype, 'SetOnPlayerFar');

    const inst = context.prefabs.spawn(WORM_ID, position) as WormInstance;
    const loot = vi.spyOn(inst.components.lootdropper, 'SpawnLootPrefab');
    stopTrace = traceLuaCalls(call => traced.push({ call, tick }));
    if (input.locations !== 'source' && input.locations?.home) {
      inst.components.knownlocations.RememberLocation('home', at(input.locations.home));
    }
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
    const { combat, locomotor } = inst.components;
    // The recording's combat only notes the hit and the call for help.
    const recordedOnly: Record<string, Timed[]> = { DoAttack: [], ShareTarget: [] };
    for (const method of ['DoAttack', 'ShareTarget'] as const) {
      vi.spyOn(combat, method).mockImplementation((() => void recordedOnly[method].push([method, tick])) as never);
    }
    const performed: Timed[] = [];
    const PerformBufferedAction = inst.PerformBufferedAction.bind(inst);
    vi.spyOn(inst, 'PerformBufferedAction').mockImplementation(() => {
      const buffered = inst.bufferedaction !== undefined;
      const result = PerformBufferedAction();
      if (buffered) {
        performed.push([Boolean(result), tick]);
      }
      return result;
    });
    // replay.lua: a replay action is already within reach, so the locomotor hands it to the entity at once.
    // With `walkTo` it walks until the replay has it arrive.
    let walking: unknown;
    vi.spyOn(locomotor, 'PushAction').mockImplementation(action => {
      if (input.walkTo) {
        walking = action;
        locomotor.WalkInDirection(0);
      } else {
        inst.PushBufferedAction(action as never);
      }
    });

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
      } else if (step.target) {
        combat.SetTarget(targets.get(step.target) as never);
      } else if (step.periodic) {
        lookforhome!(inst);
      } else if (step.arrive) {
        inst.PushBufferedAction(walking as never);
        locomotor.Stop();
      } else if (step.componentField) {
        const [component, field] = step.componentField;
        Object.assign(inst.components[component as 'eater'], { [field]: scheduler.now });
      } else if (step.run) {
        const [, method] = step.run;
        if (method === 'SetOnPlayerNear') {
          SetOnPlayerNear.mock.lastCall![0]!(inst, context.player as never);
        } else if (method === 'SetOnPlayerFar') {
          SetOnPlayerFar.mock.lastCall![0]!(inst);
        } else {
          inst.components.hauntable.DoHaunt(context.player as never);
        }
      } else if (step.bufferedAction) {
        inst.PushBufferedAction(
          CreateBufferedAction(
            inst,
            targets.get(step.bufferedAction.target)! as never,
            step.bufferedAction.name,
          ) as never,
        );
      } else if (step.locomotor) {
        const [method, ...args] = step.locomotor;
        (locomotor as never as Record<string, (...args: unknown[]) => void>)[method](...args);
      } else {
        throw new Error(`Unknown step ${JSON.stringify(step)}`);
      }
    }

    // What falls on the last ticks may fall on either side of the replay's end.
    // The recorded inventory does not keep the meat it is given; here the worm goes on to eat it.
    const last = name === 'replay-pickup' ? 46 : tick - 3;
    // Ready a tick sooner or later, the second bite waits for the brain's next visit, eight ticks apart.
    const ticks = name === 'replay-fight' ? 5 : 2;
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
    const played = calls('PlaySound').map((o): Timed => [o.args[0], o.tick]);
    // A sound a tick to either side of the end is on one side only.
    const heard = Math.min(until(sounds).length, until(played).length);
    expect(
      until(played)
        .slice(heard)
        .concat(until(sounds).slice(heard))
        .every(([, when]) => when >= last - 2),
    ).toBe(true);
    expectNear(sounds.slice(0, heard), played.slice(0, heard), ticks);
    for (const [method, actual] of Object.entries(recordedOnly)) {
      expectNear(until(actual), until(calls(method).map(o => [method, o.tick])), ticks);
    }
    expectNear(
      until(performed),
      until(own.filter(o => o.kind === 'actionResult').map(o => [o.args[0] === true, o.tick])),
    );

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

    // The functions of worm.lua, SGworm.lua and wormbrain.lua: what each was asked and answered, in its order.
    const luaCalls = own
      .filter(
        o =>
          o.kind === 'functionCall' &&
          o.tick <= last &&
          o.function?.name &&
          /worm/i.test(o.function.file) &&
          !o.function.name.includes(':'),
      )
      .map(
        o =>
          [
            o.function!.name!,
            [o.args.map(arg => plain(arg, idOf, self)).filter(arg => arg !== null), plain(o.returns?.[0], idOf, self)],
          ] as const,
      );
    // A port function may take what its Lua reads from a global after the Lua's own parameters.
    const names = new Map(
      own
        .filter(o => o.kind === 'functionCall' && o.function?.name && /worm/i.test(o.function.file) && o.tick <= last)
        .map(o => [o.function!.name!, o.function!.parameters?.length ?? 0]),
    );
    expect(
      changes(
        traced
          .filter(({ call, tick: when }) => names.has(call.name) && when <= last)
          .map(({ call }) => [
            call.name,
            [
              (call.name === 'areaislush' || call.name === 'notclaimed'
                ? // Lengths are the world's here.
                  new Vector3(...(call.args as [number, number, number]))
                    .sub(position)
                    .divideScalar(WORLD_SCALE)
                    .toArray()
                : call.args
              )
                .slice(0, names.get(call.name))
                .map(arg => plain(arg, idOf))
                .filter(arg => arg !== null),
              plain(call.returns, idOf),
            ],
          ]),
      ),
    ).toEqual(changes(luaCalls));
    if (name === 'replay-death') {
      expect(loot).toHaveBeenCalled();
    }
    if (name === 'replay-pick') {
      const [fruit] = inst.components.inventory.GetItems();
      expect([fruit.prefab, fruit.components.stackable.stacksize]).toEqual(['cave_banana', 1]);
    }
  } finally {
    context.dispose();
  }
});
