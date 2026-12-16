import { readFile } from 'node:fs/promises';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Combat } from '../../packages/componets/src/combat';
import { ComponentUpdates } from '../../packages/componets/src/componentUpdates';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health } from '../../packages/componets/src/health';
import { Sanity } from '../../packages/componets/src/sanity';
import { addComponent } from '../../packages/prefab/src/components';
import { CRAWLINGNIGHTMARE_CONFIG as CONFIG } from '../../packages/prefab/src/generated/crawlingnightmare.schema';
import { NightmareCreatureInstance, nightmareCreatureRegistration } from '../../packages/prefab/src/nightmarecreature';
import { NightmareLightInstance, nightmareLightRegistration } from '../../packages/prefab/src/nightmarelight';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { registerPrefabFamily } from '../../src/scenePrefabs/registry';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea, useTestTileMap } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };

vi.mock('../../packages/prefab/src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, isPlaying: () => true })),
  hasSoundEvent: () => false,
}));

useTestTileMap(8192);
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const position = new THREE.Vector3(4, 0, 8);

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
  const inventory = createInventoryStore();
  const scheduler = new GameTimeScheduler();
  const area = createTestArea();
  const content = bindTestWorld(scheduler, area.query);
  const itemWorld = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
    {},
    {},
    undefined,
    undefined,
    scheduler,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
  );
  const { prefabs } = itemWorld;
  const registry = new EntityRegistry([], prefabs, () => position);
  const componentUpdates = new ComponentUpdates();
  // The player stands beside the light, inside the creatures' targeting range; it is sane.
  const player = testPlayer({ inventory, position: position.clone().add(new THREE.Vector3(2, 0, 0)) });
  player.BindScheduler(scheduler);
  const health = addComponent(player, 'health', Health, undefined, scheduler);
  health.SetMaxHealth(150);
  addComponent(player, 'combat', Combat);
  addComponent(player, 'sanity', Sanity, 200);
  const loot: string[] = [];
  const isPassableAtPoint = () => true;
  registerPrefabFamily({ prefabs, registry }, nightmareCreatureRegistration, {
    scheduler,
    componentUpdates,
    getWatchWorldContent: content.getWatchWorldContent,
    // The test player draws through archive sprite commands; the creatures only read its tags, position and components.
    getPlayers: () => [player as unknown as PrefabInstance],
    isPassableAtPoint,
    spawnLoot: prefab => {
      loot.push(prefab);
      return undefined;
    },
  });
  registerPrefabFamily({ prefabs, registry }, nightmareLightRegistration, {
    scheduler,
    getWatchWorldContent: content.getWatchWorldContent,
    isPassableAtPoint,
    spawnChild: (prefab, point) => prefabs.spawnAs(NightmareCreatureInstance, prefab, point),
    resolveChild: entity => (entity instanceof NightmareCreatureInstance ? entity : undefined),
  });
  await area.ready;
  await area.visit(position);
  return {
    inventory,
    scheduler,
    content,
    prefabs,
    registry,
    player,
    health,
    loot,
    command: (text: string) => executeDebugCommand(text, inventory, id => registry.spawn(id)),
    /** Frames of 1/30 s: the scheduler runs timers, then the brains and locomotors update. */
    run(seconds: number) {
      for (let t = 0; t < seconds; t += 1 / 30) {
        scheduler.advance(1 / 30);
        componentUpdates.update(1 / 30);
      }
    },
    light(): NightmareLightInstance {
      const [light] = prefabs.instances('nightmarelight');
      if (!(light instanceof NightmareLightInstance)) {
        throw new Error('Missing nightmarelight');
      }
      return light;
    },
    creatures(): NightmareCreatureInstance[] {
      return [...prefabs.instances('crawlingnightmare')].filter(
        (creature): creature is NightmareCreatureInstance =>
          creature instanceof NightmareCreatureInstance && !creature.isRemoved,
      );
    },
    async save() {
      let json = '';
      const result = await executeDebugCommand('c_save()', inventory, undefined, () => {
        json = serializeSave(
          deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
          {
            entities: registry.exportRecords(),
            inventory: inventory.exportSaved(),
            elapsedSeconds: scheduler.now,
            playerTransform: { position: position.toArray(), rotationY: 0 },
          },
          SAVE_CATALOG,
        );
      });
      expect(result.ok).toBe(true);
      return deserializeSave(json, SAVE_CATALOG);
    },
    dispose() {
      registry.dispose();
      inventory.dispose();
      itemWorld.dispose();
      componentUpdates.dispose();
      content.unbind();
      area.dispose();
      scheduler.dispose();
    },
  };
}

