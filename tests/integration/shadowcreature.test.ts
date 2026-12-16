import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Combat } from '../../packages/componets/src/combat';
import { ComponentUpdates } from '../../packages/componets/src/componentUpdates';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health } from '../../packages/componets/src/health';
import { Sanity } from '../../packages/componets/src/sanity';
import { addComponent } from '../../packages/prefab/src/components';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { CRAWLINGHORROR_CONFIG as CONFIG } from '../../packages/prefab/src/generated/crawlinghorror.schema';
import { ShadowCreatureInstance, shadowCreatureRegistration } from '../../packages/prefab/src/shadowcreature';
import { PlaySound } from '../../packages/prefab/src/sound';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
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
const horror = CONFIG.creatures.crawlinghorror;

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
  // The creature spawns beside the player, inside its attack range.
  const registry = new EntityRegistry([], prefabs, () => position.clone().add(new THREE.Vector3(1, 0, 0)));
  const componentUpdates = new ComponentUpdates();
  const player = testPlayer({ inventory, position });
  player.BindScheduler(scheduler);
  const health = addComponent(player, 'health', Health, undefined, scheduler);
  health.SetMaxHealth(150);
  addComponent(player, 'combat', Combat);
  const sanity = addComponent(player, 'sanity', Sanity, 200);
  const loot: string[] = [];
  registerPrefabFamily({ prefabs, registry }, shadowCreatureRegistration, {
    scheduler,
    componentUpdates,
    // The test player draws through archive sprite commands; the creature only reads its tags, position and components.
    getPlayers: () => [player as unknown as PrefabInstance],
    isPassableAtPoint: () => true,
    spawnLoot: prefab => {
      loot.push(prefab);
      return undefined;
    },
  });
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  await area.ready;
  await area.visit(position);
  return {
    inventory,
    scheduler,
    prefabs,
    registry,
    player,
    health,
    sanity,
    loot,
    command: (text: string) => executeDebugCommand(text, inventory, id => registry.spawn(id)),
    /** Frames of 1/30 s: the scheduler runs timers, then the brains and locomotors update. */
    run(seconds: number) {
      for (let t = 0; t < seconds; t += 1 / 30) {
        scheduler.advance(1 / 30);
        componentUpdates.update(1 / 30);
      }
    },
    creature(): ShadowCreatureInstance {
      const [creature] = prefabs.instances('crawlinghorror');
      if (!(creature instanceof ShadowCreatureInstance)) {
        throw new Error('Missing crawlinghorror');
      }
      return creature;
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

it('appears, targets a crazy player, attacks it, and dies to it with loot and a sanity reward', async () => {
  const world = await setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect((await world.command('c_spawn("crawlinghorror")')).ok).toBe(true);
    const creature = world.creature();
    expect(creature.persists).toBe(false);
    expect(creature.hasTag('shadowsubmissive')).toBe(true);
    expect(creature.sg?.stateName).toBe('appear');
    expect(PlaySound).toHaveBeenCalledWith(horror.sounds.appear, expect.anything());
    expect(creature.sprite.getMultColour()).toEqual(horror.multColour);
    // The drawn sprite takes that colour and opacity: its display owns them.
    await vi.waitFor(() => expect(creature.sprite.loaded).toBe(true));

    // A sane player is no target: with no player it was spawned for, the creature wanders.
    world.run(4);
    expect(['idle', 'walk_start', 'walk', 'walk_stop']).toContain(creature.sg?.stateName);
    expect(creature.components.combat.target).toBeUndefined();
    expect(creature.components.sanityaura.GetBaseAura(world.player)).toBe(0);

    // An insane one is: the retarget task picks it, and the attack lands at frame 16.
    world.sanity.SetPercent(0);
    expect(world.sanity.IsCrazy()).toBe(true);
    world.run(4);
    expect(creature.components.combat.target).toBe(world.player);
    expect(creature.components.sanityaura.GetBaseAura(world.player)).toBe(-CONFIG.sanity.aura);
    expect(world.health.current.value).toBeLessThanOrEqual(150 - horror.combat.damage);

    // The player's blows: each sends the creature through hit (teleport) and appear; the last kills it.
    const sanityBefore = world.sanity.current;
    world.player.components.combat!.SetDefaultDamage(horror.health);
    world.player.components.combat!.DoAttack(creature as never);
    expect(creature.components.health.IsDead()).toBe(true);
    expect(world.sanity.current).toBe(sanityBefore + horror.sanityreward);
    world.run(1 / 30);
    expect(creature.sg?.stateName).toBe('death');
    expect(creature.hasTag('NOCLICK')).toBe(true);
    expect(world.loot).toEqual(['nightmarefuel', 'nightmarefuel']);
    // The death sound plays on for 5 s, so the creature hides after its clip and is removed with the sound.
    world.run(horror.clipSeconds.disappear + 0.1);
    expect(creature.isRemoved).toBe(false);
    world.run(5);
    expect(creature.isRemoved).toBe(true);
  } finally {
    world.dispose();
  }
});

it('harasses a player with shadow dominance until the player hits it, and is never saved', async () => {
  const world = await setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect((await world.command('c_spawn("crawlinghorror")')).ok).toBe(true);
    const creature = world.creature();
    world.sanity.SetPercent(0);
    world.player.addTag('inherentshadowdominance');
    world.player.addTag('shadowdominance');
    world.run(4);
    // The dominant player is targeted but only harassed: the creature taunts instead of attacking.
    expect(creature.components.combat.target).toBe(world.player);
    expect(creature.brain?._harasstarget).toBe(world.player);
    expect(world.health.current.value).toBe(150);
    expect(creature.components.combat.nextbattlecrytime).toBeDefined();

    // A hit takes the dominance away for forgetattackertime: the creature fights back, then submits again.
    world.player.components.combat!.SetDefaultDamage(1);
    world.player.components.combat!.DoAttack(creature as never);
    expect(world.player.hasTag('shadowdominance')).toBe(false);
    world.run(6);
    expect(world.health.current.value).toBeLessThan(150);
    world.run(12);
    expect(world.player.hasTag('shadowdominance')).toBe(true);

    const save = await world.save();
    expect(creature.isRemoved).toBe(false);
    expect(save.world.entities.crawlinghorror ?? []).toEqual([]);
  } finally {
    world.dispose();
  }
});
