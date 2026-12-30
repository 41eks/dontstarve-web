import { TheSim } from '../../packages/prefab/src/TheSim';
import { addPlayer } from '../fixtures/mockAllPlayers';
import { mockWorldFx } from '../fixtures/mockSpawnPrefab';
import type { PickActor } from '../../packages/stategraphs/src/pick';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { strFromU8, unzipSync } from 'fflate';
import {
  backpackSlotAddress,
  StorageSlot,
  type InventoryStack,
  type ItemEntity,
  type ItemSlot,
} from '@dontstarve-web/inventory';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import type { BehaviourNode } from '../../packages/behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../packages/behaviours/src/bufferedaction';
import { AnimPlayback } from '../../packages/componets/src/animPlayback';
import { Combat } from '../../packages/componets/src/combat';
import { Container } from '../../packages/componets/src/container';
import { Debuffable } from '../../packages/componets/src/debuffable';
import { Freezable } from '../../packages/componets/src/freezable';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health, type HealthSaveData } from '../../packages/componets/src/health';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { Update } from '../../packages/prefab/src/update';
import { addComponent } from '../../packages/prefab/src/components';
import { SLURTLE_CONFIG } from '../../packages/prefab/src/generated/slurtle.schema';
import { SNURTLE_CONFIG } from '../../packages/prefab/src/generated/snurtle.schema';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SlurtleholeInstance, slurtleholeRegistration } from '../../packages/prefab/src/slurtlehole';
import {
  SLURTLE_ID,
  SlurtleInstance,
  slurtleRegistration,
  SNURTLE_ID,
  type SlurtleId,
  type SlurtleWorld,
} from '../../packages/prefab/src/slurtle';
import type { EntitySaveRecord, HeldEntityRecord } from '../../packages/prefab/src/saveRecord';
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

