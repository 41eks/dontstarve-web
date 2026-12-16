import { PrefabDisplayGroup, prefabDisplay, SpriteState } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { Combat } from '../../componets/src/combat';
import { ComponentUpdates } from '../../componets/src/componentUpdates';
import { Health } from '../../componets/src/health';
import { addComponent } from '../src/components';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { tentaclePrefabs, TENTACLE_ID, TentacleInstance } from '../src/tentacle';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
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
  const updates = new ComponentUpdates();
  const definitions = tentaclePrefabs({ scheduler, spawnGroundItem: () => undefined, componentUpdates: updates });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.tentacles);
  const spawn = (record: EntitySaveRecord) => prefabs.restore(TENTACLE_ID, record) as TentacleInstance;
  const records = () => registry.exportRecords().tentacle ?? [];
  const requested = (archive: string) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url]) =>
      String(url).endsWith(`/dst/data/anim/${archive}`),
    );
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    updates.dispose();
    scheduler.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, spawn, records, requested, scheduler, updates, dispose };
}
/** The imported default save's tentacles, as the game's save reader parses them. */
async function importedTentacles(): Promise<EntitySaveRecord[]> {
  const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
  const json = await readFile(new URL('Master.json', cluster), 'utf8');
  const { session } = JSON.parse(json) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(json, SAVE_CATALOG, player).world.entities.tentacle! as EntitySaveRecord[];
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported save records with the clip, tags, bank and component values tentacle.lua fn declares', async () => {
  const tentacles = await importedTentacles();
  expect(tentacles).toHaveLength(120);
  // Every imported tentacle saved a health within the 500 maximum.
  expect(
    tentacles.every(record => {
      const health = (record.components as { health?: { health?: number } }).health?.health;
      return health !== undefined && health >= 0 && health <= 500;
    }),
  ).toBe(true);
  const [record] = tentacles as [EntitySaveRecord];
  const { spawn, definitions, requested, dispose } = setup();
  try {
    const inst = spawn(record);
    // fn's AddTag, then the component constructors' tags.
    expect(inst.listTags()).toEqual(
      expect.arrayContaining(['monster', 'hostile', 'wet', 'WORM_DANGER', 'tentacle', 'NPCcanaggro']),
    );
    expect(clip(inst)).toMatchObject({ name: 'idle', loop: false });
    expect(inst.sprite.sprite.value.billboard).toBe(true);
    // The tentacle build comes first: frozen.zip only adds swap_frozen.
    expect(definitions.tentacle).toMatchObject({
      assets: { animationArchive: 'tentacle.zip', buildArchives: ['tentacle.zip', 'frozen.zip'], bank: 'tentacle' },
      physics: { radius: 0.25, height: 2 },
    });
    const { health, combat, sanityaura, acidinfusible, freezable } = inst.components;
    expect(health.maximum.value).toBe(500);
    expect([combat.attackrange, combat.defaultdamage, combat.min_attack_period]).toEqual([dstUnitsToWorld(4), 34, 2]);
    expect(sanityaura.aura).toBeCloseTo(-100 / (30 * 5));
    expect(acidinfusible.fxlevel).toBe(1);
    expect(freezable.fxlevel).toBe(4);
    expect(freezable.resistance).toBe(3);
    expect(inst.sg).toBeDefined();
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(requested('tentacle.zip')).toBe(true);
    // The underground idle frame is empty; an emerged clip draws the tentacle's own symbols.
    inst.AnimState.PlayAnimation('breach_loop', true);
    await settle();
    const drawn = inst.transform.model
      .getObjectsByProperty('isMesh', true)
      .map(mesh => (mesh as THREE.Mesh).geometry.drawRange.count);
    expect(Math.max(0, ...drawn)).toBeGreaterThan(0);
  } finally {
    dispose();
  }
});

