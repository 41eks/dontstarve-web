import * as CANNON from 'cannon-es';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay, SpriteState } from '@dontstarve-web/display';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import { WORLD_SCALE } from '@dontstarve-web/animation/units';
import {
  BEEQUEENHIVE_ID,
  BEEQUEENHIVEGROWN_ID,
  beeQueenHivePrefabs,
  type BeeQueenHiveBaseInstance,
  type BeeQueenHiveInstance,
} from '../src/beequeenhivegrown';
import { BEEQUEENHIVE_CONFIG as CONFIG } from '../src/generated/beequeenhive.schema';
import { BEEQUEENHIVEGROWN_CONFIG } from '../src/generated/beequeenhivegrown.schema';
import { addComponent } from '../src/components';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { COLLISION } from '../../componets/src/physicsState';
import { Health } from '../../componets/src/health';
import { STRINGS } from '../../componets/src/stringutil';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import snapshot from '../../../tools/profile/snapshots/beequeenhive.json' with { type: 'json' };
import { mockWorldFx, mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';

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

type Spawned = (prefab: string, entity: PrefabInstance) => void;

function setup(spawned: Spawned = () => {}) {
  const scene = new THREE.Scene();
  const awake = createSignal(true);
  const physics = new CANNON.World();
  const displays = new PrefabDisplayGroup(scene);
  const inventory = createInventoryStore([]);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
    physics,
  });
  /** The queen DoSpawnQueen calls: an entity that can be tracked and removed. */
  const makeQueen = () => {
    const queen = new PrefabInstance('beequeen', new SpriteState({ name: 'idle_loop' }));
    queen.entityId = 'queen';
    return Object.assign(queen, {
      ForceFacePoint: vi.fn(),
      sg: { goToState: vi.fn(), isListeningForEvent: () => false },
      components: { combat: { SetTarget: vi.fn() } },
    }) as unknown as PrefabInstance;
  };
  const spawnPrefab = (prefab: string, position: { x: number; y: number; z: number }) => {
    const entity =
      prefab === 'beequeen'
        ? makeQueen()
        : prefabs.spawn(prefab, new THREE.Vector3(position.x, position.y, position.z));
    spawned(prefab, entity);
    return entity;
  };
  mockSpawnPrefab(spawnPrefab);
  mockWorldFx({});
  prefabs.register(beeQueenHivePrefabs({}));
  const registry = new EntityRegistry([], prefabs, () => new THREE.Vector3(2, 0, 3));
  registry.registerPrefabs(PREFAB_DEFINITIONS.beeQueenHives);
  registry.registerPrefabs(PREFAB_DEFINITIONS.beeQueenHiveBases);
  const all = <T extends PrefabInstance>(prefab: string) =>
    prefabs
      .exportRecords()
      .filter(({ record }) => prefabs.get(record.id)?.prefab === prefab)
      .map(({ record }) => prefabs.get(record.id) as T);
  return {
    scene,
    awake,
    physics,
    displays,
    prefabs,
    registry,
    inventory,
    spawnPrefab,
    base: () => all<BeeQueenHiveBaseInstance>(BEEQUEENHIVE_ID)[0],
    hives: () => all<BeeQueenHiveInstance>(BEEQUEENHIVEGROWN_ID),
    command: (text: string) => executeDebugCommand(text, inventory, id => registry.spawn(id)),
    save: async () => {
      let json = '';
      const result = await executeDebugCommand('c_save()', inventory, undefined, () => {
        json = serializeSave(
          deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
          {
            entities: registry.exportRecords(),
            inventory: inventory.exportSaved(),
            elapsedSeconds: scheduler.now,
            playerTransform: { position: [0, 0, 0], rotationY: 0 },
          },
          SAVE_CATALOG,
        );
      });
      expect(result.ok).toBe(true);
      return deserializeSave(json, SAVE_CATALOG).world.entities;
    },
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      inventory.dispose();
    },
  };
}

const layer = (inst: PrefabInstance) =>
  [0, 1, 2, 3].filter(
    level =>
      !(inst.sprite.sprite.value.appearance.get(`layer:honey${level}`) as { hidden?: boolean } | undefined)?.hidden,
  );
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;

