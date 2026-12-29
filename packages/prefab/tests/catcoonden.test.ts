import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { CATCOONDEN_ID, CatcoonDenInstance, catcoondenPrefabs } from '../src/catcoonden';
import { FireFxHost } from '../src/treeFire';
import { createEmptyEntity, PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';

import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';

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
  const definitions = catcoondenPrefabs({
    fire,
    spawnGroundItem: () => undefined,
  });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.catcoonDens);
  const spawn = (record: EntitySaveRecord) => prefabs.restore(CATCOONDEN_ID, record) as CatcoonDenInstance;
  const records = () => registry.exportRecords().catcoonden ?? [];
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
  return { scene, awake, prefabs, registry, definitions, spawn, records, requested, dispose };
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads a catcoonden with its art, tags, components and timers', async () => {
  const { spawn, definitions, requested, dispose } = setup();
  try {
    const inst = spawn({
      id: 'den',
      transform: { position: [2, 0, -3], rotationY: 0 },
      components: {},
    });
    expect(inst.listTags()).toEqual(
      expect.arrayContaining(['structure', 'beaverchewable', 'catcoonden', 'no_hideandseek', 'blocker']),
    );
    expect(clip(inst)).toMatchObject({ name: 'idle', loop: false });
    expect(definitions.catcoonden).toMatchObject({
      assets: { animationArchive: 'catcoon_den.zip', bank: 'catcoon_den' },
      minimapIcon: 'catcoonden.png',
    });
    const { workable, childspawner, inventory, activatable, worldsettingstimer, inspectable } = inst.components;
    expect(workable.GetWorkLeft()).toBe(4);
    expect(childspawner.maxchildren).toBe(1);
    expect(childspawner.childreninside).toBe(1);
    expect(inventory.GetItemInSlot(1)).toBeUndefined();
    expect(activatable.inactive).toBe(true);
    expect(inspectable.getstatus?.(inst, undefined)).toBeUndefined();
    expect(worldsettingstimer).toBeDefined();
    expect(inst.lives_left).toBe(9);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(requested('catcoon_den.zip')).toBe(true);
  } finally {
    dispose();
  }
});

it('shows the dead pose of an empty den and revives it after the repair delay', () => {
  const { spawn, dispose } = setup();
  try {
    const inst = spawn({ id: 'den', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    inst.lives_left = 0;
    inst.delay_end = 1000;
    inst.OnEntityWake!(inst);
    expect(clip(inst)).toMatchObject({ name: 'dead', loop: true });
    expect(inst.components.activatable.inactive).toBe(false);
    // Past the repair delay the den comes back with one child.
    inst.delay_end = 0;
    inst.OnEntityWake!(inst);
    expect(inst.lives_left).toBe(9);
    expect(inst.playing_dead_anim).toBeUndefined();
    expect(clip(inst)).toMatchObject({ name: 'idle' });
    expect(inst.components.activatable.inactive).toBe(true);
    expect(inst.components.childspawner.maxchildren).toBe(1);
  } finally {
    dispose();
  }
});

it('turns only the children within CATCOON_DEN_LEASH_MAX_DIST on whoever ransacks it', () => {
  const { spawn, dispose } = setup();
  try {
    const inst = spawn({ id: 'den', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    const doer = createEmptyEntity('wilson').instance;
    const [near, far] = [29, 31].map(distance => {
      const child = createEmptyEntity('catcoon').instance;
      child.setPosition(dstUnitsToWorld(distance), 0, 0);
      const follower = { GetLeader: () => doer, StopFollowing: vi.fn() };
      const combat = { SuggestTarget: vi.fn() };
      Reflect.set(child.components, 'follower', follower);
      Reflect.set(child.components, 'combat', combat);
      inst.components.childspawner.childrenoutside.add(child as never);
      return { follower, combat };
    });
    inst.components.activatable.DoActivate(doer);
    expect(near.follower.StopFollowing).toHaveBeenCalledOnce();
    expect(near.combat.SuggestTarget).toHaveBeenCalledWith(doer);
    expect(far.follower.StopFollowing).not.toHaveBeenCalled();
    expect(far.combat.SuggestTarget).not.toHaveBeenCalled();
    inst.components.childspawner.childrenoutside.clear();
  } finally {
    dispose();
  }
});

it('keeps a c_spawn catcoonden through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("catcoonden")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("catcoonden")', inventory)).ok).toBe(false);
    const spawned = [...first.prefabs.instances(CATCOONDEN_ID)][0] as CatcoonDenInstance;
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: first.registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.catcoonden!;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: spawned.entityId, transform: { position: [3, 0, -6] } });
    expect(saved[0]!.components).toMatchObject({ lives_left: 9 });
    await second.registry.restoreAll({ catcoonden: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof CatcoonDenInstance)) {
      throw new Error('The saved catcoonden did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(loaded.lives_left).toBe(9);
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});
