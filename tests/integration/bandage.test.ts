import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { collectInventoryActions, collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
import { Health } from '../../packages/componets/src/health';
import { HEALING_MEDLARGE } from '../../packages/componets/src/healer';
import { addComponent } from '../../packages/prefab/src/components';
import { BANDAGE_ID } from '../../packages/prefab/src/bandage';
import { wilsonPlayer } from '../fixtures/wilsonPlayer';
import { executeDebugCommand } from '../../src/debugCommands';
import { INVENTORY_ITEM_SPECS } from '../../src/inventoryItems';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';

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
    area,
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
  vi.unstubAllGlobals();
});
it('heals the player and a creature with ACTIONS.HEAL, spends one poultice and round-trips through c_save', async () => {
  const scene = await setup();
  const doer = testPlayer({ inventory: scene.inventory });
  const health = addComponent(doer, 'health', Health, 150);
  const pig = testPlayer({ prefab: 'pigman' });
  pig.removeTag('player');
  const pigHealth = addComponent(pig, 'health', Health, 250);
  try {
    expect(
      await executeDebugCommand(`c_spawn("${BANDAGE_ID}"); c_give("${BANDAGE_ID}", 3)`, scene.inventory, prefab =>
        scene.registry.spawn(prefab),
      ),
    ).toMatchObject({ ok: true });
    const ground = scene.world.entities.get(`spawn:${BANDAGE_ID}`)!;
    await vi.waitFor(() => expect(ground.sprite.loaded).toBe(true));
    expect(ground.sprite.sprite.value.clip).toMatchObject({ name: 'idle' });
    expect(scene.fetch.mock.calls.flat()).toContain('/dst/data/anim/bandage.zip');
    expect(ground.components.hauntable).toBeDefined();

    const bandage = scene.inventory.getEntity(inventorySlotAddress(0))!;
    expect([bandage.prefab, bandage.components.stackable?.stacksize, bandage.components.healer?.health]).toEqual([
      BANDAGE_ID,
      3,
      HEALING_MEDLARGE,
    ]);
    expect(INVENTORY_ITEM_SPECS[BANDAGE_ID]?.maxStack).toBe(40);

    // componentactions.lua INVENTORY.healer heals the doer; a doer that cannot heal (a ghost) is offered nothing.
    expect(collectInventoryActions(bandage, doer, false)).toContain('HEAL');
    health.canheal = false;
    expect(collectInventoryActions(bandage, doer, false)).not.toContain('HEAL');
    health.canheal = true;

    health.DoDelta(-100);
    expect(createBufferedAction('HEAL', { doer, invobject: bandage }).do()).toBe(true);
    expect(health.currenthealth).toBe(80);
    expect(bandage.components.stackable?.stacksize).toBe(2);

    // USEITEM.healer on another creature with health; a dead one is not healed and keeps the poultice.
    expect(collectUseItemActions(bandage, doer, pig, false)).toContain('HEAL');
    pigHealth.DoDelta(-200);
    expect(createBufferedAction('HEAL', { doer, target: pig, invobject: bandage }).do()).toBe(true);
    expect([pigHealth.currenthealth, bandage.components.stackable?.stacksize]).toEqual([80, 1]);
    pigHealth.DoDelta(-pigHealth.currenthealth);
    expect(createBufferedAction('HEAL', { doer, target: pig, invobject: bandage }).do()).toBe(false);
    expect(bandage.components.stackable?.stacksize).toBe(1);

    let json = '';
    const before = scene.registry.exportRecords();
    expect(
      (
        await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: scene.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(saved.world.entities[BANDAGE_ID]).toEqual(before[BANDAGE_ID]);

    ground.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(`spawn:${BANDAGE_ID}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.healer?.health).toBe(HEALING_MEDLARGE);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(entity => entity.id === bandage.id)!;
      expect([kept.components.stackable?.stacksize, kept.components.healer?.health]).toEqual([1, HEALING_MEDLARGE]);

      // The last one is used up.
      expect(createBufferedAction('HEAL', { doer, invobject: bandage }).do()).toBe(true);
      expect(bandage.isRemoved).toBe(true);
      expect(scene.inventory.get(inventorySlotAddress(0))).toBeNull();
    } finally {
      restored.dispose();
    }
  } finally {
    pig.remove();
    doer.remove();
    scene.dispose();
  }
}, 60_000);

it('heals with the long action, or the medium one for a fasthealer', () => {
  // domediumaction goes straight on to dolongaction with a 0.5 s timeout.
  for (const [tags, seconds] of [
    [[], 1],
    [['fasthealer'], 0.5],
  ] as const) {
    const inventory = createInventoryStore([]);
    try {
      const player = wilsonPlayer(
        () => 1,
        inst => {
          for (const tag of tags) {
            inst.addTag(tag);
          }
          addComponent(inst, 'health', Health, 150);
        },
      );
      const doer = testPlayer({ entity: player, inventory });
      inventory.add(BANDAGE_ID, 1);
      const bandage = inventory.getEntity(inventorySlotAddress(0))!;
      const health = player.components.health as Health;
      health.DoDelta(-50);
      const before = health.currenthealth;
      expect(player.sg.pushBufferedAction(createBufferedAction('HEAL', { doer, invobject: bandage }))).toBe(true);
      expect(player.sg.stateName).toBe('dolongaction');
      scheduler.advance(seconds - 0.1);
      expect(health.currenthealth).toBe(before);
      scheduler.advance(0.2);
      expect(health.currenthealth).toBe(before + HEALING_MEDLARGE);
    } finally {
      inventory.dispose();
    }
  }
});