it('grows a hive out of the hole c_spawn makes, and saves and reloads the two as one', async () => {
  const s = setup();
  let entities;
  try {
    expect((await s.command(`c_spawn("${BEEQUEENHIVE_ID}")`)).ok).toBe(true);
    expect((await s.command(`c_give("${BEEQUEENHIVE_ID}")`)).ok).toBe(false);
    const base = s.base();
    await prefabDisplay(base.transform.model)!.artLoaded();
    expect(fetched.mock.calls.flat()).toContain('/dst/data/anim/bee_queen_hive.zip');
    expect(base.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'inspectable']));
    expect(clip(base)).toMatchObject({ name: 'hole_idle', loop: false });
    expect(base.sprite.sprite.value).toMatchObject({ background: true, meshOrder: -0.5 });
    expect([layer(base), base.minimap.icon]).toEqual([[0], 'beequeenhive.png']);

    // The first growth, on the game clock: 10 s, then three clips.
    scheduler.advance(CONFIG.growth.first);
    const [hive] = s.hives();
    expect(base.IsVisible()).toBe(false);
    expect(base.physics.IsActive()).toBe(false);
    expect(hive.components.workable.CanBeWorked()).toBe(false);
    const { grow_hole_to_small, grow_small_to_medium, grow_medium_to_large } = CONFIG.clipSeconds;
    scheduler.advance(grow_hole_to_small + 0.01);
    expect(clip(hive)?.name).toBe('grow_small_to_medium');
    scheduler.advance(grow_small_to_medium + grow_medium_to_large + 0.02);
    expect(clip(hive)?.name).toBe('large');
    expect(layer(hive)).toEqual([3]);
    expect(hive.components.workable.CanBeWorked()).toBe(true);
    entities = await s.save();
    expect(entities.beequeenhive[0].components).toEqual({
      entitytracker: { entities: [{ name: 'hive', GUID: hive.entityId }] },
    });
  } finally {
    s.dispose();
  }

  const restored = setup();
  try {
    await restored.registry.restoreAll({
      beequeenhive: entities.beequeenhive,
      beequeenhivegrown: entities.beequeenhivegrown,
    });
    const base = restored.base();
    const [hive] = restored.hives();
    expect([base.entityId, hive.entityId]).toEqual([entities.beequeenhive[0].id, entities.beequeenhivegrown[0].id]);
    expect([base.position.toArray(), hive.position.toArray()]).toEqual([
      [2, 0, 3],
      [2, 0, 3],
    ]);
    expect(hive.hivebase).toBe(base);
    expect([base.IsVisible(), base.physics.IsActive()]).toEqual([false, false]);
    scheduler.advance(CONFIG.growth.first + 1);
    expect(restored.hives()).toHaveLength(1);

    // The hive goes: the hole is back, and grows a small one with one work left.
    hive.remove();
    expect([base.IsVisible(), base.physics.IsActive()]).toEqual([true, true]);
    scheduler.advance(CONFIG.growth.short);
    expect(restored.hives()[0].components.workable.workleft.value).toBe(1);
  } finally {
    restored.dispose();
  }
});

it('takes three timed growths once its queen was killed, and keeps each stage over a save and a sleep', async () => {
  const s = setup();
  let entities;
  try {
    const base = s.spawnPrefab(BEEQUEENHIVE_ID, new THREE.Vector3(2, 0, 3)) as BeeQueenHiveBaseInstance;
    await prefabDisplay(base.transform.model)!.artLoaded();
    const queen = s.spawnPrefab('beequeen', base.position);
    base.components.entitytracker.TrackEntity('queen', queen);
    base.OnLoadPostPass!(base, undefined as never, {});
    base.queenkilled = true;
    queen.remove();
    expect(base.queenkilled).toBe(false);
    s.awake.set(false);
    await settle();
    scheduler.advance(2 * CONFIG.growth.interval);
    expect(clip(base)?.name).toBe('medium');
    s.awake.set(true);
    await settle();
    expect(base.transform.model.parent).toBe(s.scene);
    expect(base.sprite.currentAnimation).toBe('medium');
    expect(base.sprite.sprite.value.background).toBeUndefined();
    expect(layer(base)).toEqual([2]);
    entities = await s.save();
    expect(entities.beequeenhive[0].components).toEqual({
      timer: { timers: { hivegrowth: expect.objectContaining({ timeleft: CONFIG.growth.interval }) } },
    });
  } finally {
    s.dispose();
  }
  const restored = setup();
  try {
    await restored.registry.restoreAll({ beequeenhive: entities.beequeenhive });
    const base = restored.base();
    expect([clip(base)?.name, layer(base), base.components.inspectable.getstatus?.()]).toEqual([
      'medium',
      [2],
      'GROWING',
    ]);
    scheduler.advance(CONFIG.growth.interval);
    expect(clip(restored.hives()[0])?.name).toBe('grow_medium_to_large');
  } finally {
    restored.dispose();
  }
});

