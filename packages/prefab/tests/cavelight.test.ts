import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { bindWorldContent } from '@dontstarve-web/signals';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import {
  createMemo,
  createSignal,
  type WorldMoonPhase,
  type WorldMoonState,
  type WorldPhase,
} from '@dontstarve-web/signals';
import { cavelightPrefabs, type CavelightInstance } from '../src/cavelight';
import { cavelightmoonPrefabs } from '../src/cavelightmoon';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { WORLD_SCALE } from '../src/tile';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', () => new Promise(() => {}));
});
afterEach(() => vi.unstubAllGlobals());

function setup(phase: WorldPhase, moonphase: WorldMoonPhase = 'new') {
  const cycle = createSignal<WorldPhase>(phase);
  const moon = createSignal<WorldMoonState>({ phase: moonphase, waxing: true });
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => true),
  });
  bindWorldContent({ ...createTestWorldSources(), cycle, moon });
  prefabs.register(cavelightPrefabs());
  prefabs.register(cavelightmoonPrefabs());
  const registry = new EntityRegistry([], prefabs, () => new THREE.Vector3(6, 0, 9));
  registry.registerPrefabs(PREFAB_DEFINITIONS.cavelights);
  registry.registerPrefabs(PREFAB_DEFINITIONS.cavelightmoons);
  return {
    cycle,
    moon,
    registry,
    spawn: (id: string) => prefabs.spawn(id, new THREE.Vector3()) as CavelightInstance,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
    },
  };
}
const flush = () => Promise.resolve();
/** Frame by frame: the fade counts its own 1/30 second steps. */
function run(seconds: number) {
  for (let frame = 0; frame < seconds * 30; frame++) {
    scheduler.advance(1 / 30);
  }
}

it('fades cavelight.lua light with the cave phase, and puts it out for the night', async () => {
  const world = setup('day');
  try {
    const inst = world.spawn('cavelight_small');
    run(0.1);
    expect(inst.listTags()).toEqual(['NOCLICK', 'FX', 'daylight', 'sinkhole', 'batdestination']);
    expect(inst.light.peek()).toMatchObject({ radius: 2.5 * WORLD_SCALE, intensity: 0.85, falloff: 0.3 });
    world.cycle.set('dusk');
    await flush();
    run(2);
    // Half of dusk's four seconds.
    expect(inst.light.peek()!.intensity).toBeCloseTo(0.725, 1);
    run(2.1);
    expect(inst.light.peek()).toMatchObject({ intensity: 0.6, falloff: 0.6 });
    expect(inst._lighttask).toBeUndefined();
    world.cycle.set('night');
    await flush();
    run(6.1);
    expect(inst.light.peek()).toBeUndefined();
    expect(inst.IsVisible()).toBe(false);
  } finally {
    world.dispose();
  }
});

it('lights both shafts on a full moon, and cavelightmoon.lua narrow ones only after the day', async () => {
  const world = setup('night', 'full');
  try {
    const sun = world.spawn('cavelight');
    const moon = world.spawn('cavelightmoon');
    const tiny = world.spawn('cavelightmoon_tiny');
    run(0.1);
    expect(sun.light.peek()).toMatchObject({ radius: 5 * WORLD_SCALE, intensity: 0.6 });
    expect(moon.light.peek()!.radius).toBeCloseTo(6 * 0.7 * WORLD_SCALE);
    expect(tiny.light.peek()!.radius).toBeCloseTo(6 * 0.2 * WORLD_SCALE);
    world.cycle.set('day');
    await flush();
    run(6.1);
    expect(moon.light.peek()!.intensity).toBeCloseTo(0.2);
    expect(tiny.light.peek()).toBeUndefined();
  } finally {
    world.dispose();
  }
});

it('spawns every shaft with c_spawn, refuses c_give, and saves its place alone', async () => {
  const world = setup('day');
  const inventory = createPickupInventory();
  try {
    const ids = [...PREFAB_DEFINITIONS.cavelights.prefabIds, ...PREFAB_DEFINITIONS.cavelightmoons.prefabIds];
    expect(ids).toHaveLength(7);
    for (const id of ids) {
      expect(
        (await executeDebugCommand(`c_spawn("${id}")`, inventory, prefab => world.registry.spawn(prefab))).ok,
      ).toBe(true);
    }
    expect((await executeDebugCommand('c_give("cavelight")', inventory)).ok).toBe(false);
    const entities = world.registry.exportRecords();
    const save = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities,
        inventory: inventory.exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
    const loaded = deserializeSave(save, SAVE_CATALOG).world.entities;
    for (const id of ids) {
      expect(loaded[id]).toEqual([expect.objectContaining({ components: {} })]);
      expect(loaded[id]![0]!.transform.position).toEqual([6, 0, 9]);
    }
  } finally {
    world.dispose();
    inventory.dispose();
  }
});
