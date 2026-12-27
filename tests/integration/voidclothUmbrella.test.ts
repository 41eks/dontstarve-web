import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { ForgeRepair } from '../../packages/componets/src/forgerepair';
import type { AnimStateArt } from '../../packages/animation/src/animState';
import { SpriteResources } from '../../packages/display/src';
import type { ItemEntity } from '../../packages/inventory/src';
import { addComponent } from '../../packages/prefab/src/components';
import { createEquipmentViews } from '../../packages/prefab/src/equipmentVisual';
import { VOIDCLOTH_UMBRELLA_CONFIG as CONFIG } from '../../packages/prefab/src/generated/voidcloth_umbrella.schema';
import { fns_OnUmbrellaRanOut } from '../../packages/prefab/src/player_common';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { Update } from '../../packages/prefab/src/update';
import {
  VOIDCLOTH_UMBRELLA_DOME_FX_ID,
  VOIDCLOTH_UMBRELLA_ID,
  VOIDCLOTH_UMBRELLA_WAVE_FX_ID,
  voidclothUmbrellaFxPrefabs,
} from '../../packages/prefab/src/voidcloth_umbrella';
import { ColourAdder } from '../../packages/componets/src/colouradder';
import { bindWorldContent, createSignal, GetTime, scheduler } from '../../packages/signals/src';
import { executeDebugCommand } from '../../src/debugCommands';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { createItemConsoleScene } from '../fixtures/itemConsoleScene';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { playerStatsFixture } from '../fixtures/playerStatsFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestWorldSources } from '../fixtures/worldContentFixture';

