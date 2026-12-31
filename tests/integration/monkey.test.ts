import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { testItem } from '../fixtures/testInventory';
import { performPickupAction } from '../../packages/stategraphs/src/pickup';
import { StateGraphInstance } from '../../packages/stategraphs/src/stategraph';
import { AnimPlayback } from '../../packages/componets/src/animPlayback';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';

import { strFromU8, unzipSync } from 'fflate';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay, SpriteState } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { monkeyRegistration, MonkeyInstance } from '../../packages/prefab/src/monkey';
import { boatPrefabs, type BoatInstance } from '../../packages/prefab/src/boat';
import { WORLD_TILES } from '../../packages/prefab/src/turfMap';
import { TheWorld } from '../../packages/prefab/src/TheWorld';
import { WalkablePlatformManager } from '../../packages/componets/src/walkableplatform';
import { mockFxSpawner } from '../fixtures/mockSpawnPrefab';
import { worldMap } from '../fixtures/worldMap';
import { MONKEY_CONFIG as CONFIG } from '../../packages/prefab/src/generated/monkey.schema';
import { PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import { BufferedAction } from '../../packages/stategraphs/src/bufferedaction';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { registerPrefabFamily } from '../../src/scenePrefabs/registry';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { createClusterSaveZip } from '../../src/save/download';
import { serializeSave } from '../../src/save/serialize';
import { createPickupInventory } from '../fixtures/pickupFixture';

const ID = CONFIG.prefab;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const spawnPosition = new Vector3(120, 0, -80);

let unbindMap: () => void;
beforeEach(() => {
  unbindMap = BindTileMapSize(2 ** 13);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  unbindMap();
  vi.unstubAllGlobals();
});

function setup() {
  const scene = new Scene();
  const displays = new PrefabDisplayGroup(scene);

  const active = createSignal(true);
  const sources = bindTestWorld();
  const bag = createPickupInventory();
  const physics = new World();
  const originTile = new TileTracker(() => new Vector3()).tile.value;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics,
    tickingarea: tile => createMemo(() => active.get() && tile.get() !== originTile),
  });
  const registry = new EntityRegistry([], prefabs, () => spawnPosition);
  const world = {
    FindVisualNodeAtPoint: () => ({ node: undefined, index: 0 }),
  };
  registerPrefabFamily({ prefabs, registry }, monkeyRegistration, world);
  return {
    active,

    physics,
    definition: monkeyRegistration.create(world)[ID],
    prefabs,
    registry,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      bag.dispose();
      sources.unbind();
    },
  };
}

function getMonkey(value: PrefabInstance | undefined): MonkeyInstance {
  if (!(value instanceof MonkeyInstance)) {
    throw new Error('The monkey is missing');
  }
  return value;
}