it('releases crawlingnightmares in the wild phase that attack a sane player, keeps them across a save, and kills them at calm', async () => {
  const world = await setup();
  let restored: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect((await world.command('c_spawn("nightmarelight")')).ok).toBe(true);
    const light = world.light();
    const { childspawner } = light.components;
    // math.random(1, 2) at 0.5 is 2 children.
    expect(childspawner.maxchildren).toBe(2);
    world.run(20);
    expect(world.creatures()).toHaveLength(0);

    // Wild: StartSpawning releases one child on the first update tick, and the next a RELEASE_TIME (seg_time) later.
    world.content.nightmarephase.set('wild');
    world.run(11);
    const [creature] = world.creatures();
    expect(world.creatures()).toHaveLength(1);
    // SetMultColour(1, 1, 1, 0.5) on a drawn sprite: its display owns per-entity colour and opacity.
    await vi.waitFor(() => expect(creature.sprite.loaded).toBe(true));
    expect(creature.sprite.sprite.value).toMatchObject({ colour: [1, 1, 1], opacity: 0.5 });
    expect(childspawner.childrenoutside.has(creature)).toBe(true);
    expect(creature.persists).toBe(true);
    expect(creature.hasTag('nightmarecreature')).toBe(true);
    expect(creature.components.knownlocations.GetLocation('home')).toEqual(light.getPosition());
    expect(creature.components.homeseeker?.home).toBe(light);
    expect(creature.position.distanceTo(light.position)).toBeGreaterThan(0);
    expect(creature.components.sanityaura.aura).toBe(CONFIG.sanity.aura);

    // Unlike a crawlinghorror it needs no crazy target: it attacks the sane player.
    // Moving needs the physics world, so the player steps up to it instead: 2 DST units away, inside combat.lua's
    // default attack range of 3 plus the player's radius, and beyond where ChaseAndAttack stops (the two radii + .1).
    world.player.setPosition(creature.position.x + dstUnitsToWorld(2), 0, creature.position.z);
    world.run(4);
    expect(creature.components.combat.target).toBe(world.player);
    expect(world.health.current.value).toBeLessThan(150);
    // The next leaves once the spawn period has run down on the update ticks (every 5-10 s).
    world.run(40);
    expect(world.creatures()).toHaveLength(2);
    expect(childspawner.childreninside).toBe(0);

    // The children persist with their health and home; the light owns them again after the load.
    const saved = await world.save();
    const records = saved.world.entities.crawlingnightmare;
    expect(records).toHaveLength(2);
    expect(records[0].components.knownlocations).toEqual({
      locations: [expect.objectContaining({ name: 'home', x: light.position.x, z: light.position.z })],
    });
    const [lightRecord] = saved.world.entities.nightmarelight;
    expect(lightRecord.components.childspawner?.childrenoutside).toEqual(records.map(record => record.id));
    restored = await setup();
    restored.content.nightmarephase.set('wild');
    await restored.registry.restoreAll(saved.world.entities);
    const reloaded = restored.light();
    expect([...reloaded.components.childspawner.childrenoutside]).toEqual(restored.creatures());
    expect(restored.creatures()).toHaveLength(2);
    expect(restored.registry.exportRecords().crawlingnightmare.map(record => record.id)).toEqual(
      records.map(record => record.id),
    );

    // Calm: ReturnChildren kills every child outside without loot, and the light regenerates them inside.
    const children = restored.creatures();
    restored.content.nightmarephase.set('calm');
    // The light shows the phase math.random() * 2 seconds later.
    restored.run(1.1);
    expect(children.every(child => child.components.health.IsDead())).toBe(true);
    expect(reloaded.components.childspawner.childrenoutside.size).toBe(0);
    restored.run(10);
    expect(restored.creatures()).toHaveLength(0);
    expect(restored.loot).toEqual([]);
    expect(reloaded.components.childspawner.childreninside).toBe(2);
  } finally {
    restored?.dispose();
    world.dispose();
  }
});

it('dies without loot during the nightmare dawn, and drops nightmare fuel when the player kills it', async () => {
  const world = await setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect((await world.command('c_spawn("crawlingnightmare"); c_spawn("crawlingnightmare")')).ok).toBe(true);
    const [killed, dawned] = world.creatures();
    world.run(2);

    killed.components.health.Kill();
    world.run(1 / 30);
    expect(world.loot).toEqual(['nightmarefuel', 'nightmarefuel']);

    // isnightmaredawn: ScheduleCleanup kills it within the dawn phase, with no loot.
    world.content.nightmarephase.set('dawn');
    world.run(CONFIG.dawnSeconds * 0.5 + 1);
    expect(dawned.components.health.IsDead()).toBe(true);
    expect(world.loot).toEqual(['nightmarefuel', 'nightmarefuel']);
  } finally {
    world.dispose();
  }
});
