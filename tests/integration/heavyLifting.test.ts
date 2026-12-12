import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { equipmentSlotAddress, inventorySlotAddress, ItemEntity } from '../../packages/inventory/src';
import { MOON_ALTAR_CROWN_CONFIG as CONFIG } from '../../packages/prefab/src/moon_altar_pieces';
import { GetSpeedMultiplier, playDrop } from '../../packages/prefab/src/player_common';
import type { SavedTransform } from '../../packages/prefab/src/saveRecord';
import { createBufferedAction } from '../../packages/stategraphs/src';
import { HeavyLiftingActionFilter } from '../../packages/stategraphs/src/actions';
import { collectSceneActions } from '../../packages/stategraphs/src/componentactions';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { advancePlayer, createPlayerPrefab } from '../fixtures/playerVisual';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };
const bodySlot = equipmentSlotAddress('body');

async function setup() {
  const unbind = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  const inventory = createPickupInventory();
  const scheduler = new GameTimeScheduler();
  const worldContent = bindTestWorld(scheduler, area.query);
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
    scheduler,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
    undefined,
    undefined,
    worldContent.getWatchWorldContent,
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  return {
    inventory,
    registry,
    scheduler,
    async command(text: string, save?: () => void) {
      return executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save);
    },
    crown(id?: string) {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(CONFIG.prefab).next().value;
      if (!(inst instanceof ItemEntity)) {
        throw new Error('Expected a moon_altar_crown in the shared manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      world.dispose();
      inventory.dispose();
      worldContent.unbind();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('lifts, carries and puts down the crown through SGwilson heavy lifting', async () => {
  const context = await setup();
  try {
    vi.stubGlobal('window', new EventTarget());
    expect((await context.command(`c_spawn("${CONFIG.prefab}")`)).ok).toBe(true);
    const crown = context.crown();
    expect(crown.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(crown.components.heavyobstaclephysics?.IsObstacle()).toBe(true);
    expect(crown.components.inventoryitem.cangoincontainer).toBe(false);

    const { instance } = await createPlayerPrefab('/dst/data/anim', new World(), { scheduler: context.scheduler });
    const doer = testPlayer({ entity: instance, inventory: context.inventory, position });
    const picker = { PushActionFilter: vi.fn(), PopActionFilter: vi.fn() };
    instance.components.playeractionpicker = picker;
    const overrides = vi.spyOn(instance.AnimState, 'OverrideSymbol');
    const cleared = vi.spyOn(instance.AnimState, 'ClearOverrideSymbol');
    const played = vi.spyOn(instance.AnimState, 'PlayAnimation');
    const clips = () => played.mock.calls.splice(0).map(([name, loop]) => ({ name, loop: !!loop }));
    const frames = (count: number) => {
      for (let i = 0; i < count; i++) {
        advancePlayer(instance, 1 / 30);
      }
    };

    // A heavy item is only picked up with the right button.
    expect(collectSceneActions(crown, doer, false)).not.toContain('PICKUP');
    expect(collectSceneActions(crown, doer, true)).toContain('PICKUP');
    expect(instance.sg.pushBufferedAction(createBufferedAction('PICKUP', { doer, target: crown }))).toBe(true);
    expect(instance.sg.stateName).toBe('doshortaction');
    clips();
    // PICKUP.fn equips the piece in the body slot: inventory.heavylifting, then SGwilson's equip handler lifts it.
    frames(7);
    expect(context.inventory.getEntity(bodySlot)).toBe(crown);
    expect(context.inventory.IsHeavyLifting()).toBe(true);
    expect(crown.components.heavyobstaclephysics?.IsItem()).toBe(true);
    expect(instance.sg.stateName).toBe('heavylifting_start');
    expect(clips().at(-1)).toEqual({ name: 'heavy_pickup_pst', loop: false });
    expect(overrides).toHaveBeenCalledWith(
      CONFIG.carrierSymbol.symbol,
      CONFIG.carrierSymbol.build,
      CONFIG.carrierSymbol.sourceSymbol,
    );
    // Only encumbered_valid actions are offered while carrying, and there is nothing to attack.
    expect(picker.PushActionFilter).toHaveBeenCalledWith(HeavyLiftingActionFilter, 10);
    expect(HeavyLiftingActionFilter({ action: 'DROP' })).toBe(true);
    expect(HeavyLiftingActionFilter({ action: 'PICKUP' })).toBe(false);
    expect(instance.components.playercontroller?.getAttackTarget(true)).toBeUndefined();
    expect(GetSpeedMultiplier(instance)).toBe(CONFIG.walkspeedmult);

    // animover: the carrier idles and walks with the heavy clips, and neither emotes nor slips.
    frames(60);
    expect(instance.sg.stateName).toBe('idle');
    expect(clips()).toContainEqual({ name: 'heavy_idle', loop: true });
    expect(instance.sg.canEmote()).toBe(false);
    instance.sg.requestMovement('run');
    expect(instance.sg.hasStateTag('noslip')).toBe(true);
    expect(clips()).toEqual([{ name: 'heavy_walk', loop: true }]);
    instance.sg.requestMovement('idle');
    clips();

    // DROP while carrying is heavylifting_drop, which puts the piece down at frame 10; its unequip ends in
    // heavylifting_stop and the piece becomes an obstacle half a second after it lands.
    expect(playDrop(instance, () => (context.inventory.DropItem(crown, position.clone()), true))).toBe(true);
    expect(instance.sg.stateName).toBe('heavylifting_drop');
    expect(clips()).toEqual([{ name: 'heavy_item_hat', loop: false }]);
    frames(11);
    expect(context.inventory.getEntity(bodySlot)).toBeNull();
    expect(context.inventory.IsHeavyLifting()).toBe(false);
    expect(cleared).toHaveBeenCalledWith(CONFIG.carrierSymbol.symbol);
    expect(picker.PopActionFilter).toHaveBeenLastCalledWith(HeavyLiftingActionFilter);
    expect(instance.sg.stateName).toBe('heavylifting_stop');
    expect(crown.inlimbo).toBe(false);
    context.scheduler.advance(0.5);
    expect(crown.components.heavyobstaclephysics?.IsObstacle()).toBe(true);
    frames(10);
    expect(instance.sg.stateName).toBe('idle');

    // A hand item equipped over the carried piece drops it: inventory.lua Equip's heavy-lifting rule.
    expect(instance.sg.pushBufferedAction(createBufferedAction('PICKUP', { doer, target: crown }))).toBe(true);
    frames(80);
    expect(context.inventory.IsHeavyLifting()).toBe(true);
    expect((await context.command('c_give("axe")')).ok).toBe(true);
    const axe = context.inventory.getEntity(inventorySlotAddress(0));
    expect(axe && context.inventory.EquipFromInventory(axe)).toBe(true);
    expect(context.inventory.getEntity(equipmentSlotAddress('hand'))).toBe(axe);
    expect([context.inventory.getEntity(bodySlot), crown.inlimbo]).toEqual([null, false]);
    expect(context.inventory.IsHeavyLifting()).toBe(false);
    expect(picker.PopActionFilter).toHaveBeenLastCalledWith(HeavyLiftingActionFilter);
  } finally {
    context.dispose();
  }
});

it('keeps a spawned and a carried crown through c_save', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    // No inventory slot takes a piece that cannot go in a container, so c_give refuses it.
    expect((await context.command(`c_give("${CONFIG.prefab}")`)).ok).toBe(false);
    expect(context.inventory.exportSaved().inventory.items).toEqual({});
    expect((await context.command(`c_spawn("${CONFIG.prefab}"); c_spawn("${CONFIG.prefab}")`)).ok).toBe(true);
    const [ground, carried] = [...context.registry.exportRecords()[CONFIG.prefab]!].map(record =>
      context.crown(record.id),
    );
    expect(context.inventory.Equip(carried!)).toBe(true);
    expect(context.inventory.IsHeavyLifting()).toBe(true);

    let json = '';
    const saved = await context.command('c_save()', () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: context.registry.exportRecords(),
          inventory: context.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: transform,
        },
        SAVE_CATALOG,
      );
    });
    expect(saved.ok).toBe(true);
    const save = deserializeSave(json, SAVE_CATALOG);
    await restored.registry.restoreAll(save.world.entities);
    loadSavedInventory(restored.inventory, save, SAVE_CATALOG.recipes);
    const restoredGround = restored.crown(ground!.entityId);
    expect(restoredGround.position.toArray()).toEqual(position.toArray());
    expect(restoredGround.components.heavyobstaclephysics?.IsObstacle()).toBe(true);
    const worn = restored.inventory.getEntity(bodySlot);
    expect(worn?.prefab).toBe(CONFIG.prefab);
    expect(worn?.id).toBe(carried!.id);
    expect(worn?.hasTag('heavy')).toBe(true);
    expect(restored.inventory.IsHeavyLifting()).toBe(true);
  } finally {
    restored.dispose();
    context.dispose();
  }
});
