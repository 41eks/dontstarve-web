import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { LUNARPLANT_KIT_CONFIG as CONFIG } from '../../packages/prefab/src/generated/lunarplant_kit.schema';
import { PICKAXE_LUNARPLANT_CONFIG as PICKAXE } from '../../packages/prefab/src/generated/pickaxe_lunarplant.schema';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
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
    inventory,
    '/dst/data/anim',
    player,
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry([], undefined, () => position);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(prefab => `spawn:${prefab}`),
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

it('repairs a broken lunarplant tool with ACTIONS.REPAIR, spends one kit and round-trips through c_save', async () => {
  const scene = await setup();
  const doer = testPlayer({ inventory: scene.inventory });
  try {
    expect(
      await executeDebugCommand(
        `c_spawn("${CONFIG.prefab}"); c_give("${CONFIG.prefab}", 3); c_give("${PICKAXE.prefab}")`,
        scene.inventory,
        prefab => scene.registry.spawn(prefab),
      ),
    ).toMatchObject({ ok: true });
    const ground = scene.world.entities.get(`spawn:${CONFIG.prefab}`)!;
    await vi.waitFor(() => expect(ground.sprite.loaded).toBe(true));
    expect(ground.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips[CONFIG.idle].name, loop: CONFIG.loop });
    expect(scene.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);
    expect(ground.hasTag(`forgerepair_${CONFIG.repairMaterial}`)).toBe(true);

    const kit = scene.inventory.getEntity(inventorySlotAddress(0))!;
    const pickaxe = scene.inventory.getEntity(inventorySlotAddress(1))!;
    expect([kit.prefab, kit.components.stackable?.stacksize, pickaxe.prefab]).toEqual([
      CONFIG.prefab,
      3,
      PICKAXE.prefab,
    ]);
    expect(kit.hasTag(`forgerepair_${CONFIG.repairMaterial}`)).toBe(true);
    expect(INVENTORY_ITEM_SPECS[CONFIG.prefab]?.maxStack).toBe(CONFIG.stackSize);

    // componentactions.lua USEITEM.forgerepair: right click only, and only once the target is repairable.
    expect(collectUseItemActions(kit, doer, pickaxe, true)).not.toContain('REPAIR');
    pickaxe.components.finiteuses.use(pickaxe.components.finiteuses.GetUses());
    expect(pickaxe.hasTag(PICKAXE.broken.tag)).toBe(true);
    expect(collectUseItemActions(kit, doer, pickaxe, false)).not.toContain('REPAIR');
    expect(collectUseItemActions(kit, doer, pickaxe, true)).toContain('REPAIR');

    const events = vi.spyOn(doer, 'PushEvent');
    const repair = () => createBufferedAction('REPAIR', { doer, target: pickaxe, invobject: kit }).do();
    expect(repair()).toBe(true);
    expect(pickaxe.components.finiteuses.GetUses()).toBe(PICKAXE.uses);
    expect(pickaxe.hasTag(PICKAXE.broken.tag)).toBe(false);
    expect(pickaxe.components.equippable?.equipslot).toBe('hand');
    expect(kit.components.stackable?.stacksize).toBe(2);
    // forge_repair_kits.lua OnRepaired: the doer's one event.
    expect(events.mock.calls.filter(([name]) => name === CONFIG.repairedEvent)).toEqual([[CONFIG.repairedEvent]]);
    // Full uses: forgerepairable:Repair refuses before OnRepair spends a kit.
    expect(repair()).toBe(false);
    expect(kit.components.stackable?.stacksize).toBe(2);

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
    expect(saved.world.entities[CONFIG.prefab]).toEqual(before[CONFIG.prefab]);

    ground.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(`spawn:${CONFIG.prefab}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.hasTag(`forgerepair_${CONFIG.repairMaterial}`)).toBe(true);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(entity => entity.id === kit.id)!;
      expect(kept.components.stackable?.stacksize).toBe(2);
      expect(kept.components.forgerepair?.repairmaterial).toBe(CONFIG.repairMaterial);
    } finally {
      restored.dispose();
    }
  } finally {
    doer.remove();
    scene.dispose();
  }
}, 60_000);

it('replays the recorded OnRepaired: the doer hears the one event Lua pushed', async () => {
  const snapshot = JSON.parse(
    await readFile(new URL('../../tools/profile/snapshots/lunarplant_kit.json', import.meta.url), 'utf8'),
  ) as {
    recordings: { entity: number; operations: { entity: number; target: string; name: string; args: unknown[] }[] }[];
  };
  const master = snapshot.recordings[1]!;
  const lua = master.operations
    .filter(op => op.entity !== master.entity && op.target === 'inst' && op.name === 'PushEvent')
    .map(op => op.args);
  const scene = await setup();
  const doer = testPlayer({ inventory: scene.inventory });
  try {
    await executeDebugCommand(`c_give("${CONFIG.prefab}"); c_give("${PICKAXE.prefab}")`, scene.inventory);
    const kit = scene.inventory.getEntity(inventorySlotAddress(0))!;
    const pickaxe = scene.inventory.getEntity(inventorySlotAddress(1))!;
    pickaxe.components.finiteuses.use(1);
    const events = vi.spyOn(doer, 'PushEvent');
    expect(kit.components.forgerepair!.OnRepair(pickaxe, doer)).toBe(true);
    // The recording's kit is in no inventory; this one leaves the doer's slot as it is spent (inventory.lua RemoveItem).
    expect(events.mock.calls.filter(([event]) => event !== 'itemlose')).toEqual(lua);
    // A stack of one is spent whole.
    expect(kit.isRemoved).toBe(true);
  } finally {
    doer.remove();
    scene.dispose();
  }
});
