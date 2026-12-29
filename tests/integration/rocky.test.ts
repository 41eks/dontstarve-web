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
import { Follower } from '../../packages/componets/src/follower';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health } from '../../packages/componets/src/health';
import { Leader } from '../../packages/componets/src/leader';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { Update } from '../../packages/prefab/src/update';
import { addComponent } from '../../packages/prefab/src/components';
import { ROCKY_CONFIG as CONFIG } from '../../packages/prefab/src/generated/rocky.schema';
import { HerdInstance, herdRegistration, ROCKYHERD_ID } from '../../packages/prefab/src/herds';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { ROCKY_ID, RockyInstance, rockyRegistration, type RockyWorld } from '../../packages/prefab/src/rocky';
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
import { testItem } from '../fixtures/testInventory';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const { tuning } = CONFIG;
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
  addComponent(player, 'leader', Leader);
  prefabs.track(player);
  const spawnPrefab = (prefab: string, at: Vector3) => prefabs.spawn(prefab, at);
  const world = {
    getWatchWorldContent: sources.getWatchWorldContent,
    player: playerDisplay.model,
    dropItem: vi.fn(),
    spawnItem: bag.entities.create.bind(bag.entities),
    restoreItem: bag.entities.restore.bind(bag.entities),
    isWalkable: () => true,
    spawnLoot: vi.fn(),
    spawnPrefab,
  } as unknown as RockyWorld;
  registerPrefabFamily({ prefabs, registry }, rockyRegistration, world);
  registerPrefabFamily({ prefabs, registry }, herdRegistration, world as never);
  return {
    active,
    bag,
    player,
    prefabs,
    registry,
    sources,
    world,
    rocky(id: string = ROCKY_ID): RockyInstance {
      const inst = prefabs.get(id) ?? prefabs.instances(id).next().value;
      if (!(inst instanceof RockyInstance)) {
        throw new Error(`Expected the rocky ${id}`);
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
  id: 'saved:rocky',
  transform: { position: [120, 0, -80], rotationY: 0 },
  components: { health: { health: 1500, maxhealth: 3000 }, colour: 3, scaler: { scale: 1 } },
};

it('loads a saved rocky with its size, colour and art, and is the same after its tile sleeps and wakes', async () => {
  const context = setup();
  try {
    await context.registry.restoreAll({ [ROCKY_ID]: [saved] });
    const inst = context.rocky(saved.id);
    for (const round of ['loaded', 'woken']) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
      expect(prefabDisplay(inst.transform.model)!.resolveFrame().length, round).toBeGreaterThan(0);
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: CONFIG.clips.idle_loop.name, loop: true },
        source: { bank: CONFIG.bank, buildArchive: CONFIG.buildArchive },
      });
      expect(inst.sprite.getMultColour().slice(0, 3)).toEqual(CONFIG.colours[2].slice(0, 3));
      expect(inst.GetPersistData()).toMatchObject(saved.components);
      expect(inst.scale.x).toBe(1);
      expect(inst.components.combat.defaultdamage).toBeCloseTo(tuning.ROCKY_DAMAGE);
      expect(inst.components.locomotor.walkspeed).toBeCloseTo(dstUnitsToWorld(tuning.ROCKY_WALK_SPEED));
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

it('grows by itself, shrinks in acid rain and grows from a haunt', async () => {
  const context = setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const inst = context.prefabs.spawn(ROCKY_ID, position) as RockyInstance;
    inst.StopBrain('test');
    const { scaler } = inst.components;
    expect(scaler.scale).toBe(tuning.ROCKY_MIN_SCALE);
    scheduler.advance(65.1);
    const grown = tuning.ROCKY_MIN_SCALE + tuning.ROCKY_GROW_RATE * 60;
    expect(scaler.scale).toBeCloseTo(grown);
    expect(inst.components.health.maxhealth).toBeCloseTo(tuning.ROCKY_HEALTH * grown);

    context.sources.isacidraining.set(true);
    scheduler.advance(65);
    expect(scaler.scale).toBeCloseTo(Math.max(grown - tuning.ROCKY_ACIDRAIN_SHRINK_RATE * 65, tuning.ROCKY_MIN_SCALE));
    context.sources.isacidraining.set(false);

    const before = scaler.scale;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    inst.components.hauntable.DoHaunt(context.player as never);
    expect(scaler.scale).toBeCloseTo(before + tuning.ROCKY_GROW_RATE * 60);
  } finally {
    context.dispose();
  }
});

it('follows whoever gives it a rock until its loyalty runs out, and eats the rock', async () => {
  const context = setup();
  try {
    const inst = context.prefabs.spawn(ROCKY_ID, position) as RockyInstance;
    const { follower, trader, inventory } = inst.components;
    const rock = context.bag.entities.create({ itemId: 'rocks', count: 1 });
    context.bag.configureItem(rock);
    expect(
      trader['test']!(
        inst as never,
        testItem({ itemId: 'twigs', count: 1 }) as never,
        context.player as never,
        undefined,
      ),
    ).toBe(false);
    inventory.GiveItem(rock);
    trader['onaccept']!(inst as never, context.player as never, rock as never, 1);
    expect(follower.GetLeader()).toBe(context.player);
    expect(context.player.components.leader!.IsFollower(inst)).toBe(true);
    expect(follower.GetLoyaltyPercent()).toBeCloseTo(tuning.ROCKY_LOYALTY / tuning.PIG_LOYALTY_MAXTIME);
    expect(inst.sg.stateName).toBe('rocklick');

    inst.sg.goToState('idle');
    for (let i = 0; i < 60; i++) {
      scheduler.advance(1 / 30);
      Update(1 / 30);
    }
    expect(rock.isRemoved).toBe(true);
    inst.StopBrain('test');
    scheduler.advance(tuning.ROCKY_LOYALTY);
    expect(follower.GetLeader()).toBeUndefined();
    expect(context.player.components.leader!.GetNumFollowers()).toBe(0);
  } finally {
    context.dispose();
  }
});

it('hides as a boulder that is mined with attacks, and is stunned once it is mined out', async () => {
  const context = setup();
  try {
    const inst = context.prefabs.spawn(ROCKY_ID, position) as RockyInstance;
    inst.StopBrain('test');
    const { health, timer } = inst.components;
    expect(timer.TimerExists('bouldercd')).toBe(true);
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * 30; i++) {
        scheduler.advance(1 / 30);
        Update(1 / 30);
      }
    };
    const { player } = context;
    addComponent(player, 'health', Health).SetMaxHealth(150);
    addComponent(player, 'combat', Combat).SetDefaultDamage(20);
    player.copyPosition(position);

    run(0.1);
    inst.PushEvent('entershield');
    run(1);
    expect(inst.sg.stateName).toBe('shield');
    expect(inst.isboulder).toBe(true);
    expect(health.absorb).toBe(tuning.ROCKY_ABSORB);
    expect(inst.listTags()).toEqual(expect.arrayContaining(['MINE_workable', 'nogelblob']));
    // Neither the boulder nor its work is saved, only the cooldown.
    expect(inst.GetPersistData()).toHaveProperty('timer.timers.bouldercd');
    expect(inst.GetPersistData()).not.toHaveProperty('workable.workleft');

    const before = health.currenthealth;
    const { workable } = inst.components;
    workable!.WorkedBy(player, 1);
    expect(workable!.workleft.value).toBe(3);
    // Mining hits through the shell, which is hard again afterwards.
    expect(health.currenthealth).toBeCloseTo(before - 20);
    expect(health.absorb).toBe(tuning.ROCKY_ABSORB);
    expect(inst.sg.stateName).toBe('shield');

    workable!.WorkedBy(player, 3);
    run(0.1);
    expect(inst.sg.stateName).toBe('stun_pre');
    expect(inst.isboulder).toBe(false);
    expect(inst.components.workable).toBeUndefined();
    expect(health.absorb).toBe(0);
  } finally {
    context.dispose();
  }
});