const CONFIGS = { slurtle: SLURTLE_CONFIG, snurtle: SNURTLE_CONFIG };
const IDS = [SLURTLE_ID, SNURTLE_ID] as const;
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
  } as unknown as SlurtleWorld;
  registerPrefabFamily({ prefabs, registry }, slurtleRegistration, world);
  return {
    active,
    bag,
    player,
    prefabs,
    registry,
    sources,
    world,
    slurtle(id: string): SlurtleInstance {
      const inst = prefabs.get(id) ?? prefabs.instances(id).next().value;
      if (!(inst instanceof SlurtleInstance)) {
        throw new Error(`Expected the slurtle ${id}`);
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
  id: 'saved:slurtle',
  transform: { position: [120, 0, -80], rotationY: 0 },
  components: {
    // A Lua save leaves out a maximum that is the default.
    health: { health: 120 } as HealthSaveData,
    knownlocations: { locations: [{ name: 'home', x: 100, y: 0, z: -90 }] },
  },
};

it.each(IDS)('loads a saved %s with its shell and art, the same after its tile sleeps and wakes', async id => {
  const CONFIG = CONFIGS[id];
  const context = setup();
  try {
    await context.registry.restoreAll({ [id]: [saved] });
    const inst = context.slurtle(saved.id);
    for (const round of ['loaded', 'woken']) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
      expect(prefabDisplay(inst.transform.model)!.resolveFrame().length, round).toBeGreaterThan(0);
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: CONFIG.clips.idle.name, loop: true },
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
    // The snurtle's shell, of slurtle_snaily.zip, covers the slurtle build's own.
    const overrides = [...inst.AnimState.json.value.overrides.values()].flat();
    expect(overrides).toMatchObject(
      id === SNURTLE_ID ? [{ sources: [{ archive: SNURTLE_CONFIG.shell.archive }] }] : [],
    );
    for (const archive of [CONFIG.buildArchive, SNURTLE_CONFIG.shell.archive]) {
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${archive}`));
    }
  } finally {
    context.dispose();
  }
});

it.each([
  [SLURTLE_ID, 0.05, 'slurtlehat'],
  [SNURTLE_ID, 0.5, 'armorsnurtleshell'],
] as const)('%s turns six hunger into slime, and drops shell pieces only without its shell', (id, chance, shell) => {
  const context = setup();
  try {
    const inst = context.prefabs.spawn(id, position) as SlurtleInstance;
    inst.StopBrain('test');
    const rocks = context.bag.entities.create({ itemId: 'rocks', count: 1 });
    context.bag.configureItem(rocks);
    const { hungervalue } = rocks.components.edible!;
    inst.stomach = 12 - hungervalue;
    const spawnItem = vi.spyOn(TheSim, 'SpawnPrefab');
    inst.components.eater.Eat(rocks, inst as never);
    const slimes = spawnItem.mock.results.map(({ value }) => value as ItemEntity);
    expect(slimes.map(item => [item.prefab, item.components.stackable.stacksize])).toEqual([['slurtleslime', 2]]);
    expect(inst.stomach).toBe(0);

    const { lootdropper } = inst.components;
    const sounds = vi.spyOn(SoundEmitter.prototype, 'PlaySound');
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    expect(lootdropper.GenerateLoot()).toEqual(['slurtleslime', 'slurtleslime', 'slurtle_shellpieces']);
    expect(sounds).toHaveBeenCalledWith('dontstarve/creatures/slurtle/shatter');
    vi.spyOn(Math, 'random').mockReturnValue(chance);
    expect(lootdropper.GenerateLoot()).toEqual(['slurtleslime', 'slurtleslime', shell]);
  } finally {
    context.dispose();
  }
});

it('explodes once burnt: no death loot, what it held drops, and what is near is hurt', () => {
  const context = setup();
  try {
    const inst = context.prefabs.spawn(SNURTLE_ID, position) as SlurtleInstance;
    inst.StopBrain('test');
    const rocks = context.bag.entities.create({ itemId: 'rocks', count: 3 });
    context.bag.configureItem(rocks);
    inst.components.inventory.GiveItem(rocks);
    const dropped = vi.fn();
    rocks.ListenForEvent('ondropped', dropped);
    addComponent(context.player, 'health', Health).SetMaxHealth(1000);
    addComponent(context.player, 'combat', Combat);
    context.player.setPosition(position.x + dstUnitsToWorld(2), 0, position.z);

    const fx = { spawn: vi.fn() };
    mockWorldFx(fx);
    const loot = vi.spyOn(inst.components.lootdropper, 'SpawnLootPrefab');
    inst.components.burnable.Ignite();
    expect(inst.persists).toBe(false);
    inst.components.burnable.Extinguish();
    expect(inst.persists).toBe(true);
    inst.components.burnable.Ignite();
    scheduler.advance(SNURTLE_CONFIG.burnable.time + 0.1);
    expect(inst.isRemoved).toBe(true);
    expect(context.player.components.health!.currenthealth).toBe(1000 - SNURTLE_CONFIG.explosive.damage);
    expect(fx.spawn).toHaveBeenCalledWith('explode_small_slurtle', expect.anything());
    expect(dropped).toHaveBeenCalledOnce();
    expect(rocks.components.inventoryitem.owner).toBeNull();
    expect(loot).not.toHaveBeenCalled();
  } finally {
    context.dispose();
  }
});

it('steals one rock of a stack, out of the slots or the worn pack, hitting whoever carries it', () => {
  const context = setup();
  try {
    const { bag, player } = context;
    player.components.inventory = bag;
    bag.bindActor(player as never);
    player.copyPosition(position);
    const inst = context.prefabs.spawn(SNURTLE_ID, position) as SlurtleInstance;
    const DoAttack = vi.spyOn(inst.components.combat, 'DoAttack').mockImplementation(() => undefined as never);
    const DropItem = vi.spyOn(bag, 'DropItem');
    const packDrops = vi.fn();
    const pack = bag.entities.create({ itemId: 'backpack', count: 1 });
    bag.configureItem(pack);
    pack.ListenForEvent('dropitem', (_inst, data) => packDrops(data));
    bag.Equip(pack);
    const slots = bag.entities.create({ itemId: 'rocks', count: 3 });
    expect(bag.GiveItem(slots)).toBe(true);
    const packed = bag.entities.create({ itemId: 'flint', count: 3 });
    expect(bag.GiveItem(packed)).toBe(true);
    const from = packed.components.inventoryitem.slot!.address;
    expect(bag.transfer(from, backpackSlotAddress(pack.id, 0, pack.components.container!.numslots), 3)).toBe(true);
    for (const [rocks, victim] of [
      [slots, player],
      [packed, pack],
    ] as const) {
      expect(rocks.components.inventoryitem.owner).toBe(victim);
      expect(inst.components.thief.StealItem(victim, rocks, true)).toBe(true);
      expect(DoAttack).toHaveBeenLastCalledWith(player);
      expect(rocks.components.stackable.stacksize).toBe(2);
      const dropped = victim === pack ? packDrops.mock.lastCall![0].item : DropItem.mock.results.at(-1)!.value!;
      expect([dropped.prefab, dropped.components.stackable.stacksize]).toEqual([rocks.prefab, 1]);
    }
  } finally {
    context.dispose();
  }
});

it('fights whoever hits it, calls its kin, and lets go of a target far from home', () => {
  const context = setup();
  try {
    const spawn = (id: SlurtleId, dx: number) => {
      const inst = context.prefabs.spawn(
        id,
        position.clone().setX(position.x + dstUnitsToWorld(dx)),
      ) as SlurtleInstance;
      inst.StopBrain('test');
      return inst;
    };
    const inst = spawn(SLURTLE_ID, 0);
    const kin = spawn(SLURTLE_ID, 20);
    const far = spawn(SLURTLE_ID, 50);
    const snurtle = spawn(SNURTLE_ID, 10);
    scheduler.advance(0.1);
    const { player } = context;
    addComponent(player, 'health', Health).SetMaxHealth(1000);
    addComponent(player, 'combat', Combat);
    player.setPosition(position.x + dstUnitsToWorld(2), 0, position.z);
    inst.components.combat.GetAttacked(player, 10);
    expect([inst, kin, far, snurtle].map(e => e.components.combat.target)).toEqual([
      player,
      player,
      undefined,
      undefined,
    ]);
    inst.components.combat.DoAttack(player);
    expect(player.components.health!.currenthealth).toBe(1000 - SLURTLE_CONFIG.combat.damage);
    player.setPosition(position.x + dstUnitsToWorld(41), 0, position.z);
    scheduler.advance(2);
    expect(inst.components.combat.target).toBeUndefined();
  } finally {
    context.dispose();
  }
});

it.each([
  [SLURTLE_ID, 0],
  [SNURTLE_ID, 1],
])('%s leaves a mound, knows it as home, and goes back in', (id, rarechildchance) => {
  const context = setup();
  try {
    registerPrefabFamily(context, slurtleholeRegistration, {});
    const mound = context.prefabs.spawn('slurtlehole', position) as SlurtleholeInstance;
    const { childspawner } = mound.components;
    const inside = childspawner.childreninside;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    addComponent(context.player, 'health', Health).SetMaxHealth(1000);
    addComponent(context.player, 'combat', Combat);
    Object.assign(childspawner, { rarechildchance });
    const child = childspawner.SpawnChild(context.player) as unknown as SlurtleInstance;
    expect(child).toBeInstanceOf(SlurtleInstance);
    expect([child.prefab, child.components.combat.target]).toEqual([id, context.player]);
    expect(childspawner.childreninside).toBe(inside - 1);
    expect(child.components.homeseeker!.home).toBe(mound);
    expect(child.components.knownlocations.GetLocation('home')).toEqual(mound.getPosition());
    childspawner.GoHome(child);
    expect(child.isRemoved).toBe(true);
    expect(childspawner.childreninside).toBe(inside);
  } finally {
    context.dispose();
  }
});

it.each(IDS)(
  '%s spawns with c_spawn, refuses c_give, and comes back through c_save as it was',
  async id => {
    const context = setup();
    const reload = setup();
    const inventory = createPickupInventory();
    try {
      expect(
        (await executeDebugCommand(`c_spawn("${id}")`, inventory, prefab => context.registry.spawn(prefab))).ok,
      ).toBe(true);
      expect((await executeDebugCommand(`c_give("${id}")`, inventory)).ok).toBe(false);
      const inst = context.slurtle(id);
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
      const [record] = deserializeSave(text, SAVE_CATALOG, player).world.entities[id]!;
      await reload.registry.restoreAll({ [id]: [record] });
      const restored = reload.slurtle(record.id);
      expect(restored.position.toArray()).toEqual(inst.position.toArray());
      expect(restored.GetPersistData()).toEqual(inst.GetPersistData());
      expect(restored.components.health.currenthealth).toBeCloseTo(CONFIGS[id].health / 2);
      expect(
        restored.components.inventory.GetItems().map(item => [item.prefab, item.components.stackable.stacksize]),
      ).toEqual([['rocks', 3]]);
      expect(restored.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: true });
    } finally {
      context.dispose();
      reload.dispose();
      inventory.dispose();
    }
  },
  20_000,
);

interface ReplayStep {
  advance?: number;
  animationDone?: string;
  bufferedAction?: { name: 'EAT'; target: string };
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
    queries: { freezable: { IsFrozen: boolean } };
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      /** The entity inst.components.homeseeker holds. */
      home?: string;
      locations: { home: [number, number, number] };
      entities: {
        id: string;
        prefab?: string;
        position: [number, number, number];
        tags?: string[];
        health?: object;
        timeAlive: number;
        debuffs?: string[];
        holds?: string[];
        burning?: boolean;
        pickable?: boolean;
      }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const snapshots = await Promise.all(
  IDS.map(async id => {
    const path = new URL(`../../tools/profile/snapshots/${id}.json`, import.meta.url);
    const { recordings } = JSON.parse(await readFile(path, 'utf8')) as { recordings: Recording[] };
    return recordings.filter(r => r.replay).map(r => [id, r.scenario.name, r] as const);
  }),
);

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

it.each(snapshots.flat())('replays %s %s as the Lua recording does', async (id, name, { scenario, replay }) => {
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
      } else if (e.prefab === 'rocks') {
        const rock = context.bag.entities.create({ itemId: 'rocks', count: 1 });
        context.bag.configureItem(rock);
        entity = rock;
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
      if (e.debuffs?.length) {
        vi.spyOn(
          addComponent(
            entity,
            'debuffable',
            Debuffable<PrefabInstance, HeldEntityRecord, PrefabInstance>,
            {} as never, // Only HasDebuff is asked here: nothing spawns a buff.
          ),
          'HasDebuff',
        ).mockImplementation(name => e.debuffs!.includes(name));
      }
      targets.set(e.id, entity);
      if (e.pickable) {
        const pickable = {
          caninteractwith: true,
          canbepicked: true,
          Pick(picker: PickActor) {
            pickable.canbepicked = false;
            picker.components.inventory!.GiveItem(
              context.bag.entities.create({ itemId: 'rock_avocado_fruit', count: 3 }),
            );
            return true;
          },
        };
        Object.assign(entity.components, { pickable });
      }
      for (const id of e.holds ?? []) {
        const item = targets.get(id) as ItemEntity;
        if (e.id === 'player') {
          entity.components.inventory = context.bag;
          context.bag.bindActor(entity as never);
          context.bag.GiveItem(item);
        } else {
          const container = addComponent(
            entity,
            'container',
            Container<InventoryStack, ItemEntity, ItemSlot>,
            () => new StorageSlot(),
            context.bag.entities.restore.bind(context.bag.entities),
          );
          container.SetNumSlots(9);
          context.bag.registerContainer('chest', container);
          container.slots[0].setEntity(item);
          item.components.inventoryitem.OnPutInInventory(entity as never);
        }
      }
    }
    const mound = input.home ? targets.get(input.home)! : undefined;
    const GoHome = vi.fn(() => true);
    if (mound) {
      const { burning } = input.entities.find(e => e.id === input.home)!;
      Object.assign(mound.components, { childspawner: { GoHome }, burnable: { IsBurning: () => burning } });
    }
    vi.spyOn(SlurtleInstance.prototype, 'random').mockReturnValue(input.random);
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
    vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string) => {
      // Lua 96-98 plays it from the loot roll, which the recorded lootdropper does not make.
      if (!path.endsWith('/shatter')) {
        sounds.push([path, tick]);
      }
    }) as never);
    vi.spyOn(SoundEmitter.prototype, 'PlaySoundWithParams').mockImplementation(
      ((path: string, params: object) => void sounds.push([[path, params], tick])) as never,
    );
    vi.spyOn(Freezable.prototype, 'IsFrozen').mockReturnValue(scenario.queries.freezable.IsFrozen);
    const graph = StateGraphInstance.prototype as unknown as { enterState(name: string, params: unknown): void };
    const { enterState } = graph;
    vi.spyOn(graph, 'enterState').mockImplementation(function (this: object, state, params) {
      states.push([state, tick]);
      enterState.call(this, state, params);
    });
    const traced: { call: LuaCall; tick: number }[] = [];

    const inst = context.prefabs.spawn(id, position) as SlurtleInstance;
    const loot = vi.spyOn(inst.components.lootdropper, 'SpawnLootPrefab');
    stopTrace = traceLuaCalls(call => traced.push({ call, tick }));
    inst.components.knownlocations.RememberLocation('home', at(input.locations.home));
    if (mound) {
      inst.setHome(mound);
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
    const { combat, health, locomotor } = inst.components;
    // The recording's combat only notes the hit and the call for help.
    const recordedOnly = {
      DoAttack: log(combat, 'DoAttack', false),
      ShareTarget: log(combat, 'ShareTarget', false),
    };
    const logged = { ...recordedOnly, SetAbsorptionAmount: log(health, 'SetAbsorptionAmount', true) };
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
        // A held item is where its holder is.
        const [id, ...to] = step.moveTarget;
        const holder = input.entities.find(e => e.holds?.includes(id));
        targets.get(holder?.id ?? id)!.copyPosition(at(to));
      } else if (step.removeTarget) {
        targets.get(step.removeTarget)!.remove();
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

    // The recorded inventory does not keep the rock it is given, so Lua's slurtle never goes on to eat it.
    // What falls on the last ticks may fall on either side of the replay's end.
    const last = name === 'replay-pickup' ? 19 : tick - 3;
    const until = (entries: readonly Timed[]) => entries.filter(([, when]) => when <= last);
    const self = operations.find(o => o.kind === 'transition')!.entity;
    const own = operations.filter(o => o.entity === self);
    const calls = (...names: string[]) => own.filter(o => o.kind === 'call' && names.includes(o.name));
    const transitions = own.filter(o => o.kind === 'transition').map((o): Timed => [o.name, o.tick]);
    expectNear(until(states), until(transitions));
    const clips = calls('PlayAnimation', 'PushAnimation');
    const expectedClips = clips.filter(o => o.tick <= last).map(o => [o.name, o.args[0], o.args[1] === true]);
    expect(animations.slice(0, expectedClips.length)).toEqual(expectedClips);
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

    // The functions of slurtle.lua, SGslurtle.lua and the brains: what each was asked and answered, in its order.
    const luaCalls = own
      .filter(
        o =>
          o.kind === 'functionCall' &&
          o.tick <= last &&
          o.function?.name &&
          /slurtle/.test(o.function.file) &&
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
        .filter(o => o.kind === 'functionCall' && o.function?.name && /slurtle/.test(o.function.file) && o.tick <= last)
        .map(o => [o.function!.name!, o.function!.parameters?.length ?? 0]),
    );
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
      expect(loot).toHaveBeenCalled();
    }
    if (name === 'replay-pick') {
      const [fruit] = inst.components.inventory.GetItems();
      expect([fruit.prefab, fruit.components.stackable.stacksize]).toEqual(['rock_avocado_fruit', 3]);
    }
    expect(GoHome.mock.calls.length > 0).toBe(name === 'replay-home');
  } finally {
    context.dispose();
  }
});
