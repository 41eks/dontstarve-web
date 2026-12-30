import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import * as THREE from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import { DAYWALKER_PILLAR_ID, daywalkerPillarPrefabs, DaywalkerPillarInstance } from '../src/daywalker_pillar';
import type { SpawnGroundItem } from '../src/groundPrefab';
import { placeEntity } from './mapEntitiesFixture';
import { entityOf } from '../../../tests/fixtures/entityFixture';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function setup() {
  vi.stubGlobal('window', new EventTarget());
  const awake = createSignal(true);
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const spawnGroundItem = vi.fn<SpawnGroundItem>();
  mockSpawnPrefab(() => undefined);
  prefabs.register(
    daywalkerPillarPrefabs({
      spawnGroundItem,
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => new THREE.Vector3());
  registry.registerPrefabs(PREFAB_DEFINITIONS.daywalkerPillars);
  return {
    prefabs,
    registry,
    spawnGroundItem,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
    },
  };
}
async function importedPillars(): Promise<import('../src/saveRecord').EntitySaveRecord[]> {
  const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
  const json = await readFile(new URL('Caves.json', cluster), 'utf8');
  const { session } = JSON.parse(json) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(json, SAVE_CATALOG, player).world.entities.daywalker_pillar!;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('imports the three cave pillars, whose unresolved prisoner removes them in the load post pass', async () => {
  const saved = await importedPillars();
  expect(saved).toHaveLength(3);
  // The entitytracker links are validated and dropped: the Daywalker they name is not ported.
  expect(saved[0]!.components).toMatchObject({ workable: { maxwork: -1, workleft: 10 } });
  const s = setup();
  try {
    await s.registry.restoreAll({ daywalker_pillar: saved });
    await settle();
    // The Daywalker is not imported, so OnLoadPostPass removes each pillar.
    expect([...s.prefabs.instances(DAYWALKER_PILLAR_ID)]).toHaveLength(0);
  } finally {
    s.dispose();
  }
});

it('moves BLOCKERS_RADIUS_CLEAR away from a blocker within that distance', () => {
  const s = setup();
  try {
    const crowded = s.prefabs.spawn(DAYWALKER_PILLAR_ID, new THREE.Vector3());
    placeEntity(s.prefabs, new THREE.Vector3(dstUnitsToWorld(-2.9), 0, 0), ['blocker']);
    const clear = s.prefabs.spawn(DAYWALKER_PILLAR_ID, new THREE.Vector3(300, 0, 0));
    placeEntity(s.prefabs, new THREE.Vector3(300 - dstUnitsToWorld(3.1), 0, 0), ['blocker']);
    scheduler.advance(1);
    expect(crowded.position.x).toBeCloseTo(dstUnitsToWorld(3), 2);
    expect(clear.position.x).toBe(300);
  } finally {
    s.dispose();
  }
});

it('works down its three levels, drops marble and falls when finished', () => {
  const s = setup();
  const sinkhole = entityOf(new THREE.Group(), 'daywalker_sinkhole');
  try {
    const inst = s.prefabs.spawn(DAYWALKER_PILLAR_ID, new THREE.Vector3()) as DaywalkerPillarInstance;
    scheduler.advance(1);
    expect(inst.listTags()).toEqual(expect.arrayContaining(['daywalker_pillar', 'event_trigger', 'regrowth_blocker']));
    expect(inst.minimap.icon).toBe('daywalker_pillar.png');
    expect(inst.minimap.priority).toBe(4);
    expect(inst.level).toBe('full');
    expect(inst.components.workable.GetWorkLeft()).toBe(10);
    // workleft 10 -> 7 -> 4 -> 1 crosses the med / low / lowest thresholds.
    inst.components.workable.WorkedBy({}, 3);
    expect(inst.level).toBe('med');
    inst.components.workable.WorkedBy({}, 3);
    expect(inst.level).toBe('low');
    inst.components.workable.WorkedBy({}, 3);
    expect(inst.level).toBe('lowest');
    expect(s.spawnGroundItem.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(s.spawnGroundItem.mock.calls.every(([definition]) => definition.itemId === 'marble')).toBe(true);
    // The Daywalker in sinkhole form is not clamped by OnWorked, so the finish callback runs.
    expect(inst.components.workable.WorkedBy(sinkhole, 1)).toBe(true);
    expect(inst.sprite.currentAnimation).toBe('pillar_fall');
    expect(inst.persists).toBe(false);
  } finally {
    sinkhole.remove();
    s.dispose();
  }
});