// What stands in for the unported PushPhysRad (Lua 23-71).
it('pushes a character out of a hive that grows over it', () => {
  const s = setup();
  try {
    s.spawnPrefab(BEEQUEENHIVE_ID, new THREE.Vector3());
    const body = new CANNON.Body({
      mass: 75,
      linearDamping: 0.5,
      collisionFilterGroup: COLLISION.CHARACTERS,
      collisionFilterMask: COLLISION.OBSTACLES,
    });
    body.addShape(new CANNON.Sphere(0.5 * WORLD_SCALE));
    body.position.set(1.4 * WORLD_SCALE, 0.5 * WORLD_SCALE, 0);
    s.physics.addBody(body);
    scheduler.advance(CONFIG.growth.first);
    for (let i = 0; i < 90; i++) {
      scheduler.advance(1 / 30);
      s.physics.step(1 / 60);
    }
    expect(Math.hypot(body.position.x, body.position.z)).toBeGreaterThan(CONFIG.radii.large * WORLD_SCALE);
  } finally {
    s.dispose();
  }
});

type Entry = [who: string, name: string, ...args: unknown[]];
interface Step {
  on?: string;
  event?: [name: string, data?: { name: string }];
  call?: [name: string, data?: { queenkilled?: true }];
  component?: [name: string, method: string, worker: string, numworks: number];
  random?: number;
  taskAt?: unknown;
  save?: boolean;
  returns?: unknown;
  fixture?: string;
}
type Recording = (typeof snapshot.recordings)[number];
const LAYER_BACKGROUND = (
  snapshot.recordings[0].operations.find(op => op.name === 'SetLayer')!.args as unknown[]
)[0] as number;
const round = (value: unknown) => (typeof value === 'number' ? Number(value.toFixed(5)) : value);

/** What the base, each hive and what they spawn did in the original Lua, after construction. */
function recordedTrace({ operations }: Recording): Entry[] {
  const trace: Entry[] = [];
  const names = new Map<number, string>([[1, 'base']]);
  const from = operations.findIndex(op => op.kind === 'write' && op.name === 'OnSave') + 1;
  for (const { kind, target, name, args, entity } of operations.slice(from)) {
    const values = args as unknown[];
    if (target === 'global' && name === 'SpawnPrefab' && !String(values[0]).startsWith('honey')) {
      const spawned = (values[1] as { entity: number }).entity;
      names.set(spawned, `${values[0]}${[...names.values()].length}`);
      trace.push([names.get(spawned)!, 'SpawnPrefab']);
      continue;
    }
    const who = names.get(entity);
    if (who === undefined) {
      continue;
    }
    if (kind === 'return') {
      if (name === 'OnSave') {
        trace.push([who, 'OnSave', (values[0] as { queenkilled?: true }).queenkilled]);
      }
    } else if (kind !== 'call') {
      continue;
    } else if (name === 'SetLayer') {
      trace.push([who, 'SetLayer', values[0] === LAYER_BACKGROUND ? 'background' : 'world']);
    } else if (
      ['PlayAnimation', 'PushAnimation', 'PlaySound', 'SetCapsule', 'SetActive', 'SetEnabled', 'Remove'].includes(
        name,
      ) ||
      ((name === 'Show' || name === 'Hide') && target === 'inst') ||
      (name === 'Show' && target === 'AnimState')
    ) {
      trace.push([who, name, ...values.map(round)]);
    } else if (name === 'DoTaskInTime') {
      const callback = (values[1] as { name?: string }).name;
      if (callback === 'OnTimerDone' || callback === 'OnHoneyTask') {
        trace.push([who, callback, round(values[0])]);
      }
    }
  }
  return trace;
}

const REPLAYED = snapshot.recordings.filter(({ scenario }) => !['client', 'master'].includes(scenario.name));

it('covers every recorded growth, removal and load', () => expect(REPLAYED).toHaveLength(19));