it('loads the cave record and restores the six-faced nightmare build on tile wake', async () => {
  const world = setup();
  try {
    const {
      world: { entities },
    } = JSON.parse(await readFile(new URL('../../public/saves/Cluster_1/Caves.json', import.meta.url), 'utf8'));
    const record: EntitySaveRecord = entities.monkey.find((r: EntitySaveRecord) => r.components.eater);
    await world.registry.restoreAll({ [ID]: [record] });
    const inst = getMonkey(world.prefabs.get(record.id));
    for (let i = 0; i < 2; i++) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
      expect(prefabDisplay(inst.transform.model)!.resolveFrame().length).toBeGreaterThan(0);
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, ...CONFIG.nightmareTags]));
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: 'idle_loop', loop: true },
        source: { bank: CONFIG.bank, buildArchive: CONFIG.archives[1] },
      });
      expect(inst.GetPersistData()).toMatchObject(record.components);
      if (i === 0) {
        world.active.set(false);
        await settle();
        expect(inst.status.value).toBe('asleep');
        world.active.set(true);
        await settle();
      }
    }
    for (const archive of CONFIG.archives) {
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/' + archive));
    }
  } finally {
    world.dispose();
  }
});
type Operation = {
  kind: string;
  name: string;
  tick: number;
  args: unknown[];
  returns: unknown[];
  function?: { name: string };
};
type Step = {
  advance?: number;
  event?: 'doattack';
  goToState?: 'eat' | 'taunt' | 'throw';
  animationDone?: string;
  locomotor?: ['WalkInDirection', number];
  bufferedAction?: { name: 'PICKUP' };
  removeTarget?: string;
};
type Recording = {
  scenario: {
    name: string;
    replay?: {
      steps: Step[];
      entities: { position: [number, number, number] }[];
      startTick: number;
      stategraphOnly: boolean;
    };
  };
  replay?: { operations: Operation[]; secondsPerTick: number };
};
const { recordings } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/monkey.json', import.meta.url), 'utf8'),
) as { recordings: Recording[] };
it.each(recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays Lua monkey %s',
  async (name, recording) => {
    const world = setup();
    const input = recording.scenario.replay!;
    const { operations, secondsPerTick: dt } = recording.replay!;
    const calls: LuaCall[] = [];
    const order: string[] = [];
    const stop = traceLuaCalls(call => {
      calls.push(call);
      order.push(call.name);
    });
    const fruit = testItem({ itemId: 'cave_banana', count: 1 });
    try {
      scheduler.advance(input.startTick * dt);
      const transition = vi.spyOn(StateGraphInstance.prototype, 'goToState');
      const { PlayAnimation } = AnimPlayback.prototype;
      const play = vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (
        this: AnimPlayback,
        ...args
      ) {
        order.push(args[0]);
        PlayAnimation.apply(this, args);
        this.pause();
      });
      const push = vi.spyOn(AnimPlayback.prototype, 'PushAnimation');
      await world.registry.spawn(ID);
      const inst = getMonkey([...world.prefabs.instances(ID)][0]);
      const offset = new Vector3(...input.entities[0].position)
        .multiplyScalar(dstUnitsToWorld(1))
        .add(inst.getPosition());
      fruit.setPosition(offset.x, offset.y, offset.z);
      if (name === 'dark') {
        inst.SetPersistData({ nightmare: true });
      }
      vi.spyOn(inst, 'random').mockReturnValue(0.5);
      // A stategraph-only recording runs without a brain; BrainManager would otherwise update it on each tick.
      if (input.stategraphOnly) {
        inst.StopBrain('replay');
      }
      const attack = vi.spyOn(inst.components.combat, 'DoAttack');
      const commit = vi.spyOn(inst, 'PerformBufferedAction');
      const visits: string[] = [];
      let tick = 0;
      for (const step of input.steps) {
        if (step.advance) {
          for (let i = 0; i < step.advance; i++) {
            tick++;
            scheduler.advance(dt);
            if (!input.stategraphOnly) {
              if (operations.some(op => op.tick === tick && op.kind === 'visit' && op.name === 'Wander')) {
                const node = inst.brain!.bt!.root.children?.at(-1);
                visits.push(node?.lastresult ?? '');
              }
            }
          }
        } else if (step.event) {
          inst.PushEvent(step.event, { target: fruit });
        } else if (step.locomotor) {
          inst.components.locomotor.WalkInDirection(step.locomotor[1]);
        } else if (step.goToState) {
          inst.sg.goToState(step.goToState);
        } else if (step.animationDone) {
          inst.animstate.resume();
          inst.animstate.SetTime(inst.animstate.length - dt / 2);
        } else if (step.bufferedAction) {
          inst.PushBufferedAction(
            new BufferedAction(
              step.bufferedAction.name,
              () => performPickupAction(fruit, inst),
              () => fruit.isValid(),
              { target: fruit, doer: inst },
            ),
          );
        } else if (step.removeTarget) {
          fruit.remove();
        }
      }
      const expected = operations.filter(o => o.kind === 'transition').map(o => o.name);
      // startAction enters its destination directly in the TS stategraph.
      const actual = transition.mock.calls.map(([state]) => state);
      if (input.steps.some(s => s.bufferedAction)) {
        expect(inst.sg.getActionState(new BufferedAction('PICKUP', () => true))).toBe('action');
        expect(commit.mock.results[0]?.value === true).toBe(operations.find(o => o.kind === 'actionResult')?.args[0]);
      }
      expect(actual).toEqual(expected.filter(state => state !== 'action'));
      expect(play.mock.calls.slice(1).map(([clip, loop]) => [clip, !!loop])).toEqual(
        operations.filter(o => o.name === 'PlayAnimation').map(o => [o.args[0], !!o.args[1]]),
      );
      expect(push.mock.calls).toEqual(operations.filter(o => o.name === 'PushAnimation').map(o => o.args));
      expect(attack).toHaveBeenCalledTimes(operations.filter(o => o.name === 'DoAttack').length);
      expect(visits).toEqual(
        operations
          .filter(o => o.kind === 'visit' && o.name === 'Wander')
          .map(o => (o.args[0] as { after: string }).after),
      );
      const names = ['hasammo', 'play_eat', 'play_chest_pound', 'EquipWeapon', 'EatFoodAction'];
      const fn = calls.filter(o => names.includes(o.name));
      const lua = operations.filter(o => o.kind === 'functionCall' && names.includes(o.function?.name ?? ''));
      expect(fn.map(o => [o.name, o.args.length, o.returns])).toEqual(
        lua.map(o => [o.function?.name, o.args.length, o.returns[0]]),
      );
      for (const call of fn) {
        expect(call.args[0]).toBe(inst);
        if (call.name === 'EquipWeapon') {
          expect(call.args[1]).toBe(inst.weaponitems.hitter);
        }
      }
      if (name === 'events') {
        expect(order.filter(n => ['hasammo', 'idle_loop', 'throw'].includes(n)).slice(-4)).toEqual([
          'hasammo',
          'idle_loop',
          'throw',
          'idle_loop',
        ]);
      }
    } finally {
      stop();
      vi.restoreAllMocks();
      world.dispose();
      if (!fruit.isRemoved) {
        fruit.remove();
      }
    }
  },
);
it('runs c_spawn, force nightmare and c_save through the real command and restores the exported monkey', async () => {
  const world = setup();
  const reload = setup();
  const inventory = createPickupInventory();
  try {
    expect((await executeDebugCommand('c_spawn("monkey")', inventory, id => world.registry.spawn(id))).ok).toBe(true);
    expect((await executeDebugCommand('c_give("monkey")', inventory)).ok).toBe(false);
    const inst = getMonkey([...world.prefabs.instances(ID)][0]);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    inst.PushEvent('ms_forcenightmarestate', { duration: 90 });
    scheduler.advance(40);
    let zip: Uint8Array | undefined;
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, async () => {
          const json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: world.registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 40,
              playerTransform: { position: [120, 0, -80], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
          zip = await createClusterSaveZip(json, 'forest');
        })
      ).ok,
    ).toBe(true);
    const entries = unzipSync(zip!);
    const text = strFromU8(entries['Cluster_1/Master.json']);
    const { session } = JSON.parse(text) as { session: { playerFile: string } };
    const { player } = JSON.parse(strFromU8(entries[`Cluster_1/${session.playerFile}`])) as { player: unknown };
    const { entities } = deserializeSave(text, SAVE_CATALOG, player).world;
    expect(entities[ID]?.[0].components).toMatchObject({
      nightmare: true,
      timer: { timers: { forcenightmare: { timeleft: 50 } } },
    });
    await reload.registry.restoreAll(entities);
    const restored = getMonkey(reload.prefabs.get(String(inst.entityId)));
    expect(restored.position.toArray()).toEqual([120, 0, -80]);
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: 'idle_loop', loop: true });
    expect(restored.hasTag('nightmare')).toBe(true);
    expect(reload.registry.exportRecords()).toEqual(entities);
    await prefabDisplay(restored.transform.model)!.artLoaded();
  } finally {
    inventory.dispose();
    reload.dispose();
    world.dispose();
  }
}, 20_000);

