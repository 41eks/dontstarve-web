import { addPlayer, setAllPlayers } from '../fixtures/mockAllPlayers';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { strFromU8, unzipSync } from 'fflate';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import type { BehaviourNode } from '../../packages/behaviours/src/behaviourtree';
import { CreateBufferedAction, CreateWorkAction } from '../../packages/behaviours/src/bufferedaction';
import { AnimPlayback } from '../../packages/componets/src/animPlayback';
import { Combat } from '../../packages/componets/src/combat';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health } from '../../packages/componets/src/health';
import { HomeSeeker } from '../../packages/componets/src/homeseeker';
import { Leader } from '../../packages/componets/src/leader';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { Workable } from '../../packages/componets/src/workable';
import { addComponent } from '../../packages/prefab/src/components';
import { MERM_CONFIG as CONFIG } from '../../packages/prefab/src/generated/merm.schema';
import { MERM_ID, MermInstance, mermRegistration, type MermWorld } from '../../packages/prefab/src/merm';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { SoundEmitter } from '../../packages/prefab/src/soundEmitter';
import { TheWorld } from '../../packages/prefab/src/TheWorld';
import { Update } from '../../packages/prefab/src/update';
import type { MermKingManager } from '../../packages/prefab/src/worldContext';
import { BufferedAction } from '../../packages/stategraphs/src/bufferedaction';
import { performPickupAction } from '../../packages/stategraphs/src/pickup';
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
  const { instance: player } = createEmptyEntity('wurt');
  for (const tag of ['player', 'character', 'merm', 'playermerm']) {
    player.addTag(tag);
  }
  addPlayer(player);
  player.setPosition(900, 0, 900);
  addComponent(player, 'leader', Leader);
  prefabs.track(player);
  const world = {} as unknown as MermWorld;
  registerPrefabFamily({ prefabs, registry }, mermRegistration, world);
  return {
    active,
    bag,
    player,
    prefabs,
    registry,
    sources,
    item(itemId: string) {
      const item = bag.entities.create({ itemId, count: 1 });
      bag.configureItem(item);
      return item;
    },
    spawn: (at: Vector3 = position) => prefabs.spawn(MERM_ID, at) as MermInstance,
    merm(id: string = MERM_ID): MermInstance {
      const inst = prefabs.get(id) ?? prefabs.instances(id).next().value;
      if (!(inst instanceof MermInstance)) {
        throw new Error(`Expected the merm ${id}`);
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
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 30; i++) {
    scheduler.advance(1 / 30);
    Update(1 / 30);
  }
};
/** components/mermkingmanager.lua's answers, which no world has yet. */
const bindKing = (answers: Partial<MermKingManager> = {}) => {
  const manager: MermKingManager = {
    HasKingAnywhere: () => false,
    IsCandidate: () => false,
    GetThrone: () => undefined,
    ShouldGoToThrone: () => false,
    ShouldTransform: () => false,
    ...answers,
  };
  TheWorld.AddComponent('mermkingmanager', manager);
  return manager;
};

const saved: EntitySaveRecord = {
  id: 'saved:merm',
  transform: { position: [120, 0, -80], rotationY: 0 },
  components: {
    health: { health: 300, maxhealth: 500 },
    named: { name: 'Gurgle' },
    mermcandidate: { calories: 12, transformation_calories: 50 },
    wantstoteleport: true,
    mummy: true,
  },
};

it('loads a saved merm with its fields and art, and is the same after its tile sleeps and wakes', async () => {
  const context = setup();
  try {
    await context.registry.restoreAll({ [MERM_ID]: [saved] });
    const inst = context.merm(saved.id);
    inst.StopBrain('test');
    for (const round of ['loaded', 'woken']) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
      expect(prefabDisplay(inst.transform.model)!.resolveFrame().length, round).toBeGreaterThan(0);
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: CONFIG.clips.idle_loop.name, loop: true },
        source: { bank: CONFIG.bank, buildArchive: CONFIG.buildArchives[0] },
      });
      // Without Hallowed Nights a saved mummy is a merm again, and is saved as one that was.
      expect(inst.mummy).toBeUndefined();
      expect(inst.GetPersistData()).toMatchObject(saved.components);
      expect(inst.components.locomotor.walkspeed).toBeCloseTo(dstUnitsToWorld(tuning.MERM_WALK_SPEED));
      if (round === 'loaded') {
        context.active.set(false);
        await settle();
        expect(inst.status.value).toBe('asleep');
        context.active.set(true);
        await settle();
        expect(inst.status.value).toBe('active');
      }
    }
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${CONFIG.buildArchives[0]}`));
  } finally {
    context.dispose();
  }
});

it('is hired with food, with the merms around it, and wears the hat it is given', async () => {
  const context = setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { player } = context;
    const inst = context.spawn();
    const near = [1, 2, 3].map(x => context.spawn(position.clone().add(new Vector3(dstUnitsToWorld(x), 0, 0))));
    const merms = [inst, ...near];
    merms.forEach(merm => merm.StopBrain('test'));
    const { trader, follower, inventory } = inst.components;
    const kelp = context.item('kelp');
    const accepts = (giver: PrefabInstance) => trader['test']!(inst as never, kelp as never, giver as never, undefined);
    expect(accepts(player)).toBe(true);
    player.removeTag('merm');
    expect(accepts(player)).toBe(false);
    player.addTag('merm');
    inst.sg.goToState('eat');
    expect(trader['abletoaccepttest']!(inst as never, kelp as never, player as never, undefined)).toEqual({
      ok: false,
      reason: 'BUSY',
    });
    inst.sg.goToState('idle');

    inventory.GiveItem(kelp);
    trader['onaccept']!(inst as never, player as never, kelp as never, 1);
    expect(follower.GetLeader()).toBe(player);
    const hired = kelp.components.edible!.GetHunger() * tuning.MERM_LOYALTY_PER_HUNGER;
    expect(follower.GetLoyaltyPercent()).toBeCloseTo(hired / tuning.MERM_LOYALTY_MAXTIME);
    // MERM_FOLLOWER_COUNT more, the nearest of those without a leader.
    expect(near.map(merm => merm.components.follower.GetLeader() === player)).toEqual([true, true, false]);
    run(0.6);
    expect(near.map(merm => merm.sg.stateName)).toEqual(['cheer', 'cheer', 'idle']);

    const hat = context.item('strawhat');
    trader['onaccept']!(inst as never, player as never, hat as never, 1);
    expect(inventory.GetEquippedItem('head')).toBe(hat);
    scheduler.advance(hired);
    expect(follower.GetLeader()).toBeUndefined();
    expect(inst.wantstoteleport).toBe(true);
  } finally {
    context.dispose();
  }
});

it('goes home off-screen once its loyalty is lost, and is raised by a king', async () => {
  const context = setup();
  try {
    const inst = context.spawn();
    inst.StopBrain('test');
    const { instance: house } = createEmptyEntity('mermhouse');
    house.setPosition(position.x + dstUnitsToWorld(12), 0, position.z);
    context.prefabs.track(house);
    const GoHome = vi.fn(() => true);
    addComponent(
      house,
      'childspawner',
      class {
        GoHome = GoHome;
      } as never,
    );
    addComponent(inst, 'homeseeker', HomeSeeker).SetHome(house as never);
    inst.PushEvent('loseloyalty', { leader: context.player });
    context.active.set(false);
    await settle();
    // homeseeker.lua: at a player's walking speed of 4 or the merm's own, the faster.
    scheduler.advance(12 / 4 - 0.1);
    expect(GoHome).not.toHaveBeenCalled();
    scheduler.advance(0.2);
    expect(GoHome).toHaveBeenCalledWith(inst);
    expect(inst.wantstoteleport).toBeUndefined();
    context.active.set(true);
    await settle();

    const manager = bindKing({ HasKingAnywhere: () => true });
    TheWorld.PushEvent('onmermkingcreated_anywhere', undefined);
    scheduler.advance(1.1);
    expect(inst.scale.x).toBeCloseTo(CONFIG.royalScale);
    expect(inst.components.health.maxhealth).toBe(tuning.MERM_HEALTH_KINGBONUS);
    expect(inst.components.combat.defaultdamage).toBe(tuning.MERM_DAMAGE_KINGBONUS);
    manager.HasKingAnywhere = () => false;
    TheWorld.PushEvent('onmermkingdestroyed_anywhere', undefined);
    scheduler.advance(1.1);
    expect(inst.scale.x).toBe(1);
    expect(inst.components.health.maxhealth).toBe(tuning.MERM_HEALTH);
  } finally {
    context.dispose();
  }
});

it('becomes a mummy that no longer trades, follows or sleeps, and is saved as one', () => {
  const context = setup();
  try {
    const inst = context.spawn();
    const { follower, trader, health, combat } = inst.components;
    context.player.components.leader!.AddFollower(inst);
    inst.MakeMummyMerm(inst);
    expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.mummy.tags]));
    expect(inst.AnimState.IsCurrentAnimation(CONFIG.clips.halloween_idle_loop.name)).toBe(true);
    expect(inst.sprite.sprite.value.source).toMatchObject({ buildArchive: CONFIG.buildArchives[1] });
    expect([follower.GetLeader(), trader.isEnabled, inst.components.sleeper]).toEqual([undefined, false, undefined]);
    expect([health.maxhealth, combat.defaultdamage]).toEqual([CONFIG.mummy.health, CONFIG.mummy.damage]);
    // Its follower and equipment listeners are gone.
    inst.PushEvent('loseloyalty', { leader: context.player });
    expect(inst.wantstoteleport).toBeUndefined();
    expect(inst.GetPersistData().mummy).toBe(true);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const context = setup();
  const reload = setup();
  const inventory = createPickupInventory();
  try {
    expect((await executeDebugCommand('c_spawn("merm")', inventory, id => context.registry.spawn(id))).ok).toBe(true);
    expect((await executeDebugCommand('c_give("merm")', inventory)).ok).toBe(false);
    const inst = context.merm();
    inst.components.health.SetPercent(0.5);
    inst.components.mermcandidate.AddCalories(context.item('kelp') as never);
    inst.components.timer.StartTimer('dontfacetime', 10);
    inst.components.knownlocations.RememberLocation('home', new Vector3(100, 0, -60));
    inst.wantstoteleport = true;
    const kelp = context.item('kelp');
    inst.components.inventory.GiveItem(kelp);
    inst.components.inventory.Equip(context.item('strawhat'));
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
    const [record] = deserializeSave(text, SAVE_CATALOG, player).world.entities[MERM_ID]!;
    await reload.registry.restoreAll({ [MERM_ID]: [record] });
    const restored = reload.merm(record.id);
    expect(restored.position.toArray()).toEqual(inst.position.toArray());
    expect(restored.GetPersistData()).toEqual(inst.GetPersistData());
    expect(restored.components.named.name).toBe(inst.components.named.name);
    expect(restored.components.inventory.GetItems().map(item => item.prefab)).toEqual(['kelp']);
    expect(restored.components.inventory.GetEquippedItem('head')?.prefab).toBe('strawhat');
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
  callback?: string;
  args?: string[];
  componentField?: [string, string, unknown];
  data?: Record<string, unknown>;
  dataTargets?: string[];
  event?: string;
  fixture?: string;
  goToState?: string;
  instanceCall?: 'DoCheer' | 'DoDisapproval';
  locomotor?: [string, ...unknown[]];
  moveTarget?: [string, number, number, number];
  target?: string;
  removeTarget?: string;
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
interface ReplayEntity {
  id: string;
  prefab?: string;
  position: [number, number, number];
  tags: string[];
  health?: object;
  food?: boolean;
  pickableItem?: boolean;
  workable?: string;
  childspawner?: { inside: number };
  burning?: boolean;
}
interface Recording {
  scenario: {
    name: string;
    state: { isday: boolean };
    queries: Record<string, Record<string, unknown>>;
    worldReturns: Record<string, boolean>;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      leader?: string;
      home?: string;
      nearestPlayer?: string;
      entities: ReplayEntity[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const { recordings } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/merm.json', import.meta.url), 'utf8'),
) as { recordings: Recording[] };

interface Fixture {
  inst: MermInstance;
  targets: Map<string, PrefabInstance>;
  king: MermKingManager;
}
const setTags = (tag: string) => ({
  hasStateTag: (asked: string) => asked === tag,
  hasAnyStateTag: (...asked: string[]) => asked.includes(tag),
});
const everyoneIsAPlayer = ({ targets }: Fixture) => setAllPlayers(...targets.values());
const throne = ({ king, targets }: Fixture) => {
  king.GetThrone = () => targets.get('throne');
};
const watchLeader = (tag: string) => (fixture: Fixture) => {
  Reflect.set(fixture.targets.get('wurt')!, 'sg', setTags(tag));
};
const outside = (count: number) => (fixture: Fixture) => {
  Reflect.set(fixture.targets.get('house')!.components.childspawner!, 'CountChildrenOutside', () => count);
};
/** merm-config.mjs onReplay's Lua chunks, in the order of the scenario's fixture steps. */
const fixtures: Record<string, ((fixture: Fixture) => void)[]> = {
  'replay-attacked': [
    ({ inst, targets }) => {
      const { combat } = inst.components;
      vi.spyOn(combat, 'ShareTarget').mockImplementation((_target, _range, fn) => {
        fn!(targets.get('friend') as never, undefined as never);
        fn!(targets.get('enemy') as never, undefined as never);
      });
    },
  ],
  'replay-eat-held': [
    ({ inst, targets }) => {
      const kelp = targets.get('kelp')!;
      vi.spyOn(inst.components.inventory, 'FindItem').mockImplementation(fn =>
        fn(kelp as never) ? (kelp as never) : undefined,
      );
    },
  ],
  'replay-hammer': [() => {}],
  'replay-gohome': [outside(2)],
  'replay-gohome-last': [outside(1)],
  'replay-gohome-night': [outside(2)],
  'replay-home-fire': [outside(1)],
  'replay-throne': [
    throne,
    ({ king }) => {
      king.ShouldTransform = () => true;
    },
  ],
  'replay-throne-player': [everyoneIsAPlayer],
  'replay-to-throne': [throne],
  'replay-knockback': [() => {}],
  'replay-face-leader': [everyoneIsAPlayer],
  'replay-face-player': [everyoneIsAPlayer],
  'replay-trader': [everyoneIsAPlayer],
  'replay-healer': [
    everyoneIsAPlayer,
    ({ inst, targets }) => {
      Reflect.set(targets.get('wurt')!, 'getBufferedAction', () => ({ target: inst, action: 'HEAL' }));
    },
    ({ targets }) => {
      Reflect.set(targets.get('wurt')!, 'getBufferedAction', () => undefined);
    },
  ],
  'replay-chop': [watchLeader('chopping')],
  'replay-mine': [watchLeader('mining')],
  'replay-contest': [
    ({ inst, targets }) => {
      inst.addTag('NPC_contestant');
      inst.npc_stage = targets.get('stage');
      Reflect.set(targets.get('post')!.components, 'markable', { Mark: () => [true] });
    },
    ({ inst, targets }) => {
      inst.yotb_prize_to_collect = targets.get('prize') as never;
    },
    ({ inst, targets }) => {
      inst.yotb_prize_to_collect = undefined;
      inst.yotb_post_to_mark = targets.get('post');
    },
    ({ inst }) => {
      inst.yotb_post_to_mark = undefined;
      inst.components.timer.StartTimer('contest_panic', 5);
    },
  ],
  'replay-mummy': [() => {}],
  'replay-mummy-attack': [() => {}],
  'replay-mummy-lunge': [() => {}],
};

type Timed = [value: unknown, tick: number];
/** The same values in the same order, each within a tick of the recording's: its tick is exactly 1 / 30, where the
 * engine's float wakes a graph on the tick itself (SGManager.Sleep). */
function expectNear(actual: readonly Timed[], expected: readonly Timed[]) {
  expect(actual.map(([value]) => value)).toEqual(expected.map(([value]) => value));
  actual.forEach(([value, at], i) =>
    expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(1),
  );
}
/** The same, or as far from the one before it, `apart` ticks aside: a loop of timeouts adds up the ticks they are
 * apart. */
function expectPaced(actual: readonly Timed[], expected: readonly Timed[], apart = 1) {
  const since = (entries: readonly Timed[], i: number) => entries[i][1] - (entries[i - 1]?.[1] ?? 0);
  expectNear(
    actual.map(
      ([value, at], i): Timed => [
        value,
        expected[i] && Math.abs(since(actual, i) - since(expected, i)) <= apart ? expected[i][1] : at,
      ],
    ),
    expected,
  );
}
/** What a value is in both: inst, an entity's id, a primitive; nil and false alike; other objects only by being there. */
function plain(value: unknown, idOf: (value: object) => string | undefined, self?: number): unknown {
  if (typeof value === 'number') {
    return Number(value.toFixed(4));
  }
  if (typeof value !== 'object' || value === null) {
    return typeof value === 'function' ? 'object' : value || null;
  }
  const { kind, id, entity } = value as { kind?: string; id?: string; entity?: number };
  return kind === 'nil'
    ? null
    : kind === 'reference'
      ? entity === self
        ? 'inst'
        : 'entity'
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
/** The skill tree's functions, which merm.ts, SGmerm.ts and mermbrain.ts leave out where the Lua calls them. */
const NOT_PORTED = ['OnAttackOther', 'TestForLunarMutation', 'TestForShadowDeath', 'shouldanswercall'];
/** The recording's RemoveEventCallback only notes the call: MakeMummyMerm's living merm keeps this listener there. */
const NOT_REMOVED = 'newcombattarget';
/** The children of mermbrain.lua's NODES that mermbrain.ts leaves out: tilling, and the offering pot's call. */
const NOT_PORTED_NODES = [13, 17];
const NODES = '1.1.2.';
/** The path of a port node in the Lua's tree. */
const luaPath = (path: string) => {
  if (!path.startsWith(NODES)) {
    return path;
  }
  const [child, ...rest] = path.slice(NODES.length).split('.');
  let index = Number(child);
  for (const missing of NOT_PORTED_NODES) {
    if (index >= missing) {
      index++;
    }
  }
  return NODES + [index, ...rest].join('.');
};

it.each(recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays merm %s as the Lua recording does',
  async (name, { scenario, replay }) => {
    const context = setup();
    try {
      const input = scenario.replay!;
      const mummy = name.startsWith('replay-mummy');
      const { operations, secondsPerTick: dt } = replay!;
      const at = (p: readonly number[]) => new Vector3(p[0], p[1], p[2]).multiplyScalar(WORLD_SCALE).add(position);
      scheduler.advance(input.startTick * dt);
      context.sources.cycle.set(scenario.state.isday ? 'day' : 'night');
      const { HasKingAnywhere, IsCandidate, ShouldGoToThrone, ShouldTransform } = scenario.worldReturns;
      const king = bindKing({
        HasKingAnywhere: () => HasKingAnywhere,
        IsCandidate: () => IsCandidate,
        ShouldGoToThrone: () => ShouldGoToThrone,
        ShouldTransform: () => ShouldTransform,
      });
      const targets = new Map<string, PrefabInstance>();
      for (const e of input.entities) {
        let entity: PrefabInstance;
        if (e.food || e.pickableItem) {
          const item = context.item(e.food ? 'kelp' : 'rocks');
          vi.spyOn(item, 'GetTimeAlive').mockReturnValue(10);
          entity = item;
        } else {
          entity = createEmptyEntity(e.prefab ?? 'wilson').instance;
        }
        context.prefabs.track(entity);
        entity.copyPosition(at(e.position));
        e.tags.forEach(tag => entity.addTag(tag));
        if (e.health) {
          addComponent(entity, 'health', Health).SetMaxHealth(10000);
          addComponent(entity, 'combat', Combat);
        }
        if (e.workable) {
          const workable = addComponent(entity, 'workable', Workable);
          workable.SetWorkAction(e.workable as never);
          workable.SetWorkLeft(100);
        }
        if (e.childspawner) {
          Reflect.set(entity.components, 'childspawner', {
            childreninside: e.childspawner.inside,
            GoHome: () => true,
          });
          Reflect.set(entity.components, 'burnable', { IsBurning: () => e.burning === true });
        }
        targets.set(e.id, entity);
      }
      // AllPlayers is empty until a fixture fills it.
      setAllPlayers(...(input.nearestPlayer ? [targets.get(input.nearestPlayer)!] : []));
      vi.spyOn(MermInstance.prototype, 'random').mockReturnValue(input.random);
      // hn_run_start picks how many runs pass before the next sound: two in the recording.
      vi.spyOn(Math, 'random').mockReturnValue(name === 'replay-mummy-attack' ? 0.4 : input.random);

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
      vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string) => {
        // The recording leaves out PlayMiningFX.
        if (path !== 'dontstarve/wilson/use_pick_rock') {
          sounds.push([path, tick]);
        }
      }) as never);
      const graph = StateGraphInstance.prototype as unknown as { enterState(name: string, params: unknown): void };
      const { enterState } = graph;
      vi.spyOn(graph, 'enterState').mockImplementation(function (this: object, state, params) {
        states.push([state, tick]);
        enterState.call(this, state, params);
      });
      const traced: { call: LuaCall; tick: number }[] = [];

      stopTrace = traceLuaCalls(call => traced.push({ call, tick }));
      const inst = context.spawn();
      if (mummy) {
        // The recording's merm is a mummy before its graph starts.
        inst.MakeMummyMerm(inst);
        animations.pop();
      }
      const loot = vi.spyOn(inst.components.lootdropper, 'SpawnLootPrefab');
      const leader = input.leader && targets.get(input.leader);
      if (leader) {
        vi.spyOn(inst.components.follower, 'GetLeader').mockReturnValue(leader);
      }
      for (const [component, answers] of Object.entries(scenario.queries)) {
        const queried = inst.components[component as 'follower'];
        for (const [method, answer] of Object.entries(answers)) {
          if (component !== 'inventory' && queried && method in queried) {
            vi.spyOn(queried, method as 'GetLeader').mockReturnValue((answer === 'nil' ? undefined : answer) as never);
          }
        }
      }
      if (input.home) {
        addComponent(inst, 'homeseeker', HomeSeeker).SetHome(targets.get(input.home) as never);
      }
      const visits: [string, string, number][] = [];
      if (input.stategraphOnly) {
        inst.StopBrain('replay');
      } else {
        const watch = (node: BehaviourNode, path: string) => {
          const visit = node.Visit.bind(node);
          node.Visit = () => {
            visit();
            visits.push([mummy ? path : luaPath(path), String(node.status), tick]);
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
      const { combat, locomotor, talker } = inst.components;
      const chatter: Timed[] = [];
      vi.spyOn(talker, 'Chatter').mockImplementation(strtbl => void chatter.push([strtbl, tick]) as never);
      const attacks: Timed[] = [];
      vi.spyOn(combat, 'DoAttack').mockImplementation(() => void attacks.push(['DoAttack', tick]) as never);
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

      const pending = [...(fixtures[name] ?? [])];
      for (const step of input.steps) {
        if (step.advance) {
          for (let i = 0; i < step.advance; i++) {
            tick++;
            scheduler.advance((input.startTick + tick) * dt - scheduler.now);
            Update(dt);
            // The recording's Physics does not move the inst.
            inst.copyPosition(position);
          }
        } else if (step.fixture) {
          pending.shift()!({ inst, targets, king });
        } else if (step.goToState) {
          inst.sg.goToState(step.goToState as 'idle', step.data as never);
        } else if (step.event) {
          const data = step.data && { ...step.data };
          for (const key of step.dataTargets ?? []) {
            data![key] = targets.get(String(data![key]));
          }
          inst.PushEvent(step.event as never, data as never);
          if (step.event.endsWith('_anywhere')) {
            // The recording's event reaches the listeners inst has on TheWorld as well.
            TheWorld.PushEvent(step.event as never, undefined as never);
          }
        } else if (step.animationDone) {
          done = true;
          inst.PushEvent(step.animationDone);
        } else if (step.target) {
          combat.SetTarget(targets.get(step.target) as never);
        } else if (step.moveTarget) {
          targets.get(step.moveTarget[0])!.copyPosition(at(step.moveTarget.slice(1) as number[]));
        } else if (step.removeTarget) {
          targets.get(step.removeTarget)!.remove();
        } else if (step.instanceCall) {
          inst[step.instanceCall]();
        } else if (step.callback === 'combat.keeptargetfn') {
          combat['keeptargetfn']!(inst as never, targets.get(step.args![0]) as never);
        } else if (step.componentField) {
          const [component, field, value] = step.componentField;
          Reflect.set(inst.components[component as 'health'], field, value);
        } else if (step.bufferedAction) {
          const target = targets.get(step.bufferedAction.target)! as never;
          const action = step.bufferedAction.name;
          inst.PushBufferedAction(
            (action === 'EAT'
              ? CreateBufferedAction(inst, target, 'EAT')
              : action === 'PICKUP'
                ? new BufferedAction(
                    'PICKUP',
                    () => performPickupAction(target, inst),
                    () => true,
                    { target },
                  )
                : CreateWorkAction(inst, target, action as never)) as never,
          );
        } else if (step.locomotor) {
          const [method, ...args] = step.locomotor;
          (locomotor as never as Record<string, (...args: unknown[]) => void>)[method](...args);
        } else {
          throw new Error(`Unknown step ${JSON.stringify(step)}`);
        }
      }
      expect(pending).toEqual([]);

      // What falls on the last ticks may fall on either side of the replay's end.
      const last = tick - 3;
      const until = (entries: readonly Timed[]) => entries.filter(([, when]) => when <= last);
      const self = operations.find(o => o.kind === 'transition')!.entity;
      const own = operations.filter(o => o.entity === self);
      const calls = (...names: string[]) => own.filter(o => o.kind === 'call' && names.includes(o.name));
      const transitions = own.filter(o => o.kind === 'transition').map((o): Timed => [o.name, o.tick]);
      // idle's timeout and DoCheer's task fall on one tick here and one apart in Lua: idle is entered again first.
      const entered = until(states).filter(
        ([state], i, all) => name !== 'replay-cheer' || state !== 'idle' || all[i - 1]?.[0] !== 'idle',
      );
      expectPaced(entered, until(transitions));
      const expectedClips = calls('PlayAnimation', 'PushAnimation')
        .filter(o => o.tick <= last)
        .map(o => [o.name, o.args[0], o.args[1] === true]);
      expect(animations.slice(0, expectedClips.length)).toEqual(expectedClips);
      const played = calls('PlaySound').map((o): Timed => [o.args[0], o.tick]);
      // A sound a tick to either side of the end is on one side only.
      const heard = Math.min(until(sounds).length, until(played).length);
      expect(
        until(played)
          .slice(heard)
          .concat(until(sounds).slice(heard))
          .filter(([, when]) => when < last - 2),
      ).toEqual([]);
      // Two timeouts of a run may lie between one sound and the next.
      expectPaced(sounds.slice(0, heard), played.slice(0, heard), 2);
      // The recording's combat has no BattleCry, and picks each line's strid with its own seeded random.
      // The contest's pickup ends on a tick its priority node is due in Lua only: that alone delays the next line, or not.
      const said = (entries: readonly Timed[]) =>
        until(entries).filter(
          ([strtbl], i, all) =>
            strtbl !== 'MERM_BATTLECRY' && (name !== 'replay-contest' || all[i - 1]?.[0] !== strtbl),
        );
      expectNear(said(chatter), said(calls('Chatter').map(o => [o.args[0], o.tick])));
      expectNear(until(attacks), until(calls('DoAttack').map(o => ['DoAttack', o.tick])));
      expectPaced(
        until(performed),
        until(own.filter(o => o.kind === 'actionResult').map(o => [o.args[0] === true, o.tick])),
      );

      // What each node of the tree answered; READY is a priority node visited before its period is due.
      const answered = (entries: readonly [string, string, number][]) =>
        changes(
          entries.filter(
            ([path, status, when]) =>
              when <= last &&
              status !== 'READY' &&
              (mummy || !NOT_PORTED_NODES.some(node => `${path}.`.startsWith(`${NODES}${node}.`))),
          ),
        );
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

      // The functions of merm.lua, SGmerm.lua and the brains: what each was asked and answered, in its order.
      const functions = own.filter(
        o =>
          o.kind === 'functionCall' &&
          o.tick <= last &&
          o.function?.name &&
          /merm/.test(o.function.file) &&
          !o.function.name.includes(':') &&
          !NOT_PORTED.includes(o.function.name) &&
          !(mummy && o.function.name === NOT_REMOVED),
      );
      const names = new Map(functions.map(o => [o.function!.name!, o.function!.parameters?.length ?? 0]));
      expect(
        changes(
          traced
            .filter(
              ({ call, tick: when }) =>
                names.has(call.name) &&
                when <= last &&
                // The recording's kelp is still there once eaten, and is found again.
                !(name === 'replay-eat-held' && call.name === 'EatFoodAction' && !call.returns),
            )
            .map(({ call }) => [
              call.name,
              [
                call.args
                  .slice(0, names.get(call.name))
                  .map(arg => plain(arg, idOf))
                  .filter(arg => arg !== null),
                // Its distance is in world units here.
                plain(call.name === 'TargetFollowDistFn' ? (call.returns as number) / WORLD_SCALE : call.returns, idOf),
              ],
            ]),
        ),
      ).toEqual(
        changes(
          functions.map(o => [
            o.function!.name!,
            [o.args.map(arg => plain(arg, idOf, self)).filter(arg => arg !== null), plain(o.returns?.[0], idOf, self)],
          ]),
        ),
      );
      if (name === 'replay-death') {
        expect(loot).toHaveBeenCalled();
      }
    } finally {
      context.dispose();
    }
  },
);
