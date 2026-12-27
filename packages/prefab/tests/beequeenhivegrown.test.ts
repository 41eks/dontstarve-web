import * as THREE from 'three';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import * as CANNON from 'cannon-es';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import {
  beeQueenHivePrefabs,
  BEEQUEENHIVEGROWN_ID,
  type BeeQueenHiveInstance,
  type BeeQueenHiveWorld,
} from '../src/beequeenhivegrown';
import { dstUnitsToWorld } from '../../animation/src/units';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { Health } from '../../componets/src/health';
import type { LootLaunch } from '../../componets/src/inventoryphysics';
import snapshot from '../../../tools/profile/snapshots/beequeenhivegrown.json' with { type: 'json' };
import { addComponent } from '../src/components';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

let fetched: ReturnType<typeof vi.fn<(url: string) => Promise<Response>>>;
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  fetched = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetched);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function setup(spawnAt = new THREE.Vector3(2, 0, 3), world: Partial<BeeQueenHiveWorld> = {}) {
  const scene = new THREE.Scene(),
    awake = createSignal(true),
    physics = new CANNON.World();
  const displays = new PrefabDisplayGroup(scene),
    inventory = createInventoryStore([]);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
    physics,
  });
  prefabs.register(
    beeQueenHivePrefabs({
      spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position as THREE.Vector3),
      ...world,
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => spawnAt);
  registry.registerPrefabs(PREFAB_DEFINITIONS.beeQueenHives);
  const spawn = async () => {
    expect(
      (await executeDebugCommand(`c_spawn("${BEEQUEENHIVEGROWN_ID}")`, inventory, id => registry.spawn(id))).ok,
    ).toBe(true);
    return prefabs.get(prefabs.exportRecords()[0].record.id) as BeeQueenHiveInstance;
  };
  const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
  const save = async () => {
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            template,
            {
              entities: registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: { position: [0, 0, 0], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    return deserializeSave(json, SAVE_CATALOG).world.entities;
  };
  return {
    scene,
    awake,
    fetched: () => fetched.mock.calls.flat(),
    displays,
    prefabs,
    registry,
    inventory,
    spawn,
    save,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      inventory.dispose();
    },
  };
}

it('declares the Lua large_hit then nonlooping large sequence on a hammer hit and c_save reloads its work and timer', async () => {
  const s = setup();
  let entities;
  try {
    const hive = await s.spawn(),
      model = hive.transform.model;
    await prefabDisplay(model)!.artLoaded();
    expect(hive.listTags()).toEqual(expect.arrayContaining(['event_trigger', 'antlion_sinkhole_blocker']));
    expect((await executeDebugCommand(`c_give("${BEEQUEENHIVEGROWN_ID}")`, s.inventory)).ok).toBe(false);
    expect(s.fetched()).toEqual(expect.arrayContaining(['/dst/data/anim/bee_queen_hive.zip']));
    expect(hive.minimap.icon).toBe('beequeenhivegrown.png');
    expect(hive.physicsBody).toBeDefined();
    expect(model.scale.x).toBeCloseTo(1.4);
    expect(hive.sprite.sprite.value.clip).toMatchObject({ name: 'large', loop: false });
    hive.components.workable.WorkedBy(testPlayer());
    expect(hive.sprite.sprite.value.clip).toMatchObject({ name: 'large_hit', loop: false });
    expect(hive.sprite.sprite.value.queue).toEqual([{ name: 'large', loop: false }]);
    for (let i = 0; i < 120; i++) {
      s.displays.update(0.1);
    }
    expect(hive.sprite.currentAnimation).toBe('large');
    hive.components.workable.WorkedBy(testPlayer());
    entities = await s.save();
    expect(entities.beequeenhivegrown).toEqual([
      expect.objectContaining({
        id: hive.entityId,
        transform: { position: [2, 0, 3], rotationY: 0 },
        components: {
          workable: { maxwork: 16, workleft: 14 },
          timer: { timers: { hiveregen: expect.objectContaining({ timeleft: 120 }) } },
        },
      }),
    ]);
  } finally {
    s.dispose();
  }

  const restored = setup();
  try {
    await restored.registry.restoreAll({ beequeenhivegrown: entities.beequeenhivegrown });
    const hive = restored.prefabs.get(entities.beequeenhivegrown[0].id) as BeeQueenHiveInstance;
    expect(hive.position.toArray()).toEqual([2, 0, 3]);
    expect(hive.components.workable.GetWorkLeft()).toBe(14);
    // RefreshHoneyState shows honey level 2 for 14 work left once the saved state loads.
    const honey = (level: number) => hive.sprite.sprite.value.appearance.get(`layer:honey${level}`);
    expect(honey(2)).toMatchObject({ hidden: false });
    expect(honey(3)).toMatchObject({ hidden: true });
    // The saved hiveregen timer resumes: one work back after its 120s, then one per segment.
    scheduler.advance(120);
    expect(hive.components.workable.GetWorkLeft()).toBe(15);
    scheduler.advance(30);
    expect(hive.components.workable.GetWorkLeft()).toBe(16);
  } finally {
    restored.dispose();
  }
});

it('settles the hit on tile sleep and rebuilds the declared large pose and honey appearance', async () => {
  const s = setup(new THREE.Vector3(1, 0, 4));
  try {
    const hive = await s.spawn(),
      model = hive.transform.model;
    await prefabDisplay(model)!.artLoaded();
    hive.components.workable.WorkedBy(testPlayer());
    s.awake.set(false);
    await settle();
    expect(hive.status.value).toBe('asleep');
    expect(hive.sprite.loaded).toBe(false);
    expect(model.parent).toBeNull();
    expect(hive.sprite.sprite.value.clip).toMatchObject({ name: 'large', loop: false, finished: true });
    s.awake.set(true);
    await settle();
    expect(model.parent).toBe(s.scene);
    expect(hive.sprite.currentAnimation).toBe('large');
    expect(hive.sprite.sprite.value.appearance.get('layer:honey3')).toMatchObject({ hidden: false });
  } finally {
    s.dispose();
  }
});

type Trace = [name: string, ...args: unknown[]][];
interface Step {
  component?: [name: 'workable', method: 'WorkedBy' | 'OnLoad', arg: unknown, numworks?: number];
  random?: number;
  taskAt?: number;
  event?: [name: string, data: { name: string }];
  call?: ['OnLoad', object];
}
const round = (value: number) => Number(value.toFixed(6));

/** What OnWorked, OnHiveRegenTimer and OnLoad did in the original Lua, after construction. */
function recordedTrace(operations: (typeof snapshot.recordings)[number]['operations']): Trace {
  const trace: Trace = [];
  for (const { kind, target, name, args, entity } of operations.slice(
    operations.findIndex(op => op.kind === 'write' && op.name === 'OnLoad') + 1,
  )) {
    if (kind !== 'call') {
      continue;
    }
    const values = args as unknown[];
    if (entity === 1 && ['PlaySound', 'PlayAnimation', 'PushAnimation', 'Show'].includes(name)) {
      trace.push([name, ...values]);
    } else if (target === 'global' && name === 'SpawnPrefab') {
      trace.push([name, values[0]]);
    } else if (target === 'Physics' && (name === 'Teleport' || name === 'SetVel')) {
      trace.push([name, ...(values as number[]).map(round)]);
    } else if (name === 'DoTaskInTime' && (values[1] as { name?: string }).name === 'OnTimerDone') {
      trace.push(['StartTimer', values[0]]);
    }
  }
  return trace;
}

const REPLAYED = snapshot.recordings.filter(({ scenario }) => /^(work|regen|load)-?/.test(scenario.name));

it('does what the recorded Lua did for every hit, regeneration and load', async () => {
  expect(REPLAYED.length).toBe(17);
  for (const { scenario, operations } of REPLAYED) {
    scheduler.Reset(0);
    const trace: Trace = [];
    const queen = {
      ForceFacePoint: vi.fn(),
      components: { combat: { SetTarget: vi.fn() } },
      sg: { goToState: vi.fn() },
    };
    const s = setup(new THREE.Vector3(), {
      spawnPrefab: (prefab, at) => {
        trace.push(['SpawnPrefab', prefab]);
        expect(at).toEqual(new THREE.Vector3());
        return queen as never;
      },
      fx: { spawn: prefab => void trace.push(['SpawnPrefab', prefab]) },
      spawnGroundItem: (stack, position) => {
        trace.push(['SpawnPrefab', stack.itemId]);
        const loot = { x: position.x, z: position.z };
        return {
          isRemoved: false,
          getPosition: () => new THREE.Vector3(loot.x, 0, loot.z),
          setPosition: (x: number, _y: number, z: number) => Object.assign(loot, { x, z }),
          components: {
            inventoryphysics: {
              Launch: ({ angle, height, speed, ySpeed }: LootLaunch) =>
                trace.push(
                  ['Teleport', round(loot.x / dstUnitsToWorld(1)), height, round(loot.z / dstUnitsToWorld(1))],
                  ['SetVel', ...[speed.min * Math.cos(angle), ySpeed.min, speed.min * Math.sin(angle)].map(round)],
                ),
            },
          },
        } as never;
      },
    });
    try {
      const hive = await s.spawn();
      const spy = (target: object, method: string, name = method) => {
        const original = (target as Record<string, (...args: unknown[]) => unknown>)[method];
        vi.spyOn(target as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation((...args) => {
          trace.push([name, ...args]);
          return original.apply(target, args);
        });
      };
      spy(hive.AnimState, 'PlayAnimation');
      spy(hive.AnimState, 'PushAnimation');
      spy(hive.sprite, 'showLayer', 'Show');
      spy(hive.SoundEmitter, 'PlaySound');
      const { timer } = hive.components;
      const start = timer.StartTimer.bind(timer);
      vi.spyOn(timer, 'StartTimer').mockImplementation((name, seconds) => {
        trace.push(['StartTimer', seconds]);
        return start(name, seconds);
      });
      if ('asleep' in scenario && scenario.asleep) {
        s.awake.set(false);
        await settle();
        expect(hive.IsAsleep()).toBe(true);
      }
      for (const step of scenario.steps as unknown as Step[]) {
        if (step.random !== undefined) {
          vi.spyOn(Math, 'random').mockReturnValue(step.random);
        }
        if (step.component?.[1] === 'WorkedBy') {
          const [tags] = String(step.component[2]).replace('entity:', '').split(':');
          const worker = testPlayer({ tags: tags.split(',') });
          if (!tags.includes('player')) {
            worker.removeTag('player');
          }
          addComponent(worker, 'health', Health, 100);
          hive.components.workable.WorkedBy(worker, step.component[3]);
        } else if (step.component) {
          hive.components.workable.OnLoad(step.component[2] as object);
        } else if (step.taskAt !== undefined) {
          scheduler.advance(step.taskAt);
        } else if (step.call) {
          hive.OnLoad!(hive, {});
        } else if (step.event && step.event[1].name !== 'hiveregen') {
          // The timer component has already pushed hiveregen's own timerdone.
          hive.PushEvent('timerdone', step.event[1]);
        }
      }
      vi.mocked(Math.random).mockRestore?.();
      expect(trace, scenario.name).toEqual(recordedTrace(operations));
      const summoned = scenario.name === 'work-queen';
      expect([hive.isRemoved, hive.components.workable.CanBeWorked()]).toEqual([summoned, !summoned]);
      // DoSpawnQueen: she faces the player who called her, is after them and emerges.
      expect(queen.ForceFacePoint).toHaveBeenCalledTimes(summoned ? 1 : 0);
      expect(queen.components.combat.SetTarget).toHaveBeenCalledTimes(summoned ? 1 : 0);
      expect(queen.sg.goToState.mock.calls).toEqual(summoned ? [['emerge']] : []);
    } finally {
      s.dispose();
    }
  }
}, 60_000);