it('carries the effect of a monkey turning back along with the boat it stands on', () => {
  const world = setup();
  worldMap({ IsVisualGroundAtPoint: () => false, GetTileAtPoint: () => WORLD_TILES.OCEAN_ROUGH });
  TheWorld.AddComponent('walkableplatformmanager', new WalkablePlatformManager());
  world.prefabs.register(boatPrefabs({}));
  // An effect whose art is not loaded is over at once: these stay.
  const effects = new Map<string, PrefabInstance>();
  mockFxSpawner((prefab, position) => {
    const fx = new PrefabInstance(prefab, new SpriteState({ name: 'idle' }));
    fx.copyPosition(position);
    effects.set(prefab, fx);
    return fx;
  });
  try {
    const boat = world.prefabs.spawn('boat', spawnPosition) as unknown as BoatInstance;
    const inst = getMonkey(world.prefabs.spawn(ID, spawnPosition));
    boat.AddPlatformFollower(inst);
    inst.PushEvent('ms_forcenightmarestate', { duration: 1 });
    expect(effects.has('shadow_despawn')).toBe(false);
    // A busy monkey would put it off.
    inst.sg.goToState('idle');
    scheduler.advance(1.1);
    const fx = effects.get('shadow_despawn')!;
    const { x, z } = fx.getPosition();
    boat.setPosition(boat.position.x + 2, 0, boat.position.z - 1);
    expect(fx.getPosition().toArray()).toEqual([x + 2, 0, z - 1]);
    // Once the boat is gone the effect plays on where it is.
    boat.remove();
    expect(fx.isValid()).toBe(true);
    expect(fx.getPosition().toArray()).toEqual([x + 2, 0, z - 1]);
  } finally {
    world.dispose();
  }
});