it('makes its own herd, which breeds a small rocky once its tile is asleep', async () => {
  const context = setup();
  try {
    const inst = context.prefabs.spawn(ROCKY_ID, position) as RockyInstance;
    inst.StopBrain('test');
    scheduler.advance(8.2);
    const herd = context.prefabs.instances(ROCKYHERD_ID).next().value as HerdInstance;
    expect(inst.components.herdmember.GetHerd()).toBe(herd);
    const { periodicspawner } = herd.components;
    await settle();
    expect(periodicspawner!.TrySpawn()).toEqual({ spawned: false, retrySeconds: tuning.ROCKY_SPAWN_DELAY / 4 });
    context.active.set(false);
    await settle();
    expect(periodicspawner!.TrySpawn()).toMatchObject({ spawned: true });
    const rockies = [...context.prefabs.instances(ROCKY_ID)] as RockyInstance[];
    expect(rockies).toHaveLength(2);
    expect(rockies[1].components.herdmember.GetHerd()).toBe(herd);
    expect(rockies[1].components.scaler.scale).toBe(tuning.ROCKY_MIN_SCALE);
    expect(periodicspawner!.OnSave()!.time).toBeLessThanOrEqual(tuning.ROCKY_SPAWN_DELAY);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const context = setup();
  const reload = setup();
  const inventory = createPickupInventory();
  try {
    expect((await executeDebugCommand('c_spawn("rocky")', inventory, id => context.registry.spawn(id))).ok).toBe(true);
    expect((await executeDebugCommand('c_give("rocky")', inventory)).ok).toBe(false);
    const inst = context.rocky();
    inst.components.scaler.SetScale(1);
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
    const [record] = deserializeSave(text, SAVE_CATALOG, player).world.entities[ROCKY_ID]!;
    await reload.registry.restoreAll({ [ROCKY_ID]: [record] });
    const restored = reload.rocky(record.id);
    expect(restored.position.toArray()).toEqual(inst.position.toArray());
    expect(restored.GetPersistData()).toEqual(inst.GetPersistData());
    expect(restored.colour_idx).toBe(inst.colour_idx);
    expect(restored.components.health.currenthealth).toBeCloseTo(1500);
    expect(
      restored.components.inventory.GetItems().map(item => [item.prefab, item.components.stackable.stacksize]),
    ).toEqual([['rocks', 3]]);
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: true });
  } finally {
    context.dispose();
    reload.dispose();
    inventory.dispose();
  }
}, 20_000);

