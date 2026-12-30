import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import { FLOWER_EVIL_ANIMATIONS, FLOWER_EVIL_ID, flowerEvilPrefabs, FlowerEvilInstance } from '../src/flower_evil';
import { FLOWER_EVIL_CONFIG as CONFIG } from '../src/generated/flower_evil.schema';
import { FireFxHost } from '../src/treeFire';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import snapshot from '../../../tools/profile/snapshots/flower_evil.json' with { type: 'json' };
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
    awake = createSignal(true);
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const fire = FireFxHost.create('/dst/data/anim');
  const spawnGroundItem = vi.fn();
  mockItemSpawner(spawnGroundItem);
  const definitions = flowerEvilPrefabs({ fire });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.evilFlowers);
  const spawn = (record: EntitySaveRecord) => prefabs.restore(FLOWER_EVIL_ID, record) as FlowerEvilInstance;
  const records = () => registry.exportRecords().flower_evil ?? [];
  const requested = (archive: string) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url]) =>
      String(url).endsWith(`/dst/data/anim/${archive}`),
    );
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    fire.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, spawnGroundItem, spawn, records, requested, dispose };
}
/** The imported default save's evil flowers, as the game's save reader parses them. */
async function importedFlowers(): Promise<EntitySaveRecord[]> {
  const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
  const json = await readFile(new URL('Master.json', cluster), 'utf8');
  const { session } = JSON.parse(json) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(json, SAVE_CATALOG, player).world.entities.flower_evil! as EntitySaveRecord[];
}
const flower = (anim: string, id = 'flower'): EntitySaveRecord => ({
  id,
  transform: { position: [1, 0, 3], rotationY: 0 },
  components: { variant: { anim } },
});
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
const PICKABLE_FIELDS = {
  picksound: 'dontstarve/wilson/pickup_plants',
  remove_when_picked: true,
  quickpick: true,
  wildfirestarter: true,
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported save records with what flower_evil.lua fn and onload declare', async () => {
  const flowers = await importedFlowers();
  expect(flowers).toHaveLength(36);
  const { spawn, definitions, requested, dispose } = setup();
  try {
    for (const record of flowers) {
      const { anim } = record.components.variant!;
      expect(FLOWER_EVIL_ANIMATIONS).toContain(anim);
      const loaded = spawn(record);
      expect(loaded.animname).toBe(anim);
      expect(clip(loaded)).toMatchObject({ name: anim, loop: false });
    }
    const inst = spawn(flower('f5', 'another-flower'));
    expect(inst.sprite.sprite.value.billboard).toBe(true);
    expect(inst.listTags()).toEqual(expect.arrayContaining(['flower', 'pickable', 'inspectable', 'sanityaura']));
    expect(definitions[FLOWER_EVIL_ID]).toMatchObject({
      assets: { animationArchive: 'flowers_evil.zip', buildArchives: ['flowers_evil.zip'], bank: 'flowers_evil' },
      rayTestOnBB: true,
    });
    const { sanityaura, pickable, burnable, hauntable } = inst.components;
    expect(sanityaura.aura).toBeCloseTo(-100 / 240);
    expect(pickable).toMatchObject({ product: 'petals_evil', regentime: 10, ...PICKABLE_FIELDS });
    expect(burnable.burntime).toBe(CONFIG.burnable.burnTime);
    expect(hauntable.onhaunt!(inst, inst)).toBe(false);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(requested('flowers_evil.zip')).toBe(true);
  } finally {
    dispose();
  }
});

it('rebuilds the drawn clip and appearance after tile sleep', async () => {
  const { scene, awake, spawn, records, dispose } = setup();
  try {
    const saved = flower('f7');
    const inst = spawn(saved);
    const model = inst.transform.model,
      before = inst.sprite.sprite.value;
    await prefabDisplay(model)!.artLoaded();
    awake.set(false);
    await settle();
    expect(inst.status.value).toBe('asleep');
    expect(inst.sprite.loaded).toBe(false);
    expect(model.parent).toBeNull();
    awake.set(true);
    await settle();
    await prefabDisplay(model)!.artLoaded();
    expect(model.parent).toBe(scene);
    expect(inst.sprite.currentAnimation).toBe('f7');
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
    expect(records()).toEqual([saved]);
  } finally {
    dispose();
  }
});

it("changes the picker's sanity as each recorded Lua pick did, and removes the flower", () => {
  const { spawn, spawnGroundItem, dispose } = setup();
  try {
    const picks = snapshot.recordings.filter(({ scenario }) => 'doer' in scenario);
    expect(picks).toHaveLength(3);
    for (const { scenario, operations } of picks) {
      const calls = (target: string) => operations.filter(op => op.target === target && op.kind === 'call');
      const { skills } = scenario.doer as { skills?: string[] };
      const DoDelta = vi.fn(),
        IsActivated = vi.fn((skill: string) => skills!.includes(skill));
      spawnGroundItem.mockClear();
      const inst = spawn(flower('f1', scenario.name));
      const picker = {
        hasTag: () => false,
        components: { sanity: { DoDelta }, ...(skills ? { skilltreeupdater: { IsActivated } } : {}) },
      };
      expect(inst.components.pickable.Pick(picker)).toBe(true);
      expect(DoDelta.mock.calls).toEqual(calls('components.sanity').map(op => op.args));
      expect(IsActivated.mock.calls).toEqual(calls('components.skilltreeupdater').map(op => op.args));
      expect(spawnGroundItem.mock.calls.map(([prefab]) => prefab)).toEqual(['petals_evil']);
      expect(inst.isRemoved).toBe(true);
    }
  } finally {
    dispose();
  }
});

it('leaves ash when it burns out', () => {
  const { spawn, spawnGroundItem, dispose } = setup();
  try {
    const inst = spawn(flower('f2'));
    inst.components.burnable.Ignite();
    scheduler.advance(CONFIG.burnable.burnTime + 0.1);
    expect(inst.isRemoved).toBe(true);
    expect(spawnGroundItem.mock.calls.map(([prefab]) => prefab)).toEqual(['ash']);
  } finally {
    dispose();
  }
});

it('keeps a c_spawn evil flower through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("flower_evil")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("flower_evil")', inventory)).ok).toBe(false);
    const spawned = [...first.prefabs.instances(FLOWER_EVIL_ID)][0] as FlowerEvilInstance;
    expect(FLOWER_EVIL_ANIMATIONS).toContain(spawned.animname);
    expect(first.records()[0]!.components).toEqual({ variant: { anim: spawned.animname } });
    const before = first.registry.exportRecords();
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
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.flower_evil!;
    expect(saved).toEqual(before.flower_evil);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: spawned.entityId, transform: { position: [3, 0, -6] } });
    await second.registry.restoreAll({ flower_evil: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof FlowerEvilInstance)) {
      throw new Error('The saved evil flower did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(clip(loaded)).toMatchObject({ name: spawned.animname, loop: false });
    expect(loaded.components.pickable.canbepicked).toBe(true);
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});
