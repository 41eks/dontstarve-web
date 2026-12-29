import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld, WORLD_SCALE } from '../../packages/animation/src/units';
import { AnimPlayback } from '../../packages/componets/src/animPlayback';
import { Combat } from '../../packages/componets/src/combat';
import { ElectricAttacks } from '../../packages/componets/src/electricattacks';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health } from '../../packages/componets/src/health';
import { HomeSeeker } from '../../packages/componets/src/homeseeker';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { SpriteResources } from '../../packages/display/src';
import { SpriteState } from '../../packages/display/src/spriteState';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { BeeInstance } from '../../packages/prefab/src/bee';
import { beehivePrefabs } from '../../packages/prefab/src/beehive';
import { addComponent } from '../../packages/prefab/src/components';
import { BEE_CONFIG as CONFIG } from '../../packages/prefab/src/generated/bee.schema';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord, SavedTransform } from '../../packages/prefab/src/saveRecord';
import { SoundEmitter } from '../../packages/prefab/src/soundEmitter';
import type { BeeGraph, BeeStateName } from '../../packages/stategraphs/src/SGbee';
import { createSignal } from '../../packages/signals/src';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };
const home = { name: 'home', x: 4, y: 0, z: -5 };
const { variants } = CONFIG;
const PREFABS = ['bee', 'killerbee'] as const;

