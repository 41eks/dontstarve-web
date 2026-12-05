import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { TRAP_STARFISH_CONFIG as CONFIG } from '../src/generated/trap_starfish.schema';
import { trapStarfishPrefabs, TRAP_STARFISH_ID, TrapStarfishInstance } from '../src/trap_starfish';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { inventorySlotAddress } from '@dontstarve-web/inventory';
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
  const definitions = trapStarfishPrefabs({ scheduler, spawnGroundItem: () => undefined });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.trapStarfish);
  const records = () => registry.exportRecords().trap_starfish ?? [];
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
  return { scene, scheduler, awake, prefabs, registry, definitions, records, requested, dispose };
}
/** The imported default surface's starfish traps, as the game's save reader parses them. */
async function importedTraps(): Promise<EntitySaveRecord[]> {
  const master = JSON.parse(
    await readFile(new URL('../../../public/saves/Cluster_1/Master.json', import.meta.url), 'utf8'),
  );
  master.players = { local: { ...initialWorld.players.local, shardId: master.world.shardId } };
  return deserializeSave(JSON.stringify(master), SAVE_CATALOG).world.entities.trap_starfish! as EntitySaveRecord[];
}
const loaded = (prefabs: PrefabEntityManager<string, PrefabInstance>, id: string) => {
  const inst = prefabs.get(id);
  if (!(inst instanceof TrapStarfishInstance)) {
    throw new Error(`${id} did not load as a trap_starfish`);
  }
  return inst;
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads armed and sprung imported traps with the clips, tags, bank and reset task trap_starfish.lua declares', async () => {
  const traps = await importedTraps();
  expect(traps).toHaveLength(7);
  const sprungRecord = traps.find(record => record.components.mine)!,
    armedRecord = traps.find(record => !record.components.mine)!;
  expect(sprungRecord.components).toEqual({ mine: { sprung: true }, reset_task_time_remaining: expect.any(Number) });
  const remaining = sprungRecord.components.reset_task_time_remaining!;
  const { registry, prefabs, scheduler, definitions, records, requested, dispose } = setup();
  try {
    await registry.restoreAll({ trap_starfish: [armedRecord, sprungRecord] });
    const armed = loaded(prefabs, armedRecord.id),
      sprung = loaded(prefabs, sprungRecord.id);
    // The fn's AddTag order, inspectable's tag, mine:SetReusable's tag, then the derived workable and mine tags.
    expect(armed.listTags()).toEqual([
      'trap',
      'trapdamage',
      'birdblocker',
      'wet',
      'inspectable',
      'mine_not_reusable',
      'DIG_workable',
      'mineactive',
    ]);
    expect(Object.keys(armed.components)).toEqual(['inspectable', 'lootdropper', 'workable', 'hauntable', 'mine']);
    expect(armed.components.mine.testTimer.value.status).toBe('scheduled');
    expect(armed.components.inspectable.getstatus?.(armed)).toBeUndefined();
    expect(armed.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(armed.animstate.animation.value).toMatchObject({ name: 'idle', loop: true });
    expect(definitions.trap_starfish).toMatchObject({
      assets: { animationArchive: 'star_trap.zip', buildArchives: ['star_trap.zip'], bank: 'star_trap' },
      minimapIcon: 'star_trap.png',
    });

    // mine:OnLoad's Spring: trap_idle looping and no tests; on_load restarts the reset task with the saved time.
    expect(sprung.listTags()).toContain('minesprung');
    expect(sprung.listTags()).not.toContain('mineactive');
    expect(sprung.components.mine.testTimer.value.status).toBe('stopped');
    expect(sprung.components.inspectable.getstatus?.(sprung)).toBe('CLOSED');
    expect(sprung.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.trap_idle.name, loop: true });
    expect(sprung._reset_task_end_time).toBeCloseTo(sprung.GetTime() + remaining);
    await prefabDisplay(sprung.transform.model)!.artLoaded();
    expect(requested('star_trap.zip')).toBe(true);
    expect(records()).toEqual([
      armedRecord,
      { ...sprungRecord, components: { mine: { sprung: true }, reset_task_time_remaining: remaining } },
    ]);

    // The reset task: on_reset plays reset, then the looping idle, and the mine tests again.
    scheduler.advance(remaining + 0.01);
    expect(sprung.listTags()).toContain('mineactive');
    expect(sprung.components.mine.testTimer.value.status).toBe('scheduled');
    expect(sprung.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.reset.name, loop: false });
    expect(sprung.sprite.sprite.value.queue).toEqual([{ name: CONFIG.clips.idle.name, loop: true }]);
    expect(records().find(record => record.id === sprungRecord.id)!.components).toEqual({});
  } finally {
    dispose();
  }
});