it.each(REPLAYED.map(recording => [recording.scenario.name, recording] as const))(
  'does in %s what the recorded Lua did',
  async (_name, recording) => {
    const scenario = recording.scenario as unknown as { asleep?: boolean; steps: Step[] };
    const trace: Entry[] = [];
    const names = new Map<string, PrefabInstance>();
    const spy = (target: object, method: string, who: string, name = method, map = (args: unknown[]) => args) => {
      const host = target as Record<string, (...args: unknown[]) => unknown>;
      const original = host[method];
      vi.spyOn(host, method).mockImplementation((...args) => {
        trace.push([who, name, ...map(args).map(round)]);
        return original.apply(target, args);
      });
    };
    const watch = (who: string, entity: BeeQueenHiveBaseInstance | BeeQueenHiveInstance) => {
      spy(entity.AnimState, 'PlayAnimation', who);
      spy(entity.AnimState, 'PushAnimation', who);
      spy(entity.SoundEmitter, 'PlaySound', who);
      spy(entity.physics, 'SetCapsule', who);
      spy(entity.sprite, 'showLayer', who, 'Show');
      spy(entity.components.timer, 'StartTimer', who, 'OnTimerDone', args => [args[1]]);
      const inst = entity as PrefabInstance;
      const task = inst.DoTaskInTime.bind(inst);
      vi.spyOn(inst, 'DoTaskInTime').mockImplementation((seconds: number, fn: Parameters<typeof task>[1]) => {
        // A hit's own wait for the queen is no honey task.
        if (seconds !== BEEQUEENHIVEGROWN_CONFIG.hitSeconds) {
          trace.push([who, 'OnHoneyTask', round(seconds)]);
        }
        return task(seconds, fn);
      });
    };
    let count = 1;
    const s = setup((prefab, entity) => {
      if (prefab === BEEQUEENHIVE_ID) {
        return;
      }
      const who = `${prefab}${count++}`;
      names.set(prefab, entity);
      trace.push([who, 'SpawnPrefab']);
      spy(entity, 'remove', who, 'Remove');
      if (prefab === BEEQUEENHIVEGROWN_ID) {
        watch(who, entity as BeeQueenHiveInstance);
      }
    });
    try {
      const base = s.spawnPrefab(BEEQUEENHIVE_ID, new THREE.Vector3()) as BeeQueenHiveBaseInstance;
      if (scenario.asleep) {
        s.awake.set(false);
        await settle();
        expect(base.IsAsleep()).toBe(true);
      }
      watch('base', base);
      spy(base.sprite, 'setLayer', 'base', 'SetLayer');
      spy(base.physics, 'SetActive', 'base');
      spy(base.minimap, 'SetEnabled', 'base');
      spy(base, 'Show', 'base');
      spy(base, 'Hide', 'base');
      for (const step of scenario.steps) {
        const on = step.on === undefined ? base : names.get(step.on)!;
        if (step.event) {
          on.PushEvent(step.event[0] as 'timerdone', step.event[1] as { name: string });
        } else if (step.component) {
          vi.spyOn(Math, 'random').mockReturnValue(step.random!);
          const worker = testPlayer({ tags: ['player'] });
          addComponent(worker, 'health', Health, 100);
          (on as BeeQueenHiveInstance).components.workable.WorkedBy(worker, step.component[3]);
          vi.mocked(Math.random).mockRestore();
        } else if (step.taskAt === 0.8) {
          // DoSpawnQueen, once large_hit has played.
          scheduler.advance(BEEQUEENHIVEGROWN_CONFIG.hitSeconds);
        } else if (step.save) {
          const data: { queenkilled?: true } = {};
          base.OnSave!(base, data);
          trace.push(['base', 'OnSave', data.queenkilled]);
        } else if (step.returns) {
          expect(base.components.inspectable.getstatus?.()).toBe('GROWING');
        } else if (step.call?.[0] === 'displaynamefn') {
          expect(base.displaynamefn(base)).toBe(STRINGS.NAMES.BEEQUEENHIVEGROWING);
        } else if (step.call?.[0] === 'Remove') {
          on.remove();
        } else if (step.call?.[0] === 'OnLoad') {
          base.OnLoad!(base, step.call[1] ?? {});
        } else if (step.call) {
          base.OnLoadPostPass!(base, undefined as never, {});
        } else if (step.fixture?.includes('queenkilled')) {
          base.queenkilled = true;
        } else if (step.fixture?.includes('TrackEntity')) {
          const [, name, prefab] = step.fixture.match(/TrackEntity\("(\w+)", SpawnPrefab\("(\w+)"\)/)!;
          base.components.entitytracker.TrackEntity(name, s.spawnPrefab(prefab, base.position));
        } else if (step.fixture) {
          for (const [, name, seconds] of step.fixture.matchAll(/StartTimer\("(\w+)", (\d+)\)/g)) {
            base.components.timer.StartTimer(name, Number(seconds));
          }
        }
      }
      expect(trace).toEqual(recordedTrace(recording));
      for (const hive of s.hives()) {
        // SetWorkable, as workable.lua's own tag tells it.
        const id = recording.operations.findLast(
          op => op.name === 'SpawnPrefab' && (op.args as unknown[])[0] === BEEQUEENHIVEGROWN_ID,
        )!;
        const entity = ((id.args as unknown[])[1] as { entity: number }).entity;
        const tag = recording.operations.findLast(
          op => op.entity === entity && (op.args as unknown[] | undefined)?.[0] === 'HAMMER_workable',
        )!;
        expect(hive.components.workable.CanBeWorked()).toBe(tag.name === 'AddTag');
      }
    } finally {
      s.dispose();
    }
  },
);