async function setup() {
  const unbind = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const inventory = createPickupInventory();
  const worldContent = bindTestWorld(area.query);
  worldContent.cycle.set('day');
  const light = { level: 1 };
  const map = {
    isPassableAtPoint: () => true,
    isOceanAtPoint: () => false,
    isVisualGroundAtPoint: () => true,
  };
  const fx = { spawn: vi.fn() };
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
    fx,
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
    undefined,
    map,
    worldContent.getWatchWorldContent,
    { cameraHeading: createSignal(0), isWalkable: () => true },
    () => light.level,
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  return {
    area,
    fetch,
    inventory,
    light,
    registry,
    world,
    worldContent,
    async command(text: string, save?: () => void) {
      return executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save);
    },
    bee(id?: string, prefab: string = 'bee') {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(prefab).next().value;
      if (!(inst instanceof BeeInstance)) {
        throw new Error('Expected a bee in the shared manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      world.dispose();
      inventory.dispose();
      worldContent.unbind();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const saved = (id: string): EntitySaveRecord => ({
  id,
  transform,
  components: {
    perishable: { time: CONFIG.perishTime, paused: true },
    health: { health: 60, maxhealth: CONFIG.variants.bee.health },
    knownlocations: { locations: [home] },
  },
});

it.each(PREFABS)('loads a saved %s idle and looping, with its tags, build and requested art', async prefab => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    await context.registry.restoreAll({ [prefab]: [saved(`saved:${prefab}`)] });
    const bee = context.bee(`saved:${prefab}`);
    const sprite = () => bee.sprite.sprite.value;
    const variant = variants[prefab];
    expect(bee.listTags()).toEqual(expect.arrayContaining(['bee', 'insect', 'flying', ...variant.tags]));
    expect(bee.components.health.currenthealth).toBe(60);
    expect(bee.components.knownlocations.GetLocation('home')).toMatchObject({ x: home.x, y: home.y, z: home.z });
    expect(bee.components.perishable.timer.value.status).toBe('paused');
    expect(bee.sg.stateName).toBe('idle');
    // SGbee idle: idle_angry for a killer, idle for a worker without a target.
    const idle = prefab === 'killerbee' ? CONFIG.clips.idle_angry.name : CONFIG.clips.idle.name;
    expect(sprite().clip).toMatchObject({ name: idle, loop: true });
    expect(sprite().source).toMatchObject({ bank: CONFIG.bank, buildArchive: variant.build });
    await vi.waitFor(() => expect(bee.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ buildArchives: expect.arrayContaining([variant.build]), bank: CONFIG.bank }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([`/dst/data/anim/${CONFIG.archive}`, `/dst/data/anim/${variant.build}`]),
    );

    // Asleep in its tile the buzz stops (OnEntitySleep); woken, it is idle in the same art.
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(bee.status.value).toBe('asleep'));
    scheduler.advance(1);
    await context.area.visit(position);
    await vi.waitFor(() => expect(bee.status.value).toBe('active'));
    expect(sprite().clip).toMatchObject({ name: idle, loop: true });
    expect(bee.components.health.currenthealth).toBe(60);
  } finally {
    context.dispose();
  }
});

it('takes the angry build and killerbee image in spring, and its own back after (worker_OnIsSpring)', async () => {
  const context = await setup();
  try {
    expect((await context.command('c_spawn("bee")')).ok).toBe(true);
    const bee = context.bee();
    expect(bee.sprite.sprite.value.source).toMatchObject({ buildArchive: variants.bee.build });
    context.worldContent.season.set({ season: 'spring', progress: 0 });
    expect(bee.sprite.sprite.value.source).toMatchObject({ buildArchive: CONFIG.spring.build });
    expect(bee.components.inventoryitem.image.value?.icon).toBe(`${CONFIG.spring.image}.tex`);
    context.worldContent.season.set({ season: 'summer', progress: 0 });
    expect(bee.sprite.sprite.value.source).toMatchObject({ buildArchive: variants.bee.build });
    expect(bee.components.inventoryitem.image.value?.icon).toBe('bee.tex');
  } finally {
    context.dispose();
  }
});

it.each(PREFABS)('round-trips a spawned %s and a held one through c_save, perishing only while held', async prefab => {
  const context = await setup();
  const restored = await setup();
  try {
    expect((await context.command(`c_spawn("${prefab}"); c_give("${prefab}")`)).ok).toBe(true);
    const bee = context.bee(undefined, prefab);
    expect(bee.position.toArray()).toEqual(position.toArray());
    bee.components.health.DoDelta(-30);
    bee.components.knownlocations.RememberLocation('home', home);
    const held = context.inventory.getEntity(inventorySlotAddress(0));
    if (!(held instanceof BeeInstance)) {
      throw new Error('Expected a held bee from c_give');
    }
    expect(bee.components.perishable.timer.value.status).toBe('paused');
    expect(held.components.perishable.timer.value.status).toBe('perishing');
    held.components.perishable.SetPercent(0.5);

    let json = '';
    expect(
      (
        await context.command('c_save()', () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: context.registry.exportRecords(),
              inventory: context.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: transform,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const save = deserializeSave(json, SAVE_CATALOG);
    await restored.registry.restoreAll(save.world.entities);
    loadSavedInventory(restored.inventory, save, SAVE_CATALOG.recipes);
    const restoredBee = restored.bee(bee.entityId, prefab);
    expect(restoredBee.prefab).toBe(prefab);
    expect(restoredBee.position.toArray()).toEqual(position.toArray());
    expect(restoredBee.components.health.currenthealth).toBe(variants[prefab].health - 30);
    expect(restoredBee.components.knownlocations.GetLocation('home')).toMatchObject({
      x: home.x,
      y: home.y,
      z: home.z,
    });
    expect(restoredBee.sg.stateName).toBe('idle');
    expect(restoredBee.components.perishable.timer.value.status).toBe('paused');
    const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
    expect(restoredHeld).toBeInstanceOf(BeeInstance);
    expect(restoredHeld?.prefab).toBe(prefab);
    expect(restoredHeld?.components.perishable.GetPercent()).toBeCloseTo(0.5, 2);
  } finally {
    restored.dispose();
    context.dispose();
  }
});

it('is taken back by its saved hive after load, and the hive releases killer bees at its attacker', async () => {
  const context = await setup();
  try {
    // The scene's beehive inputs: childspawner.lua DoSpawnChild spawns the bee prefab through the shared manager.
    context.world.prefabs.register(
      beehivePrefabs({
        getWatchWorldContent: context.worldContent.getWatchWorldContent,
        spawnChild: (prefab, at) => context.world.prefabs.spawn(prefab, at),
        isWalkable: () => true,
      }),
    );
    context.registry.registerPrefabs(PREFAB_DEFINITIONS.beehives);
    await context.registry.restoreAll({
      beehive: [
        {
          id: 'saved:hive',
          transform: { position: [9, 0, -6], rotationY: 0 },
          components: {
            health: { current: 200, maximum: 200 },
            childspawner: { childreninside: 2, childrenoutside: ['saved:bee'], emergencychildreninside: 0 },
          },
        },
      ],
      bee: [saved('saved:bee')],
    });
    const hive = context.world.prefabs.get('saved:hive') as PrefabInstance & {
      components: { childspawner: { ReleaseAllChildren(target?: unknown, prefab?: string): readonly unknown[] } };
    };
    const bee = context.bee('saved:bee');
    // ChildSpawner:LoadPostPass -> TakeOwnership: the hive is the bee's homeseeker home.
    expect(bee.components.homeseeker?.home).toBe(hive);

    // beecommon.lua OnAttacked: ReleaseAllChildren(attacker, "killerbee") makes killer bees beside the hive, each
    // targeting the attacker and homed on the hive.
    const attacker = new PrefabInstance('attacker', new SpriteState({ name: '', none: true }));
    attacker.copyPosition(position);
    ['_combat', '_health', 'character'].forEach(tag => attacker.addTag(tag));
    addComponent(attacker, 'health', Health).SetMaxHealth(100);
    addComponent(attacker, 'combat', Combat);
    context.world.prefabs.track(attacker);
    bee.PushEvent('attacked', { attacker, damage: 1 });
    const released = [...context.world.prefabs.instances('killerbee')];
    expect(released).toHaveLength(2);
    for (const killer of released) {
      if (!(killer instanceof BeeInstance)) {
        throw new Error('Expected killer bees');
      }
      expect(killer.components.combat.target).toBe(attacker);
      // bee.lua sets no speed: locomotor.lua's 4 DST units a second, which SGbee's WalkForward gives the motor.
      killer.components.locomotor.WalkForward();
      expect(killer.physics.GetMotorSpeed()).toBe(dstUnitsToWorld(4));
      expect(killer.components.homeseeker?.home).toBe(hive);
      expect(killer.position.distanceTo(hive.position)).toBeGreaterThan(0);
    }
    expect(bee.components.combat.target).toBe(attacker);
  } finally {
    context.dispose();
  }
});

it('calls the bees within SHARE_TARGET_DIST on its attacker', async () => {
  const context = await setup();
  try {
    const spawnBee = (distance: number) => {
      const at = position.clone().setX(position.x + dstUnitsToWorld(distance));
      const inst = context.world.prefabs.spawn('killerbee', at);
      if (!(inst instanceof BeeInstance)) {
        throw new Error('Expected a killer bee');
      }
      return inst;
    };
    const [hurt, near, far] = [0, 29, 31].map(spawnBee);
    const attacker = new PrefabInstance('attacker', new SpriteState({ name: '', none: true }));
    attacker.copyPosition(position);
    ['_combat', '_health', 'character'].forEach(tag => attacker.addTag(tag));
    addComponent(attacker, 'health', Health).SetMaxHealth(100);
    addComponent(attacker, 'combat', Combat);
    context.world.prefabs.track(attacker);
    hurt.PushEvent('attacked', { attacker, damage: 1 });
    expect(near.components.combat.target).toBe(attacker);
    expect(far.components.combat.target).toBeUndefined();
  } finally {
    context.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayEntity {
  id: string;
  prefab?: string;
  position: Triple;
  tags: string[];
  childspawner?: { inside: number };
  burning?: boolean;
  electricattacks?: boolean;
}
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  animationDone?: string;
  goToState?: BeeStateName;
  componentCall?: [string, string, ...unknown[]];
  removeTarget?: string;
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
    prefab: (typeof PREFABS)[number];
    state?: { iscaveday?: boolean; isspring?: boolean; iswinter?: boolean };
    queries?: { freezable?: { IsFrozen?: boolean } };
    steps?: { run?: string[] }[];
    replay?: {
      startTick: number;
      random: number;
      inLight?: boolean;
      locations?: Record<string, Triple>;
      entities: ReplayEntity[];
      home?: string;
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/bee.json', import.meta.url), 'utf8'),
);

/** The brain and prefab functions that choose a target or an action, by their Lua names. */
const DECISIONS = ['KillerRetarget', 'SpringBeeRetarget', 'FindBeeBeacon', 'GetRunAwayTarget'];

it.each(lua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays %s against the Lua recording',
  async (_name, r) => {
    const context = await setup();
    const input = r.scenario.replay!;
    const { operations, secondsPerTick: dt } = r.replay!;
    const targets = new Map<string, PrefabInstance>();
    const at = (p: readonly number[]) => new Vector3(p[0], p[1], p[2]).multiplyScalar(WORLD_SCALE).add(position);
    let stop = () => {};
    try {
      scheduler.advance(input.startTick * dt);
      const state = r.scenario.state ?? {};
      context.worldContent.cycle.set(state.iscaveday ? 'day' : 'night');
      context.worldContent.season.set({
        season: state.isspring ? 'spring' : state.iswinter ? 'winter' : 'autumn',
        progress: 0,
      });
      context.light.level = input.inLight ? 1 : 0;
      for (const e of input.entities) {
        // A flower's prefab is the one CreateFlower spawns again (pollinator.lua 35).
        const entity = new PrefabInstance(e.prefab ?? e.id, new SpriteState({ name: '', none: true }));
        entity.copyPosition(at(e.position));
        context.world.prefabs.track(entity);
        e.tags.forEach(tag => entity.addTag(tag));
        if (entity.hasTag('_health')) {
          addComponent(entity, 'health', Health).SetMaxHealth(10000);
        }
        if (entity.hasTag('_combat')) {
          addComponent(entity, 'combat', Combat);
        }
        if (e.electricattacks) {
          addComponent(
            entity as PrefabInstance & { components: { electricattacks?: ElectricAttacks } },
            'electricattacks',
            ElectricAttacks,
            () => undefined,
          ).AddSource(entity);
        }
        // replay-world.lua's hive: its childspawner and burnable answer as configured.
        if (e.childspawner) {
          entity.components.childspawner = {
            childreninside: e.childspawner.inside,
            ReleaseAllChildren: vi.fn(),
            GoHome: () => true,
          } as never;
          entity.components.burnable = { IsBurning: () => e.burning === true } as never;
        }
        targets.set(e.id, entity);
      }
      // replay-world.lua spawnStubs: the flower CreateFlower spawns (pollinator.lua 35), a bare entity.
      const planted: Vector3[] = [];
      context.world.prefabs.register({
        flower: {
          fn: (point: Vector3) => {
            planted.push(point.clone());
            return new PrefabInstance('flower', new SpriteState({ name: '', none: true }));
          },
        },
      } as never);
      vi.spyOn(BeeInstance.prototype, 'random').mockReturnValue(input.random);
      vi.spyOn(Math, 'random').mockReturnValue(input.random);

      // The Lua engine delivers clip completion explicitly: pause only the clip clock.
      let done = false,
        tick = 0;
      const animations: [AnimPlayback, string, string, boolean][] = [];
      const play = AnimPlayback.prototype.PlayAnimation;
      vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
        done = false;
        animations.push([this, 'PlayAnimation', clip, loop === true]);
        play.call(this, clip, loop);
        this.pause();
      });
      const push = AnimPlayback.prototype.PushAnimation;
      vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
        animations.push([this, 'PushAnimation', clip, loop === true]);
        push.call(this, clip, loop);
      });
      vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
      const sounds: [SoundEmitter, string, number][] = [];
      vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, path: string) {
        sounds.push([this, path, tick]);
      } as never);
      const calls: (LuaCall & { tick: number })[] = [];
      stop = traceLuaCalls(call => calls.push(Object.assign(call, { tick })));

      expect((await context.command(`c_spawn("${r.scenario.prefab}")`)).ok).toBe(true);
      const inst = context.bee(undefined, r.scenario.prefab);
      inst.animstate.pause();
      if (input.home) {
        addComponent(inst, 'homeseeker', HomeSeeker<PrefabInstance>).SetHome(targets.get(input.home)!);
      }
      for (const [key, p] of Object.entries(input.locations ?? {})) {
        inst.components.knownlocations.RememberLocation(key, at(p));
      }
      if (r.scenario.queries?.freezable?.IsFrozen) {
        vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(true);
      }
      if (r.scenario.steps?.some(step => step.run?.[0] === 'hauntable')) {
        const ghost = new PrefabInstance('ghost', new SpriteState({ name: '', none: true }));
        ghost.addTag('playerghost');
        inst.components.hauntable.DoHaunt(ghost as never);
      }
      // EntityScript:SetStateGraph enters init -> idle in commonfn (Lua 181), after its PlayAnimation("idle", true)
      // (Lua 165); the recording starts there. Enter idle again from that clip once the bee is built, and record from
      // that entry.
      inst.AnimState.PlayAnimation(CONFIG.clips.idle.name, true);
      animations.length = 0;
      sounds.length = 0;
      calls.length = 0;
      const states: string[] = [],
        entries: number[] = [];
      const graph = inst.sg as BeeGraph;
      graph.onNewState(({ name: entered }) => {
        states.push(entered);
        entries.push(tick);
      });
      graph.goToState('idle');
      // replay.lua: a replay action is already within reach, so the locomotor hands it to the entity at once.
      const intents: [string, string | undefined, number][] = [];
      const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
      vi.spyOn(inst.components.locomotor, 'PushAction').mockImplementation(action => {
        const buffered = action as { action: string; target?: unknown };
        intents.push([buffered.action, idOf(buffered.target), tick]);
        inst.PushBufferedAction(action as never);
      });
      const commits: [string, string | undefined, number][] = [];
      const perform = inst.PerformBufferedAction.bind(inst);
      vi.spyOn(inst, 'PerformBufferedAction').mockImplementation(() => {
        const action = inst.bufferedaction;
        if (action) {
          commits.push([action.action, idOf(action.target), tick]);
        }
        return perform();
      });

      for (const step of input.steps) {
        if (step.advance) {
          for (let i = 0; i < step.advance; i++) {
            tick++;
            context.world.update((input.startTick + tick) * dt - scheduler.now);
          }
        } else if (step.event) {
          const data = step.data && { ...step.data };
          for (const key of step.dataTargets ?? []) {
            data![key] = targets.get(String(data![key]));
          }
          inst.PushEvent(step.event, data);
        } else if (step.animationDone) {
          done = true;
          inst.PushEvent(step.animationDone);
        } else if (step.goToState) {
          graph.goToState(step.goToState);
        } else if (step.componentCall) {
          const [component, method, ...args] = step.componentCall;
          const resolved = args.map(arg => (typeof arg === 'string' && targets.has(arg) ? targets.get(arg) : arg));
          (inst.components as unknown as Record<string, Record<string, (...a: unknown[]) => void>>)[component][method](
            ...resolved,
          );
        } else if (step.removeTarget) {
          targets.get(step.removeTarget)!.remove();
        } else {
          throw new Error(`Unknown step ${JSON.stringify(step)}`);
        }
      }
      stop();

      const self = operations.find(o => o.kind === 'transition' && o.name === 'init')!.entity;
      const own = operations.filter(o => o.entity === self);
      const transitions = own.filter(o => o.kind === 'transition' && o.name !== 'init');
      expect(states).toEqual(transitions.map(o => o.name));
      // Lua buffers a brain's event (locomote, doattack) for the graph's next update, as SGManager updates before
      // BrainManager in a tick, and its timeouts compare float sums of dt, which reach a timeout's time on its tick or
      // the next (moving's 3 s takes 91 ticks there, 90 here). Each state begins within a tick of Lua's, counted from
      // the state before it.
      for (const [i, entered] of entries.entries()) {
        const since = i === 0 ? entered : entered - entries[i - 1];
        const sinceLua = i === 0 ? transitions[0].tick : transitions[i].tick - transitions[i - 1].tick;
        expect(
          Math.min(Math.abs(since - sinceLua), Math.abs(entered - transitions[i].tick)),
          `${states[i]} at ${entered}, Lua ${transitions[i].tick}`,
        ).toBeLessThanOrEqual(1);
      }
      expect(animations.filter(([playback]) => playback === inst.animstate).map(([, ...call]) => call)).toEqual(
        own
          .filter(o => o.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(o.name))
          .map(o => [o.name, o.args[0], o.args[1] === true]),
      );
      // The bee's own sounds, in order: buzz, tired loop, takeoff, attack, hurt and death.
      expect(sounds.filter(([emitter]) => emitter === inst.SoundEmitter).map(([, path]) => path)).toEqual(
        own.filter(o => o.target === 'SoundEmitter' && o.name === 'PlaySound').map(o => o.args[0]),
      );
      // FindFlower's POLLINATE and GoHomeAction's GOHOME: what the brain asked for and what the graph committed.
      expect(intents.map(([action, target]) => [action, target])).toEqual(
        own
          .filter(o => o.kind === 'actionIntent')
          .map(o => [o.name.replace(/^ACTIONS\./, ''), (o.args[0] as { target?: string } | undefined)?.target]),
      );
      expect(commits.map(([action, target]) => [action, target])).toEqual(
        own
          .filter(o => o.kind === 'actionCommit')
          .map(o => [o.name.replace(/^ACTIONS\./, ''), typeof o.args[0] === 'string' ? o.args[0] : undefined]),
      );
      // Each decision's first target, as the Lua functions returned it.
      const luaId = (value: unknown) =>
        typeof value === 'string' ? value : (value as { id?: string } | undefined)?.id;
      const chosen = (values: (string | undefined)[]) => values.find(value => value !== undefined);
      for (const fn of DECISIONS) {
        expect(chosen(calls.filter(c => c.name === fn).map(c => idOf(c.returns))), fn).toBe(
          chosen(own.filter(o => o.function?.name === fn).map(o => luaId(o.returns?.[0]))),
        );
      }
      // EnableBuzz's switches, in order.
      expect(calls.filter(c => c.name === 'EnableBuzz').map(c => c.args[1])).toEqual(
        own.filter(o => o.kind === 'functionCall' && o.function?.name === 'EnableBuzz').map(o => o.args[1]),
      );
      // beecommon.lua OnAttacked's calls, IsHomeOnFire's answer, and the flowers CreateFlower planted.
      expect(calls.filter(c => c.name === 'beecommon.OnAttacked').length).toBe(
        own.filter(o => o.kind === 'functionCall' && o.function?.name === 'OnAttacked').length,
      );
      expect(calls.some(c => c.name === 'IsHomeOnFire' && c.returns === true)).toBe(
        own.some(o => o.function?.name === 'IsHomeOnFire' && o.returns?.[0] === true),
      );
      expect(planted.length).toBe(
        operations.filter(o => o.name === 'SpawnPrefab' && o.args[0] === 'flower' && o.target === 'global').length,
      );
      // The target the bee ends with: the last SetTarget's, or none after ChaseAndAttack's DropTarget.
      const last = own
        .filter(o => o.target === 'components.combat' && ['SetTarget', 'DropTarget'].includes(o.name))
        .at(-1);
      expect(inst.components.combat.target === undefined ? undefined : idOf(inst.components.combat.target)).toBe(
        last?.name === 'SetTarget' ? luaId(last.args[0]) : undefined,
      );
    } finally {
      stop();
      context.dispose();
    }
  },
);
