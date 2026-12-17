import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { AnimState } from '@dontstarve-web/animation/animState';
import { smallHash } from '@dontstarve-web/animation/animationAssets';
import { backpackSlotAddress, equipmentSlotAddress, inventorySlotAddress } from '@dontstarve-web/inventory';
import { reskinEntity } from '@dontstarve-web/prefab/reskin_tool';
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

it('spawns and gives the sack, preserving equipment, skin and the last slot through c_save and reload', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  const player = new THREE.Group();
  const makeWorld = (inventory: ReturnType<typeof createPickupInventory>) =>
    new ItemWorldFixture(
      new THREE.Scene(),
      new THREE.PerspectiveCamera(),
      undefined,
      '/dst/data/databundles/images.zip',
      inventory,
      '/dst/data/anim',
      player,
    );
  const inventory = createPickupInventory();
  const world = makeWorld(inventory);
  const restoredInventory = createPickupInventory();
  const restoredWorld = makeWorld(restoredInventory);
  const registry = new EntityRegistry();
  const spawnPosition = new THREE.Vector3(3, 0, -6);
  const body = equipmentSlotAddress('body');
  const anim = new AnimState();
  const actor = {
    AnimState: anim,
    presentation: {},
    hasTag: () => true,
    getPosition: () => player.position,
    PushEvent: vi.fn(),
    AddChild() {},
    RemoveChild() {},
  };
  inventory.bindActor(actor);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(
      () => spawnPosition,
      () => 'spawn:sack',
    ),
  );

  try {
    expect(
      (
        await executeDebugCommand('c_spawn("krampus_sack"); c_give("krampus_sack"); c_give("log", 3)', inventory, id =>
          registry.spawn(id),
        )
      ).ok,
    ).toBe(true);
    const sack = world.entities.get('spawn:sack')!;
    expect(sack.position.toArray()).toEqual([3, 0, -6]);
    expect(sack.hasTag('backpack')).toBe(true);
    expect(sack.MiniMapEntity?.icon).toBe('krampus_sack.png');
    expect(sack.components.waterproofer?.GetEffectiveness()).toBe(0);
    expect(sack.setWet(true)).toBe(false);
    expect(sack.components.floater).toBeDefined();
    sack.components.hauntable!.DoHaunt(actor);
    expect(sack.components.inventoryphysics?.flying).toBe(true);
    sack.components.inventoryphysics!.Stop();
    expect(reskinEntity(sack)).toBe(true);
    const skin = sack.skinId!;
    expect(inventory.Equip(sack)).toBe(true);
    expect(actor.PushEvent).toHaveBeenCalledWith('equipskinneditem', skin);
    for (const symbol of ['backpack', 'swap_body']) {
      expect(anim.json.value.overrides.get(smallHash(symbol))?.sources.map(source => source.archive)).toEqual([
        `dynamic/${skin}.zip`,
        'swap_krampus_sack.zip',
      ]);
    }

    const container = sack.components.container!;
    const last = backpackSlotAddress(sack.id, 13, container.numslots);
    expect(container.numslots).toBe(14);
    expect(container.IsOpen()).toBe(true);
    const log = inventory.getEntity(inventorySlotAddress(1))!;
    expect(inventory.transfer(inventorySlotAddress(1), last, 3)).toBe(true);
    expect(inventory.Has('log', 3)).toBe(true);
    expect(inventory.transfer(inventorySlotAddress(0), backpackSlotAddress(sack.id, 12, 14), 1)).toBe(false);
    expect(
      world.drop(
        { ...SAVE_CATALOG.items.krampus_sack, ...sack.snapshot() },
        spawnPosition,
        () => inventory.Unequip('body') ?? false,
      ),
    ).toBe(true);
    expect(container.IsOpen()).toBe(false);
    expect(actor.PushEvent).toHaveBeenCalledWith('unequipskinneditem', skin);
    expect(anim.json.value.overrides.size).toBe(0);
    expect(inventory.Has('log')).toBe(false);
    expect(inventory.transfer(inventorySlotAddress(0), body, 1)).toBe(true);
    const worn = inventory.GetEquippedItem('body')!;

    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
          json = serializeSave(
            template,
            {
              entities: registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: { position: [0, 0, 0], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    loadSavedInventory(restoredInventory, saved, SAVE_CATALOG.recipes);
    restoredWorld.restoreEntities(saved.world.entities);
    expect(restoredWorld.exportEntities()).toEqual(world.exportEntities());
    const restored = restoredWorld.entities.get(sack.id)!;
    expect(restored.position.toArray()).toEqual([3, 0, -6]);
    expect(restored.skinId).toBe(skin);
    expect(restored.components.container!.GetItemInSlot(14)!.snapshot()).toEqual(log.snapshot());
    expect(restoredInventory.GetEquippedItem('body')!.snapshot()).toEqual(worn.snapshot());
    expect(restoredInventory.GetEquippedItem('body')!.components.container!.IsOpen()).toBe(true);
  } finally {
    registry.dispose();
    restoredWorld.dispose();
    inventory.dispose();
    restoredInventory.dispose();
    vi.unstubAllGlobals();
  }
});
