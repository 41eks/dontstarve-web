import { PrefabDisplayGroup } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { RESURRECTIONSTONE_ID, resurrectionStonePrefabs, ResurrectionStoneInstance } from '../src/resurrectionstone';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function setup(playerPosition = new THREE.Vector3()) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const scene = new THREE.Scene(),
    scheduler = new GameTimeScheduler(),
    awake = createSignal(true);
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
    scheduler,
  });
  const worldEvents = { emit: vi.fn() };
  const spawnGroundItem = vi.fn(() => undefined);
  prefabs.register(resurrectionStonePrefabs({ scheduler, worldEvents, spawnGroundItem }));
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.resurrectionStones);
  const spawn = (record: import('../src/saveRecord').EntitySaveRecord) =>
    prefabs.restore(RESURRECTIONSTONE_ID, record) as ResurrectionStoneInstance;
  const records = () => registry.exportRecords().resurrectionstone ?? [];
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    scheduler.dispose();
  };
  return { scene, awake, prefabs, registry, spawn, records, scheduler, worldEvents, spawnGroundItem, dispose };
}
/** The default save's touch stones, as the game's save reader parses them. */
async function importedStones(side: 'Master' | 'Caves'): Promise<import('../src/saveRecord').EntitySaveRecord[]> {
  const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
  const json = await readFile(new URL(`${side}.json`, cluster), 'utf8');
  const { session } = JSON.parse(json) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(json, SAVE_CATALOG, player).world.entities.resurrectionstone!;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported stones with their ids, cooldown and components', async () => {
  const master = await importedStones('Master');
  const caves = await importedStones('Caves');
  expect(master).toHaveLength(2);
  expect(caves).toHaveLength(2);
  expect(master.map(record => record.components.touchstoneid)).toEqual([1, 2]);
  const { spawn, scheduler, dispose } = setup();
  try {
    const inst = spawn(master[0]!);
    expect(inst.GetTouchStoneID()).toBe(1);
    expect(inst.components.cooldown.IsCharged()).toBe(true);
    expect(inst.components.lootdropper.loot).toEqual(['rocks', 'rocks', 'marble', 'nightmarefuel', 'marble']);
    expect(inst.components.inspectable).toBeDefined();
    expect(inst.components.hauntable).toBeDefined();
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'idle_activate', loop: false });
    scheduler.advance(0);
    // The id was loaded, so OnInit does not allocate another.
    expect(inst.GetTouchStoneID()).toBe(1);
  } finally {
    dispose();
  }
});

it('charges, re-arms and restores the hauntable', () => {
  const { spawn, scheduler, dispose } = setup();
  try {
    const inst = spawn({ id: 'stone', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    scheduler.advance(0);
    const id = inst.GetTouchStoneID();
    expect(id).toBeGreaterThan(0);
    expect(inst.components.cooldown.IsCharged()).toBe(true);
    inst.components.cooldown.StartCharging();
    expect(inst.components.cooldown.IsCharged()).toBe(false);
    expect(inst.sprite.currentAnimation).toBe('idle_off');
    expect(inst.components.hauntable).toBeUndefined();
    scheduler.advance(20);
    expect(inst.components.cooldown.IsCharged()).toBe(true);
    expect(inst.sprite.currentAnimation).toBe('idle_activate');
    // The activate clip queues idle_activate; its animover gives the charged stone its hauntable back.
    scheduler.advance(30);
    inst.PushEvent('animover');
    expect(inst.components.hauntable).toBeDefined();
  } finally {
    dispose();
  }
});

it('starts a resurrection on haunt and repairs it after the timeout', () => {
  const { spawn, scheduler, dispose } = setup();
  try {
    const inst = spawn({ id: 'stone', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    scheduler.advance(0);
    const haunter = { CanUseTouchStone: () => true, hasTag: () => false };
    inst.components.hauntable!.DoHaunt(haunter);
    // The pushed idle_broken settles at once without a logical playback clock.
    expect(['resurrect', 'idle_broken']).toContain(inst.sprite.currentAnimation);
    expect(inst._task).toBeDefined();
    scheduler.advance(10);
    expect(inst._task).toBeUndefined();
    expect(['repair', 'idle_activate']).toContain(inst.sprite.currentAnimation);
  } finally {
    dispose();
  }
});

it('keeps a c_spawn stone through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("resurrectionstone")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("resurrectionstone")', inventory)).ok).toBe(false);
    first.scheduler.advance(0);
    const before = first.registry.exportRecords();
    expect(before.resurrectionstone).toHaveLength(1);
    expect(before.resurrectionstone![0]!.components).toMatchObject({
      touchstoneid: expect.any(Number),
      cooldown: { charged: true },
    });
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.resurrectionstone!;
    expect(saved).toEqual(before.resurrectionstone);
    await second.registry.restoreAll({ resurrectionstone: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof ResurrectionStoneInstance)) {
      throw new Error('The saved touch stone did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(loaded.components.cooldown.IsCharged()).toBe(true);
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});