it('rebuilds the declared clip and appearance after tile sleep', async () => {
  const { scene, awake, spawn, dispose } = setup();
  try {
    const saved: EntitySaveRecord = {
      id: 'sleeping-tentacle',
      transform: { position: [1, 0, 3], rotationY: 0 },
      components: { health: { health: 250, maxhealth: 500 } },
    };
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
    expect(clip(inst)).toMatchObject({ name: 'idle', loop: true });
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
    expect(inst.components.health.current.value).toBe(250);
  } finally {
    dispose();
  }
});

it('keeps a c_spawn tentacle through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("tentacle")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("tentacle")', inventory)).ok).toBe(false);
    const spawned = [...first.prefabs.instances(TENTACLE_ID)][0] as TentacleInstance;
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
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.tentacle!;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: spawned.entityId, transform: { position: [3, 0, -6] } });
    await second.registry.restoreAll({ tentacle: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof TentacleInstance)) {
      throw new Error('The saved tentacle did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(clip(loaded)).toMatchObject({ name: 'idle', loop: false });
    expect(loaded.components.health.maximum.value).toBe(500);
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});

class Creature extends PrefabInstance<SpriteState, { health?: Health; combat?: Combat }> {}

it('retargets a character found by the _combat and _health replica tags, and emerges to attack', async () => {
  const [record] = (await importedTentacles()) as [EntitySaveRecord];
  const { spawn, prefabs, scheduler, updates, dispose } = setup();
  try {
    const inst = spawn(record);
    // A creature whose combat and health come from addComponent alone: EntityScript:ReplicateComponent tags them.
    const creature = new Creature('pigman', new SpriteState({ name: 'idle_loop' }));
    prefabs.track(creature);
    creature.addTag('character');
    // 3 DST units away: inside TENTACLE_ATTACK_DIST (4) once it is converted to world units.
    creature.setPosition(inst.position.x + dstUnitsToWorld(3), 0, inst.position.z);
    addComponent(creature, 'health', Health);
    addComponent(creature, 'combat', Combat);
    expect(creature.hasTag('_combat') && creature.hasTag('_health')).toBe(true);

    // The retarget task runs every 2 ± 0.5 seconds.
    for (let tick = 0; tick < 120 && inst.sg!.stateName !== 'attack_pre'; tick++) {
      scheduler.advance(1 / 30);
      updates.update(1 / 30);
    }
    expect(inst.components.combat.target).toBe(creature);
    // newcombattarget sent it to taunt; past .75 seconds there its TryAttack starts the attack.
    expect(inst.sg!.stateName).toBe('attack_pre');
  } finally {
    dispose();
  }
});

it('drops a target that walks past TENTACLE_STOPATTACK_DIST and retracts through attack_post to idle', async () => {
  const [record] = (await importedTentacles()) as [EntitySaveRecord];
  const { spawn, prefabs, scheduler, updates, dispose } = setup();
  try {
    const inst = spawn(record);
    const creature = new Creature('pigman', new SpriteState({ name: 'idle_loop' }));
    prefabs.track(creature);
    creature.BindScheduler(scheduler);
    creature.addTag('character');
    creature.setPosition(inst.position.x + dstUnitsToWorld(3), 0, inst.position.z);
    addComponent(creature, 'health', Health);
    addComponent(creature, 'combat', Combat);
    const states: string[] = [];
    const step = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        scheduler.advance(1 / 30);
        updates.update(1 / 30);
        const name = inst.sg!.stateName;
        if (states.at(-1) !== name) {
          states.push(name);
        }
      }
    };
    step(4);
    expect(inst.components.combat.target).toBe(creature);
    expect(states).toContain('attack');

    // 7 DST units away: past TENTACLE_STOPATTACK_DIST (6). Combat's keep-target update runs once a second.
    creature.setPosition(inst.position.x + dstUnitsToWorld(7), 0, inst.position.z);
    const lost = vi.fn();
    inst.ListenForEvent('losttarget', lost);
    states.length = 0;
    step(1.1);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(inst.components.combat.target).toBeUndefined();
    step(5);
    expect(states).toContain('attack_post');
    expect(inst.sg!.stateName).toBe('idle');
  } finally {
    dispose();
  }
});
