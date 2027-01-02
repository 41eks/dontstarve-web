import type { ItemEntity } from '@dontstarve-web/inventory';
import { testItem } from '../../../tests/fixtures/testInventory';
import { mockItemSpawner, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { TheWorld } from '../src/TheWorld';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { PrefabEntityManager, createEmptyEntity, type PrefabInstance } from '../src/prefabInstance';
import { Placer } from '../../componets/src/placer';
import { addComponent } from '../src/components';
import { WallUpdate } from '../src/update';
import * as sound from '../src/sound';
import type { EntitySaveRecord } from '../src/saveRecord';
import {
  supportPillarPrefabs,
  SUPPORT_PILLAR_DEBRIS_ID,
  SUPPORT_PILLAR_HELPER_ID,
  SUPPORT_PILLAR_ID,
  SupportPillarInstance,
} from '../src/support_pillar';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function setup(playerPosition = new THREE.Vector3(), isCave = true) {
  TheWorld.Reset(isCave ? ['cave'] : []);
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
  const walls = new Set<string>(),
    collapses: unknown[] = [],
    loot: ItemEntity[] = [];
  /** What was spawned, as `<prefab>x<stack size>`. */
  const dropped = () => loot.map(item => `${item.prefab}x${item.components.stackable.stacksize}`);
  const key = ({ x, z }: { x: number; z: number }) => `${x},${z}`;
  vi.spyOn(TheWorld.Pathfinder, 'AddWall').mockImplementation(point => void walls.add(key(point)));
  vi.spyOn(TheWorld.Pathfinder, 'RemoveWall').mockImplementation(point => void walls.delete(key(point)));
  vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() });
  mockWorldFx({ collapse: (size, _position, material) => void collapses.push([size, material]) });
  mockItemSpawner(itemId => {
    loot.push(testItem({ itemId, count: 1 }));
    return loot.at(-1);
  });
  const definitions = supportPillarPrefabs();
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.supportPillars);
  const spawn = (record: EntitySaveRecord) => prefabs.restore(SUPPORT_PILLAR_ID, record) as SupportPillarInstance;
  const records = () => registry.exportRecords().support_pillar ?? [];
  const requested = (archive: string) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url]) =>
      String(url).endsWith(`/dst/data/anim/${archive}`),
    );
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
  };
  return {
    walls,
    collapses,
    loot,
    dropped,
    scene,
    awake,
    prefabs,
    registry,
    definitions,
    spawn,
    records,
    requested,
    dispose,
  };
}
/**
 * Cluster_65's 0000000145 Caves snapshot has four pillars, each `{ reinforced = 5..9, constructionsite = { materials =
 * { rocks = 40 } } }`; this is what scripts/saveconvert/dst-region-prefab.py converts the first to.
 */