const position = new THREE.Vector3(3, 0, -6);
const { maxFuel } = CONFIG.fueled;
const advance = (seconds: number) => scheduler.advanceTo(GetTime() + seconds);
const clipOf = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
const shadowOf = (inst: PrefabInstance) => {
  const shadow = inst.sprite.sprite.value.shadow;
  return shadow?.enabled ? [shadow.width, shadow.height] : undefined;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it('opens its rain dome on the ground, and saves an open one and a broken one', async () => {
  const scene = await createItemConsoleScene(position);
  scene.world.prefabs.register(voidclothUmbrellaFxPrefabs());
  const spy = vi.spyOn(scene.world.prefabs, 'spawn');
  try {
    const result = await executeDebugCommand(
      `c_spawn("${VOIDCLOTH_UMBRELLA_ID}"); c_give("${VOIDCLOTH_UMBRELLA_ID}", 2)`,
      scene.inventory,
      prefab => scene.registry.spawn(prefab),
    );
    expect(result.ok).toBe(true);
    const ground = scene.world.entities.get(`spawn:${VOIDCLOTH_UMBRELLA_ID}`)!;
    const { fueled, machine, raindome } = ground.components;
    expect(clipOf(ground).name).toBe('idle');
    expect(CONFIG.tags.every(tag => ground.hasTag(tag))).toBe(true);
    expect(shadowOf(ground)).toBeUndefined();

    // No display draws the scene, so a clip settles into the one queued behind it.
    const played = vi.spyOn(ground.AnimState, 'PlayAnimation');
    spy.mockClear();
    machine!.TurnOn();
    expect(spy.mock.calls.map(([prefab]) => prefab)).toEqual([
      VOIDCLOTH_UMBRELLA_WAVE_FX_ID,
      VOIDCLOTH_UMBRELLA_DOME_FX_ID,
    ]);
    expect(played.mock.calls).toEqual([['barrier_pre']]);
    expect(clipOf(ground)).toMatchObject({ name: 'barrier_loop', loop: true });
    expect(ground.hasTag('raindome')).toBe(true);
    expect(raindome!.enabled).toBe(true);
    expect(ground.components.inventoryitem.canbepickedup).toBe(false);
    expect(ground.components.sanityaura).toBeDefined();
    expect(shadowOf(ground)).toBeUndefined();
    advance(10);
    expect(shadowOf(ground)).toEqual(CONFIG.shadow.ground);
    expect(fueled!.currentfuel).toBeCloseTo(maxFuel - 15, 6);

    // One umbrella in the inventory is used up there: it breaks instead of going away.
    const broken = scene.inventory.FindItem(item => item.prefab === VOIDCLOTH_UMBRELLA_ID)!;
    broken.components.fueled!.MakeEmpty();
    expect([broken.isRemoved, broken.components.equippable]).toEqual([false, undefined]);
    expect(broken.hasTag('broken')).toBe(true);

    let json = '';
    const before = scene.registry.exportRecords();
    const saving = await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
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
    });
    expect(saving).toMatchObject({ ok: true });
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(saved.world.entities[VOIDCLOTH_UMBRELLA_ID]).toEqual(before[VOIDCLOTH_UMBRELLA_ID]);

    ground.remove();
    spy.mockClear();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(`spawn:${VOIDCLOTH_UMBRELLA_ID}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.machine!.IsOn()).toBe(true);
    expect(reloaded.components.raindome!.enabled).toBe(true);
    // turnon under POPULATING: the dome is open already, without its opening clip or fx.
    expect(clipOf(reloaded).name).toBe('barrier_loop');
    expect(shadowOf(reloaded)).toEqual(CONFIG.shadow.ground);
    expect(spy.mock.calls.map(([prefab]) => prefab)).toEqual([]);
    expect(reloaded.components.fueled!.currentfuel).toBeCloseTo(maxFuel - 15, 6);

    const closing = vi.spyOn(reloaded.AnimState, 'PlayAnimation');
    reloaded.components.machine!.TurnOff();
    expect(closing.mock.calls).toEqual([['barrier_pst']]);
    expect(clipOf(reloaded).name).toBe('idle');
    expect(reloaded.components.inventoryitem.canbepickedup).toBe(true);
    expect(reloaded.components.sanityaura).toBeUndefined();
    advance(1);
    expect(shadowOf(reloaded)).toBeUndefined();

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(item => item.id === broken.id)!;
      expect(kept.components.fueled!.currentfuel).toBe(0);
      expect([kept.components.equippable, kept.hasTag('broken')]).toEqual([undefined, true]);
      const whole = restored.FindItem(item => item.prefab === VOIDCLOTH_UMBRELLA_ID && item !== kept)!;
      expect(whole.components.fueled!.currentfuel).toBe(maxFuel);
      expect(whole.components.equippable).toBeDefined();
    } finally {
      restored.dispose();
    }
  } finally {
    spy.mockRestore();
    scene.dispose();
  }
}, 60_000);

it('shelters its holder, breaks in the hand and works again once repaired', () => {
  const isacidraining = createSignal(false);
  const unbind = bindWorldContent({ ...createTestWorldSources(), rainRate: createSignal(1), isacidraining });
  const inventory = createPickupInventory();
  const player = playerStatsFixture({});
  const doer = testPlayer({ entity: player, inventory });
  player.AddDynamicShadow().SetSize(1.3, 0.6);
  addComponent(player, 'colouradder', ColourAdder);
  doer.OpenEquipmentView = createEquipmentViews(player, {
    sprite: { sprite: player.sprite, art: {} as AnimStateArt },
    assets: {} as never,
    hats: { sprites: new SpriteResources() } as never,
    lightParent: player,
  });
  const ranOut: unknown[] = [];
  player.ListenForEvent('umbrellaranout', (_inst, data) => ranOut.push([data, inventory.GetEquippedItem('hand')]));
  player.ListenForEvent('umbrellaranout', fns_OnUmbrellaRanOut);
  try {
    inventory.add(VOIDCLOTH_UMBRELLA_ID, 2);
    const first = inventory.FindItem(item => item.prefab === VOIDCLOTH_UMBRELLA_ID)!;
    expect(inventory.EquipFromInventory(first)).toBe(true);
    const second = inventory.FindItem(item => item.prefab === VOIDCLOTH_UMBRELLA_ID && item !== first)!;
    expect(player.components.moisture!.GetMoistureRate()).toBe(0);
    expect(shadowOf(player)).toEqual(CONFIG.shadow.equipped);

    // voidcloth_umbrella_fx and its frames in front take the holder's added colour.
    const fx = player.highlightchildren!;
    expect(fx.map(inst => clipOf(inst).name)).toEqual([CONFIG.fx.clip, CONFIG.fx.clip]);
    player.components.colouradder!.PushColour('test', 1, 0, 0, 0);
    expect(fx.map(inst => inst.sprite.sprite.value.tint?.add)).toEqual([
      [1, 0, 0],
      [1, 0, 0],
    ]);

    const fueled = first.components.fueled!;
    fueled.InitializeFuelLevel(10);
    advance(4);
    expect(fueled.currentfuel).toBeCloseTo(6, 6);
    isacidraining.set(true);
    advance(3);
    expect(fueled.currentfuel).toBeCloseTo(9, 6);
    isacidraining.set(false);

    advance(9);
    expect(fueled.IsEmpty()).toBe(true);
    expect(first.isRemoved).toBe(false);
    expect(first.components.equippable).toBeUndefined();
    expect(first.components.inventoryitem.owner).toBe(player);
    expect(ranOut).toEqual([[{ prefab: VOIDCLOTH_UMBRELLA_ID, equipslot: 'hand' }, null]]);
    expect(inventory.GetEquippedItem('hand')).toBe(second);

    const kit = inventory.entities.construct({ itemId: 'lunarplant_kit', count: 1 });
    const forgerepair = addComponent(kit, 'forgerepair', ForgeRepair<ItemEntity>);
    forgerepair.SetRepairMaterial(CONFIG.repairMaterial);
    expect(first.components.forgerepairable!.Repair(doer, kit)).toBe(true);
    expect(fueled.currentfuel).toBe(maxFuel);
    expect([first.components.equippable !== undefined, first.hasTag('broken')]).toEqual([true, false]);
    inventory.Unequip('hand');
    expect(inventory.EquipFromInventory(first)).toBe(true);
    expect(player.highlightchildren).toHaveLength(2);

    inventory.Unequip('hand');
    expect(player.highlightchildren).toEqual([]);
    expect(shadowOf(player)).toEqual(CONFIG.shadow.unequipped);
  } finally {
    player.remove();
    inventory.dispose();
    unbind();
    Update(0);
  }
});