interface ReplayStep {
  advance?: number;
  animationDone?: string;
  bufferedAction?: { name: string; target: string };
  data?: Record<string, unknown>;
  dataTargets?: string[];
  event?: string;
  goToState?: string;
  locomotor?: [string, ...unknown[]];
  moveTarget?: [string, number, number, number];
  removeTarget?: string;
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
    /** Whether AllPlayers holds the replay's player. */
    players?: string[];
    queries?: { follower?: { GetLoyaltyPercent?: number } };
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      leader?: string;
      locations?: { herd?: [number, number, number] };
      entities: { id: string; position: [number, number, number]; tags: string[]; health?: object }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const { recordings } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/rocky.json', import.meta.url), 'utf8'),
) as { recordings: Recording[] };

type Timed = [value: unknown, tick: number];
/** The same values in the same order, each within two ticks of Lua's, whose timeline compares float sums of dt. */
function expectNear(actual: readonly Timed[], expected: readonly Timed[]) {
  expect(actual.map(([value]) => value)).toEqual(expected.map(([value]) => value));
  actual.forEach(([value, at], i) =>
    expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(2),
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

it.each(recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays rocky %s as the Lua recording does',
  async (name, { scenario, replay }) => {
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
          const rock = context.bag.entities.create({ itemId: 'rocks', count: 1 });
          context.bag.configureItem(rock);
          vi.spyOn(rock, 'GetTimeAlive').mockReturnValue(10);
          entity = rock;
          context.prefabs.track(entity);
        }
        entity.copyPosition(at(e.position));
        e.tags.forEach(tag => entity.addTag(tag));
        if (e.health) {
          addComponent(entity, 'health', Health).SetMaxHealth(10000);
          addComponent(entity, 'combat', Combat);
        }
        targets.set(e.id, entity);
      }
      if (!scenario.players?.length) {
        // AllPlayers is empty: FindClosestPlayerToInst finds no one.
        Object.assign(context.world, { player: undefined });
      }
      vi.spyOn(RockyInstance.prototype, 'random').mockReturnValue(input.random);
      vi.spyOn(Math, 'random').mockReturnValue(input.random);
      const leader = input.leader && targets.get(input.leader);
      if (leader) {
        vi.spyOn(Follower.prototype, 'GetLeader').mockImplementation(() => leader as never);
      }
      vi.spyOn(Follower.prototype, 'GetLoyaltyPercent').mockReturnValue(
        scenario.queries?.follower?.GetLoyaltyPercent ?? 0,
      );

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
      vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(
        ((path: string) => void sounds.push([path, tick])) as never,
      );
      vi.spyOn(SoundEmitter.prototype, 'PlaySoundWithParams').mockImplementation(
        ((path: string, params: object) => void sounds.push([[path, params], tick])) as never,
      );
      const graph = StateGraphInstance.prototype as unknown as { enterState(name: string, params: unknown): void };
      const { enterState } = graph;
      vi.spyOn(graph, 'enterState').mockImplementation(function (this: object, state, params) {
        states.push([state, tick]);
        enterState.call(this, state, params);
      });
      const traced: { call: LuaCall; tick: number }[] = [];

      const inst = context.prefabs.spawn(ROCKY_ID, position) as RockyInstance;
      // The recording has no herdmember.lua, whose herd would form after 5 s and be a place to wander to.
      inst.components.herdmember.Enable(false);
      stopTrace = traceLuaCalls(call => traced.push({ call, tick }));
      // fn plays idle_loop before the graph starts, and the recording begins with the graph.
      animations.splice(0, 1);
      if (input.locations?.herd) {
        inst.components.knownlocations.RememberLocation('herd', at(input.locations.herd));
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
      let nested = false;
      const log = <T extends object>(target: T, method: keyof T & string, run: boolean) => {
        const calls: Timed[] = [];
        const original = (target[method] as (...args: unknown[]) => unknown).bind(target);
        vi.spyOn(target, method as never).mockImplementation(((...args: unknown[]) => {
          if (!run) {
            return void calls.push([method, tick]);
          }
          // StartRegen stops the running regeneration through StopRegen itself.
          if (nested) {
            return original(...args);
          }
          calls.push([args.filter(arg => arg !== undefined), tick]);
          nested = true;
          try {
            return original(...args);
          } finally {
            nested = false;
          }
        }) as never);
        return calls;
      };
      const { combat, health, follower, locomotor } = inst.components;
      // The recording's combat only notes the hit, and its follower the leader set.
      const recordedOnly = {
        DoAttack: log(combat, 'DoAttack', false),
        SetLeader: log(follower, 'SetLeader', false),
      };
      const logged = {
        ...recordedOnly,
        SetAbsorptionAmount: log(health, 'SetAbsorptionAmount', true),
        StartRegen: log(health, 'StartRegen', true),
        StopRegen: log(health, 'StopRegen', true),
      };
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
      vi.spyOn(locomotor, 'PushAction').mockImplementation(action => inst.PushBufferedAction(action as never));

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
        } else if (step.moveTarget) {
          targets.get(step.moveTarget[0])!.copyPosition(at(step.moveTarget.slice(1) as number[]));
        } else if (step.removeTarget) {
          targets.get(step.removeTarget)!.remove();
        } else if (step.bufferedAction) {
          inst.PushBufferedAction(
            CreateBufferedAction(inst, targets.get(step.bufferedAction.target)! as never, 'EAT') as never,
          );
        } else if (step.locomotor) {
          const [method, ...args] = step.locomotor;
          (locomotor as never as Record<string, (...args: unknown[]) => void>)[method](...args);
        } else {
          throw new Error(`Unknown step ${JSON.stringify(step)}`);
        }
      }

      // The recorded rock stays on the ground once picked up, so Lua's next brain tick picks it up again.
      // What falls on the last ticks may fall on either side of the replay's end.
      const last = name === 'replay-pickup' ? 58 : tick - 3;
      const until = (entries: readonly Timed[]) => entries.filter(([, when]) => when <= last);
      const self = operations.find(o => o.kind === 'transition')!.entity;
      const own = operations.filter(o => o.entity === self);
      const calls = (...names: string[]) => own.filter(o => o.kind === 'call' && names.includes(o.name));
      const transitions = own.filter(o => o.kind === 'transition').map((o): Timed => [o.name, o.tick]);
      expectNear(until(states), until(transitions));
      const clips = calls('PlayAnimation', 'PushAnimation');
      const expectedClips = clips
        .filter(o => o.tick <= last)
        .map(o => [
          o.name,
          o.args[0],
          // The loop a Lua push omits is the port's to choose: none of rocky's repeats.
          o.args[1] === true,
        ]);
      expect(animations.slice(0, expectedClips.length)).toEqual(expectedClips);
      expect(sounds.length).toBeGreaterThan(0);
      const played = calls('PlaySound', 'PlaySoundWithParams').map(
        (o): Timed => [o.name === 'PlaySound' ? o.args[0] : [o.args[0], o.args[1]], o.tick],
      );
      // A sound a tick to either side of the end is on one side only.
      const heard = Math.min(until(sounds).length, until(played).length);
      expect(
        until(played)
          .slice(heard)
          .concat(until(sounds).slice(heard))
          .every(([, when]) => when >= last - 2),
      ).toBe(true);
      expectNear(sounds.slice(0, heard), played.slice(0, heard));
      for (const [method, actual] of Object.entries(logged)) {
        expectNear(until(actual), until(calls(method).map(o => [method in recordedOnly ? method : o.args, o.tick])));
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

      // The functions of rocky.lua, SGrocky.lua and rockybrain.lua: what each was asked and answered, in its order.
      const luaCalls = own
        .filter(
          o =>
            o.kind === 'functionCall' &&
            o.tick <= last &&
            o.function?.name &&
            /rocky/.test(o.function.file) &&
            !o.function.name.includes(':'),
        )
        .map(
          o =>
            [
              o.function!.name!,
              [
                o.args.map(arg => plain(arg, idOf, self)).filter(arg => arg !== null),
                plain(o.returns?.[0], idOf, self),
              ],
            ] as const,
        );
      // A port function may take what its Lua reads from a global after the Lua's own parameters.
      const names = new Map(
        own
          .filter(o => o.kind === 'functionCall' && o.function?.name && /rocky/.test(o.function.file) && o.tick <= last)
          .map(o => [o.function!.name!, o.function!.parameters?.length ?? 0]),
      );
      expect(names.size).toBeGreaterThan(0);
      expect(
        changes(
          traced
            .filter(({ call, tick: when }) => names.has(call.name) && when <= last)
            .map(({ call }) => [
              call.name,
              [
                call.args
                  .slice(0, names.get(call.name))
                  .map(arg => plain(arg, idOf))
                  .filter(arg => arg !== null),
                plain(call.returns, idOf),
              ],
            ]),
        ),
      ).toEqual(changes(luaCalls));
      if (name === 'replay-death') {
        expect(context.world.spawnLoot).toHaveBeenCalled();
      }
    } finally {
      context.dispose();
    }
  },
);