it('keeps the sprung clip and reset time through tile sleep and restores them on wake', async () => {
  const { scene, scheduler, awake, registry, prefabs, records, dispose } = setup();
  try {
    const saved: EntitySaveRecord = {
      id: 'sleeping-trap',
      transform: { position: [1, 0, 3], rotationY: 0 },
      components: { mine: { sprung: true }, reset_task_time_remaining: 20 },
    };
    await registry.restoreAll({ trap_starfish: [saved] });
    const inst = loaded(prefabs, saved.id);
    const model = inst.transform.model,
      before = inst.sprite.sprite.value;
    await prefabDisplay(model)!.artLoaded();
    awake.set(false);
    await settle();
    expect(inst.status.value).toBe('asleep');
    expect(inst.sprite.loaded).toBe(false);
    expect(model.parent).toBeNull();
    // The reset task is game time and runs on while asleep.
    scheduler.advance(5);
    expect(records()[0]!.components.reset_task_time_remaining).toBeCloseTo(15);
    awake.set(true);
    await settle();
    await prefabDisplay(model)!.artLoaded();
    expect(model.parent).toBe(scene);
    expect(inst.sprite.currentAnimation).toBe(CONFIG.clips.trap_idle.name);
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.trap_idle.name, loop: true });
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
    expect(inst.listTags()).toContain('minesprung');
  } finally {
    dispose();
  }
});

it('keeps a c_spawn trap and a c_give dug trap through c_save and a reload, and rejects c_give of the trap', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("trap_starfish")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("trap_starfish")', inventory)).ok).toBe(false);
    // dug_trap_starfish is the item: STACK_SIZE_LARGEITEM stacks, InheritMoisture(100, true), deployable DEFAULT.
    expect((await executeDebugCommand('c_give("dug_trap_starfish", 12)', inventory)).ok).toBe(true);
    const dug = inventory.getEntity(inventorySlotAddress(0))!;
    expect(dug.components.deployable).toMatchObject({ mode: 'DEFAULT', placer: { animation: 'trap_idle' } });
    const spawned = [...first.prefabs.instances(TRAP_STARFISH_ID)][0] as TrapStarfishInstance;
    // An armed mine saves nothing.
    expect(first.records()[0]!.components).toEqual({});
    // A mine that went off: mine.lua saves sprung, on_save the reset time left.
    await prefabDisplay(spawned.transform.model)!.artLoaded();
    spawned.components.mine.Explode(undefined);
    expect(spawned.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.trap.name, loop: false });
    expect(spawned.sprite.sprite.value.queue).toEqual([{ name: CONFIG.clips.trap_idle.name, loop: true }]);
    first.scheduler.advance(10);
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
    const savedGame = deserializeSave(json, SAVE_CATALOG),
      saved = savedGame.world.entities.trap_starfish!;
    expect(Object.values(savedGame.players.local.inventory.items).map(item => item.components)).toEqual([
      { stackable: { stack: 10 }, inventoryitemmoisture: { wet: true } },
      { stackable: { stack: 2 }, inventoryitemmoisture: { wet: true } },
    ]);
    expect(saved).toEqual(before.trap_starfish);
    const remaining = saved[0]!.components.reset_task_time_remaining!;
    expect(remaining).toBeGreaterThanOrEqual(CONFIG.reset.base - CONFIG.reset.variance - 10);
    expect(remaining).toBeLessThanOrEqual(CONFIG.reset.base + CONFIG.reset.variance - 10);
    expect(saved).toEqual([
      {
        id: spawned.entityId,
        transform: { position: [3, 0, -6], rotationY: 0 },
        components: { mine: { sprung: true }, reset_task_time_remaining: remaining },
      },
    ]);
    await second.registry.restoreAll({ trap_starfish: saved });
    const reloaded = loaded(second.prefabs, saved[0]!.id);
    expect(reloaded.position.toArray()).toEqual([3, 0, -6]);
    expect(reloaded.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.trap_idle.name, loop: true });
    expect(reloaded.listTags()).toEqual(spawned.listTags());
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
  }
});
