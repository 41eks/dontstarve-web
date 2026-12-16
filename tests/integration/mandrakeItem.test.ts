import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Freezable } from '../../packages/componets/src/freezable';
import { Sleeper } from '../../packages/componets/src/sleeper';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { addComponent } from '../../packages/prefab/src/components';
import { MANDRAKE_CONFIG as CONFIG, MANDRAKE_ID } from '../../packages/prefab/src/mandrake';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { INVENTORY_ITEM_SPECS } from '../../src/inventoryItems';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { testEnts } from '../fixtures/entsFixture';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const position = new THREE.Vector3(3, 0, -6);

async function setup() {
  const unbind = BindTileMapSize(1000);
  const player = new THREE.Group();
  player.position.copy(position);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    player,
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry();
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(
      () => position,
      prefab => `spawn:${prefab}`,
    ),
  );
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  return {
    world,
    inventory,
    registry,
    fetch,
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('c_spawns and c_gives the raw mandrake with its object clip, edible values and stack, and round-trips c_save', async () => {
  const scene = await setup();
  try {
    expect(
      await executeDebugCommand(`c_spawn("${MANDRAKE_ID}"); c_give("${MANDRAKE_ID}", 2)`, scene.inventory, prefab =>
        scene.registry.spawn(prefab),
      ),
    ).toMatchObject({ ok: true });
    const ground = scene.world.entities.get(`spawn:${MANDRAKE_ID}`)!;
    await vi.waitFor(() => expect(ground.sprite.loaded).toBe(true));
    expect(ground.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.idle });
    expect(scene.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);
    expect(ground.components.burnable).toBeDefined();

    const mandrake = scene.inventory.getEntity(inventorySlotAddress(0))!;
    const { edible } = mandrake.components;
    expect([mandrake.prefab, mandrake.components.stackable?.stacksize]).toEqual([MANDRAKE_ID, 2]);
    expect([edible?.foodtype, edible?.healthvalue, edible?.hungervalue]).toEqual([
      CONFIG.edible.foodtype,
      CONFIG.edible.healthvalue,
      CONFIG.edible.hungervalue,
    ]);
    expect(mandrake.hasTag('cookable')).toBe(true);
    expect(mandrake.components.tradable).toBeDefined();
    expect(INVENTORY_ITEM_SPECS[MANDRAKE_ID]?.maxStack).toBe(CONFIG.stackSize);

    let exported = '';
    expect(
      (
        await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
          exported = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: scene.registry.exportRecords(),
              inventory: scene.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: { position: position.toArray(), rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const save = deserializeSave(exported, SAVE_CATALOG);
    const [record] = save.world.entities[MANDRAKE_ID];
    expect(record.transform.position).toEqual(position.toArray());
    const reloaded = createInventoryStore([]);
    try {
      loadSavedInventory(reloaded, save, SAVE_CATALOG.recipes);
      const item = reloaded.getEntity(inventorySlotAddress(0))!;
      expect([item.prefab, item.components.stackable?.stacksize, item.components.edible?.healthvalue]).toEqual([
        MANDRAKE_ID,
        2,
        CONFIG.edible.healthvalue,
      ]);
    } finally {
      reloaded.dispose();
    }
  } finally {
    scene.dispose();
  }
}, 60_000);

it('puts the eater and the sleepers around it to sleep half a second after a raw mandrake is eaten', () => {
  const scheduler = new GameTimeScheduler();
  const world = bindTestWorld(scheduler);
  const ents = testEnts();
  const at = (x: number) => new THREE.Vector3(x, 0, 0);
  const creature = (prefab: string, x: number, tags: string[] = []) => {
    const inst = ents.track(new PrefabInstance(prefab, new SpriteState({ name: '' })));
    inst.BindWorld({ scheduler });
    inst.setPosition(x, 0, 0);
    for (const tag of tags) {
      inst.addTag(tag);
    }
    return inst;
  };
  const eater = creature('wilson', 0);
  testPlayer({ entity: eater, inventory: createInventoryStore([]) });
  eater.AddSoundEmitter();
  const sound = vi.spyOn(eater.SoundEmitter!, 'PlaySound').mockImplementation(() => undefined);
  const otherPlayer = creature('wendy', dstUnitsToWorld(2), ['player']);
  const sleeper = creature('pigman', dstUnitsToWorld(5));
  addComponent(sleeper, 'sleeper', Sleeper, world.getWatchWorldContent);
  const frozen = creature('pigman', dstUnitsToWorld(6));
  addComponent(frozen, 'sleeper', Sleeper, world.getWatchWorldContent);
  vi.spyOn(addComponent(frozen, 'freezable', Freezable, scheduler), 'IsFrozen').mockReturnValue(true);
  const knockedout = creature('bat', dstUnitsToWorld(7), ['sleeper']);
  const far = creature('pigman', dstUnitsToWorld(CONFIG.sleep.range + 1));
  addComponent(far, 'sleeper', Sleeper, world.getWatchWorldContent);
  const sleepiness = vi.spyOn(Sleeper.prototype, 'AddSleepiness').mockImplementation(() => undefined);
  const events = new Map<PrefabInstance, string[]>();
  for (const inst of [eater, otherPlayer, knockedout]) {
    for (const name of ['yawn', 'knockedout']) {
      inst.ListenForEvent(name, () => events.set(inst, [...(events.get(inst) ?? []), name]));
    }
  }
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.25);
  const inventory = createInventoryStore([]);
  try {
    inventory.add(MANDRAKE_ID, 1);
    const mandrake = inventory.getEntity(inventorySlotAddress(0))!;
    mandrake.components.edible!.OnEaten(eater);
    expect(sound).toHaveBeenCalledWith(CONFIG.sleep.sound);

    scheduler.advance(CONFIG.sleep.delay - 0.01);
    expect(events.size + sleepiness.mock.calls.length).toBe(0);
    scheduler.advance(0.02);
    // The eater yawns; with PVP off the other player is spared; a sleeper gains sleepiness unless it is frozen or out
    // of MANDRAKE_SLEEP_RANGE; a sleeper-tagged creature without the component is knocked out.
    expect(events.get(eater)).toEqual(['yawn']);
    expect(events.get(otherPlayer)).toBeUndefined();
    expect(events.get(knockedout)).toEqual(['knockedout']);
    expect(sleepiness.mock.contexts).toEqual([sleeper.components.sleeper]);
    expect(sleepiness).toHaveBeenCalledWith(7, CONFIG.sleep.time + 0.25);
    expect(at(0).distanceTo(far.position)).toBeGreaterThan(dstUnitsToWorld(CONFIG.sleep.range));
  } finally {
    random.mockRestore();
    inventory.dispose();
    for (const inst of [eater, otherPlayer, sleeper, frozen, knockedout, far]) {
      inst.remove();
    }
    ents.dispose();
    world.unbind();
    scheduler.dispose();
  }
});
