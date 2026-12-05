import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { telebasePrefabs, TELEBASE_ID, TELEBASE_SKINS, TelebaseInstance } from '../src/telebase';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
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
  const definitions = telebasePrefabs({ scheduler, spawnGroundItem: () => undefined });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.telebases);
  const records = () => registry.exportRecords().telebase ?? [];
  const requested = (archive: string) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url]) =>
      String(url).endsWith(`/dst/data/anim/${archive}`),
    );
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    scheduler.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, records, requested, dispose };
}
/** The imported default surface's telebase, as the game's save reader parses it. */
async function importedTelebases(): Promise<EntitySaveRecord[]> {
  const master = JSON.parse(
    await readFile(new URL('../../../public/saves/Cluster_1/Master.json', import.meta.url), 'utf8'),
  );
  master.players = { local: { ...initialWorld.players.local, shardId: master.world.shardId } };
  return deserializeSave(JSON.stringify(master), SAVE_CATALOG).world.entities.telebase! as EntitySaveRecord[];
}
/** The record as re-exported: the registry's generic transform carries the heading savedrotation restored. */
const turned = (record: EntitySaveRecord, degrees: number): EntitySaveRecord => ({
  ...record,
  transform: { ...record.transform, rotationY: THREE.MathUtils.degToRad(degrees) },
});
const loaded = (prefabs: PrefabEntityManager<string, PrefabInstance>, id: string) => {
  const inst = prefabs.get(id);
  if (!(inst instanceof TelebaseInstance)) {
    throw new Error(`${id} did not load as a telebase`);
  }
  return inst;
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported record with the clip, tags, bank and components telebase.lua declares', async () => {
  const telebases = await importedTelebases();
  // savedrotation.lua's 90°; objectspawner's gemsocket GUIDs are not imported.
  expect(telebases).toEqual([
    {
      id: 'dst_03741E1B78B29575_telebase_id_112575',
      transform: { position: [981, 0, 1440], rotationY: 0 },
      components: { savedrotation: { rotation: 90 } },
    },
  ]);
  const { registry, prefabs, definitions, records, requested, dispose } = setup();
  try {
    await registry.restoreAll({ telebase: telebases });
    const inst = loaded(prefabs, telebases[0]!.id);
    // commonfn's AddTag("telebase"), inspectable's constructor tag, then workable's derived HAMMER_workable.
    expect(inst.listTags()).toEqual(['telebase', 'inspectable', 'HAMMER_workable']);
    expect(Object.keys(inst.components)).toEqual([
      'inspectable',
      'workable',
      'hauntable',
      'lootdropper',
      'objectspawner',
      'savedrotation',
    ]);
    expect(inst.components.workable.GetWorkLeft()).toBe(4);
    expect(inst.components.objectspawner.objects).toEqual([]);
    // savedrotation:LoadPostPass's Transform:LoadRotation.
    expect(inst.transform.rotation).toBe(90);
    // PlayAnimation("idle") once, flat on the ground (OnGround) in LAYER_BACKGROUND sort order 3.
    const json = inst.sprite.sprite.value;
    expect(json.clip).toMatchObject({ name: 'idle', loop: false });
    expect(json.queue).toEqual([]);
    expect(json.ground).toEqual({ renderOrder: 0, flat: true });
    expect(definitions.telebase).toMatchObject({
      assets: {
        animationArchive: 'staff_purple_base_ground.zip',
        buildArchives: ['staff_purple_base_ground.zip'],
        bank: 'staff_purple_base_ground',
      },
      minimapIcon: 'telebase.png',
    });
    expect(Object.keys(definitions.telebase.skins!)).toEqual([...TELEBASE_SKINS]);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(requested('staff_purple_base_ground.zip')).toBe(true);
    expect(inst.sprite.currentAnimation).toBe('idle');
    expect(records()).toEqual([turned(telebases[0]!, 90)]);

    // telebase_init_fn: a skinned record swaps the build and keeps the bank.
    const skinned: EntitySaveRecord = {
      id: 'skinned-telebase',
      transform: { position: [4, 0, 4], rotationY: 0 },
      components: {},
      skinname: 'telebase_crystal',
    };
    await registry.restoreAll({ telebase: [skinned] });
    const crystal = loaded(prefabs, skinned.id);
    expect(crystal.skinId).toBe('telebase_crystal');
    await prefabDisplay(crystal.transform.model)!.artLoaded();
    expect(requested('dynamic/telebase_crystal.zip')).toBe(true);
    expect(records().find(record => record.id === skinned.id)).toEqual(skinned);
  } finally {
    dispose();
  }
});

it('rebuilds the declared clip and appearance after tile sleep', async () => {
  const { scene, awake, registry, prefabs, records, dispose } = setup();
  try {
    const saved: EntitySaveRecord = {
      id: 'sleeping-telebase',
      transform: { position: [1, 0, 3], rotationY: 0 },
      components: { savedrotation: { rotation: -45 } },
    };
    await registry.restoreAll({ telebase: [saved] });
    const inst = loaded(prefabs, saved.id);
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
    expect(inst.sprite.currentAnimation).toBe('idle');
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
    expect(inst.sprite.sprite.value.ground).toEqual(before.ground);
    expect(inst.transform.rotation).toBe(-45);
    expect(records()).toEqual([turned(saved, -45)]);
  } finally {
    dispose();
  }
});

it('keeps a c_spawn telebase through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("telebase")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("telebase")', inventory)).ok).toBe(false);
    const spawned = [...first.prefabs.instances(TELEBASE_ID)][0] as TelebaseInstance;
    // savedrotation:OnSave writes a rotation only when it is not 0; workable.savestate is false.
    expect(first.records()[0]!.components).toEqual({});
    spawned.setRotation(135);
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
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.telebase!;
    expect(saved).toEqual(before.telebase);
    expect(saved).toEqual([
      {
        id: spawned.entityId,
        transform: { position: [3, 0, -6], rotationY: THREE.MathUtils.degToRad(135) },
        components: { savedrotation: { rotation: 135 } },
      },
    ]);
    await second.registry.restoreAll({ telebase: saved });
    const reloaded = loaded(second.prefabs, saved[0]!.id);
    expect(reloaded.position.toArray()).toEqual([3, 0, -6]);
    expect(reloaded.transform.rotation).toBe(135);
    expect(reloaded.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
    expect(reloaded.listTags()).toEqual(spawned.listTags());
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
  }
});