const importedRecord = (
  id: string,
  position: [number, number, number],
  rocks = 40,
  reinforced?: number,
): EntitySaveRecord => ({
  id,
  transform: { position, rotationY: 0 },
  components: {
    ...(reinforced === undefined ? {} : { supportPillar: { reinforced } }),
    constructionsite: { materials: { rocks } },
  },
});
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads a saved pillar with the clip, tags, bank and component values MakePillar fn and OnLoad declare', async () => {
  const { walls, collapses, loot, dropped, prefabs, spawn, records, definitions, requested, dispose } = setup();
  try {
    const saved = importedRecord('dst_04E26ADB66396E8D_support_pillar_id_102571', [4, 0, -8], 40, 9);
    const inst = spawn(saved);
    // fn's MakeObstaclePhysics and AddTag, the constructionsite and inspectable tags, then UpdateLevel's quake_blocker.
    expect(inst.listTags()).toEqual([
      'blocker',
      'structure',
      'antlion_sinkhole_blocker',
      'constructionsite',
      'repairconstructionsite',
      '_constructionsite',
      'inspectable',
      'quake_blocker',
      'HAMMER_workable',
    ]);
    // 40 rocks: level 0, suffix "", so OnLoad plays idle once; UpdateLevel disables the full construction site.
    expect([inst._level, inst.suffix, inst.reinforced]).toEqual([0, '', 9]);
    expect(clip(inst)).toMatchObject({ name: 'idle', loop: false });
    expect(inst.transform.facing.peek()).toEqual({ faces: 8, rotation: 0 });
    expect(inst.sprite.sprite.value.billboard).toBe(true);
    expect(definitions.support_pillar).toMatchObject({
      assets: { animationArchive: 'support_pillar.zip', buildArchives: ['support_pillar.zip'], bank: 'support_pillar' },
      physics: { radius: 1.45, height: 6 },
      minimapIcon: 'support_pillar.png',
    });
    const { constructionsite, workable, lootdropper } = inst.components;
    expect([
      constructionsite.GetSlotCount(1),
      constructionsite.IsEnabled(),
      constructionsite.constructionprefab,
    ]).toEqual([40, false, 'construction_repair_container']);
    expect([workable.GetWorkAction(), workable.GetWorkLeft(), workable.tough, lootdropper.y_speed]).toEqual([
      'HAMMER',
      5,
      false,
      4,
    ]);
    expect(Object.keys(inst.components)).toEqual([
      'deployhelper',
      'constructionsite',
      'inspectable',
      'lootdropper',
      'workable',
    ]);
    expect(records()).toEqual([saved]);
    // A part-filled pillar: 15 rocks is level 2, played as idle_2, and its site stays open.
    const partial = spawn(importedRecord('partial', [0, 0, 0], 15));
    expect([
      partial.suffix,
      clip(partial)?.name,
      partial.components.constructionsite.IsEnabled(),
      partial.hasTag('quake_blocker'),
    ]).toEqual(['_2', 'idle_2', true, true]);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(requested('support_pillar.zip')).toBe(true);
    // DoTaskInTime(0, RegisterPathFinding): 4x4 walls around each pillar.
    scheduler.advance(1 / 30);
    expect(walls.size).toBe(32);
    expect([inst.nameoverride, partial.nameoverride]).toEqual(['support_pillar_complete', undefined]);
    // onhit takes a reinforced level first, then one material; a critical hit empties the pillar, which collapses.
    const player = testPlayer();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    inst.components.workable.WorkedBy(player, 1);
    expect([inst.reinforced, constructionsite.GetSlotCount(1), clip(inst).name]).toEqual([8, 40, 'idle_hit']);
    inst.components.workable.WorkedBy(player, 1000);
    expect([inst.reinforced, constructionsite.GetSlotCount(1), inst.suffix, inst.nameoverride]).toEqual([
      0,
      0,
      '_4',
      'support_pillar_broken',
    ]);
    expect([clip(inst).name, inst.components.workable.CanBeWorked(), dropped()]).toEqual([
      'idle_hit_3',
      false,
      ['rocksx1'],
    ]);
    expect([...prefabs.instances(SUPPORT_PILLAR_DEBRIS_ID)].map(fx => clip(fx).name)).toEqual(['hit_debris']);
    // onhammered: the scaffold's cutstone, the materials left and collapse_big; its walls go with it.
    loot.length = 0;
    partial.components.workable.WorkedBy(player, 4);
    partial.components.workable.SetWorkLeft(1);
    partial.components.workable.SetOnWorkCallback(undefined);
    partial.components.workable.WorkedBy(player, 1);
    expect([partial.isRemoved, dropped(), collapses, walls.size]).toEqual([
      true,
      ['cutstonex1', 'rocksx14'],
      [['big', 'rock']],
      16,
    ]);
  } finally {
    dispose();
  }
});

it('rebuilds the declared clip and appearance after tile sleep', async () => {
  const { scene, awake, spawn, records, dispose } = setup();
  try {
    const saved = importedRecord('sleeping-pillar', [1, 0, 3], 40, 7);
    const inst = spawn(saved);
    const model = inst.transform.model;
    await prefabDisplay(model)!.artLoaded();
    const before = inst.sprite.sprite.value;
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
    expect(clip(inst)).toMatchObject({ name: 'idle', loop: false });
    expect(inst.transform.facing.peek()).toEqual({ faces: 8, rotation: 0 });
    expect(inst.sprite.sprite.value.billboard).toBe(true);
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
    expect(records()).toEqual([saved]);
  } finally {
    dispose();
  }
});

it('keeps a c_spawn pillar and an imported one through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("support_pillar")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("support_pillar")', inventory)).ok).toBe(false);
    const spawned = [...first.prefabs.instances(SUPPORT_PILLAR_ID)][0] as SupportPillarInstance;
    // A new pillar holds no material: fn's idle_4, and OnSave / constructionsite:OnSave write nothing.
    expect(clip(spawned)).toMatchObject({ name: 'idle_4', loop: false });
    expect(first.records()[0]!.components).toEqual({});
    const imported = importedRecord('imported-pillar', [5, 0, 1], 40, 5);
    first.spawn(imported);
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
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.support_pillar!;
    expect(saved).toEqual(before.support_pillar);
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({ id: spawned.entityId, transform: { position: [3, 0, -6] } });
    await second.registry.restoreAll({ support_pillar: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof SupportPillarInstance)) {
      throw new Error('The saved pillar did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    // OnLoad with no material: UpdateLevel keeps level 4 and plays idle_4.
    expect([loaded.suffix, clip(loaded)?.name, loaded.hasTag('quake_blocker')]).toEqual(['_4', 'idle_4', false]);
    const reloaded = second.prefabs.get('imported-pillar') as SupportPillarInstance;
    expect([reloaded.reinforced, reloaded.components.constructionsite.GetSlotCount(1), clip(reloaded)?.name]).toEqual([
      5,
      40,
      'idle',
    ]);
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});

it('shows a cave pillar radius from a normal placer, keeps it during placement and removes it when placement ends', async () => {
  const { spawn, records, dispose, awake } = setup();
  const { instance: preview, display } = createEmptyEntity<PrefabInstance>('test_placer');
  try {
    const saved = importedRecord('pillar-with-helper', [4, 0, -8]);
    const inst = spawn(saved);
    const placer = addComponent(preview, 'placer', Placer<PrefabInstance>, {
      TheInput: { GetWorldPosition: () => inst.getPosition() },
      TheCamera: { GetHeading: () => 0 },
    });
    placer.SetBuilder(undefined, { name: 'firepit' }, undefined);
    placer.testfn = () => [false];
    placer.OnUpdate(0);
    const helper = inst.helper!;
    expect(helper.prefab).toBe(SUPPORT_PILLAR_HELPER_ID);
    expect(helper.entityParent).toBe(inst);
    expect(helper.getPosition().toArray()).toEqual(inst.getPosition().toArray());
    expect(helper.persists).toBe(false);
    expect(helper.listTags()).toEqual(['CLASSIFIED', 'NOCLICK', 'placer']);
    expect(helper.sprite.sprite.value).toMatchObject({
      clip: { name: 'idle', loop: false },
      lightOverride: 1,
      tint: { add: [0, 0.2, 0.5] },
      ground: { flat: true },
      background: true,
    });
    expect(records()).toEqual([saved]);
    await prefabDisplay(helper.transform.model)!.artLoaded();

    WallUpdate(0); // NewWallUpdatingEnts joins the update list.
    WallUpdate(0);
    placer.OnUpdate(0); // A new trigger sets delay back to two.
    WallUpdate(0);
    expect(inst.helper).toBe(helper);
    WallUpdate(0);
    expect(helper.isRemoved).toBe(true);
    expect(inst.helper).toBeUndefined();

    placer.OnUpdate(0);
    const nextHelper = inst.helper!;
    awake.set(false);
    await settle();
    expect(nextHelper.isRemoved).toBe(true);
    expect(inst.helper).toBeUndefined();
  } finally {
    preview.remove();
    display.dispose();
    dispose();
  }
});

it('keeps the pillar helper off in the forest', () => {
  const { spawn, dispose } = setup(new THREE.Vector3(), false);
  try {
    const inst = spawn(importedRecord('forest-pillar', [0, 0, 0]));
    inst.components.deployhelper.StartHelper('firepit', inst);
    expect(inst.helper).toBeUndefined();
  } finally {
    dispose();
  }
});
