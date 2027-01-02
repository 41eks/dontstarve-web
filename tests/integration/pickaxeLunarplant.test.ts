import { worldMap } from '../fixtures/worldMap';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import type { CombatInst } from '../../packages/componets/src/combat';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { Workable } from '../../packages/componets/src/workable';
import { prefabDisplay } from '../../packages/display/src';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { addComponent } from '../../packages/prefab/src/components';
import { LUNARPLANT_KIT_CONFIG as KIT } from '../../packages/prefab/src/generated/lunarplant_kit.schema';
import { PICKAXE_LUNARPLANT_CONFIG as CONFIG } from '../../packages/prefab/src/generated/pickaxe_lunarplant.schema';
import { performToolWork } from '../../packages/stategraphs/src/componentactions';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { entityOf } from '../fixtures/entityFixture';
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

it('loads a saved broken pickaxe, keeps it broken through tile sleep and floating, and repairs it', async () => {
  const scene = await setup();
  try {
    const id = 'saved:pickaxe_lunarplant';
    const model = scene.world.restore(CONFIG.prefab, {
      id,
      transform: { position: [position.x, position.y, position.z], rotationY: 0 },
      components: { finiteuses: { uses: 0 } },
    });
    const item = scene.world.entities.get(id)!;
    const display = prefabDisplay(model)!;
    const state = () => item.sprite.sprite.value;
    await vi.waitFor(() => expect(item.sprite.loaded).toBe(true));
    // finiteuses:OnLoad's SetUses(0) runs MakeForgeRepairable's _onbroken: OnBroken.
    expect(state().clip).toMatchObject({ name: CONFIG.clips.broken.name, loop: false });
    expect(state().source).toMatchObject({ bank: CONFIG.bank, buildArchive: CONFIG.archive });
    expect(item.hasTag(CONFIG.broken.tag)).toBe(true);
    expect(item.hasTag('show_broken_ui')).toBe(true);
    expect(item.hasTag('usesdepleted')).toBe(true);
    expect(item.hasTag(`forgerepairable_${CONFIG.repairMaterial}`)).toBe(true);
    for (const tag of ['tool', 'weapon', 'HAMMER_tool', 'MINE_tool']) {
      expect(item.hasTag(tag)).toBe(false);
    }
    expect(CONFIG.broken.removedComponents.map(name => item.components[name])).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(item.components.inspectable?.nameoverride).toBe(CONFIG.broken.nameoverride);
    expect(scene.fetch.mock.calls.flat()).toContain('/dst/data/anim/pickaxe_lunarplant.zip');

    // SetIsBroken(true): the broken float symbol and its own bank and anim to return to.
    const floater = item.components.floater!;
    expect(floater.size).toBe(CONFIG.broken.floater.size);
    worldMap({ IsOceanAtPoint: () => true });
    const override = vi.spyOn(item.sprite, 'setSymbolOverride');
    floater.OnLandedServer();
    expect(state().clip.name).toBe(CONFIG.floating.clips.left.name);
    expect(state().frame).toBe(Math.abs(CONFIG.broken.floater.bankSwap.floatIndex));
    expect(override).toHaveBeenCalledWith(
      CONFIG.floating.symbol,
      CONFIG.archive,
      CONFIG.broken.floater.bankSwap.symbol,
    );
    await vi.waitFor(() => {
      display.update(0);
      expect(display.drawing).toMatchObject({ by: 'own', because: 'composites' });
    });
    floater.OnNoLongerLandedServer();
    expect(state().clip).toMatchObject({ name: CONFIG.clips.broken.name });

    await scene.area.visit(new THREE.Vector3(250, 0, 250));
    await vi.waitFor(() => expect(item.status.value).toBe('asleep'));
    await scene.area.visit(position);
    await vi.waitFor(() => expect(item.status.value).toBe('active'));
    expect(state().clip.name).toBe(CONFIG.clips.broken.name);
    expect(item.hasTag(CONFIG.broken.tag)).toBe(true);

    // ACTIONS.REPAIR with a lunarplant_kit: forgerepairable:Repair, the kit's OnRepair, then OnRepaired.
    const forgerepairable = item.components.forgerepairable!;
    const doer = { PushEvent: vi.fn() };
    scene.world.restore(KIT.prefab, {
      id: 'saved:lunarplant_kit',
      transform: { position: [position.x, position.y, position.z], rotationY: 0 },
      components: { stackable: { stack: 2 } },
    });
    const kit = scene.world.entities.get('saved:lunarplant_kit')!;
    expect(forgerepairable.Repair(doer, { components: {} })).toBe(false);
    expect(forgerepairable.Repair(doer, kit)).toBe(true);
    expect(kit.components.stackable.stacksize).toBe(1);
    expect(item.components.finiteuses.GetUses()).toBe(CONFIG.uses);
    expect(state().clip.name).toBe(CONFIG.clips.idle.name);
    expect(item.hasTag(CONFIG.broken.tag)).toBe(false);
    expect(item.hasTag(`forgerepairable_${CONFIG.repairMaterial}`)).toBe(false);
    expect(['tool', 'weapon', 'HAMMER_tool', 'MINE_tool'].every(tag => item.hasTag(tag))).toBe(true);
    expect(item.components.equippable?.equipslot).toBe('hand');
    expect(item.components.inspectable?.nameoverride).toBeUndefined();
    expect(floater.float_index).toBe(CONFIG.floater.bankSwap.floatIndex);
    expect(floater.size).toBe(CONFIG.floater.size);
    // Not repairable at full uses.
    expect(forgerepairable.Repair(doer, kit)).toBe(false);
  } finally {
    scene.dispose();
  }
});

it('works, takes the set bonus, breaks out of the hand and round-trips through c_save', async () => {
  const scene = await setup();
  const owner = testPlayer({ inventory: scene.inventory });
  try {
    expect(
      await executeDebugCommand(`c_spawn("${CONFIG.prefab}"); c_give("${CONFIG.prefab}")`, scene.inventory, prefab =>
        scene.registry.spawn(prefab),
      ),
    ).toMatchObject({ ok: true });
    const ground = scene.world.entities.get(`spawn:${CONFIG.prefab}`)!;
    expect(ground.sprite.sprite.value.clip.name).toBe(CONFIG.clips.idle.name);
    const item = scene.inventory.getEntity(inventorySlotAddress(0))!;
    expect(item.prefab).toBe(CONFIG.prefab);

    // The hat on first, then the pickaxe: onequip's SetBuffOwner finds it.
    scene.inventory.add(CONFIG.setBonus.hat, 1);
    expect(scene.inventory.EquipFromInventory(scene.inventory.getEntity(inventorySlotAddress(1))!)).toBe(true);
    expect(scene.inventory.EquipFromInventory(item)).toBe(true);
    const weapon = item.components.weapon!;
    const planar = item.components.planardamage!;
    const target: CombatInst = {
      components: {},
      getPosition: () => position,
      getPhysicsRadius: () => 0,
      hasTag: tag => tag === CONFIG.weapon.bonusTag,
    };
    expect(weapon.GetDamage(undefined, undefined)).toBeCloseTo(CONFIG.weapon.damage * CONFIG.setBonus.damageMult);
    expect(weapon.GetDamage(undefined, target)).toBeCloseTo(
      CONFIG.weapon.damage * CONFIG.setBonus.damageMult * CONFIG.weapon.bonus,
    );
    expect(planar.GetDamage()).toBe(CONFIG.weapon.planarDamage + CONFIG.setBonus.planarBonus);
    // The owner's head unequip ends the bonus; the hat back restores it.
    const hat = scene.inventory.Unequip('head')!;
    expect(weapon.GetDamage(undefined, undefined)).toBe(CONFIG.weapon.damage);
    expect(planar.GetDamage()).toBe(CONFIG.weapon.planarDamage);
    expect(scene.inventory.Equip(hat)).toBe(true);
    expect(planar.GetDamage()).toBe(CONFIG.weapon.planarDamage + CONFIG.setBonus.planarBonus);

    const rock = entityOf(new THREE.Group(), 'work_target');
    const workable = addComponent(rock, 'workable', Workable);
    try {
      workable.SetWorkAction('MINE');
      workable.SetWorkLeft(10);
      workable.SetRequiresToughWork(true);
      expect(performToolWork('MINE', rock, owner, item)).toBe(true);
      expect(workable.GetWorkLeft()).toBeCloseTo(10 - CONFIG.efficiency.MINE);
      expect(item.components.finiteuses.GetUses()).toBeCloseTo(CONFIG.uses - CONFIG.consumption.MINE);
      workable.SetWorkAction('HAMMER');
      workable.SetWorkLeft(10);
      expect(performToolWork('HAMMER', rock, owner, item)).toBe(true);
      expect(item.components.finiteuses.GetUses()).toBeCloseTo(
        CONFIG.uses - CONFIG.consumption.MINE - CONFIG.consumption.HAMMER,
      );
    } finally {
      rock.remove();
    }

    // The last use: _onbroken unequips it into the inventory, then OnBroken; unequipping dropped the bonus.
    expect(item.components.finiteuses.use(item.components.finiteuses.GetUses())).toBe(true);
    expect(scene.inventory.GetEquippedItem('hand')).toBeNull();
    expect(item.isRemoved).toBe(false);
    expect(item.components.inventoryitem.slot?.address).toEqual(inventorySlotAddress(0));
    expect(item.hasTag(CONFIG.broken.tag)).toBe(true);
    expect(item.components.weapon).toBeUndefined();
    expect(planar.GetDamage()).toBe(CONFIG.weapon.planarDamage);
    expect(scene.inventory.EquipFromInventory(item)).toBe(false);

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
    expect(Object.values(saved.players.local.inventory.items)).toContainEqual(
      expect.objectContaining({ id: item.id, prefab: CONFIG.prefab, components: { finiteuses: { uses: 0 } } }),
    );

    ground.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(`spawn:${CONFIG.prefab}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.finiteuses.GetUses()).toBe(CONFIG.uses);
    expect(reloaded.sprite.sprite.value.clip.name).toBe(CONFIG.clips.idle.name);
    expect(reloaded.hasTag(CONFIG.broken.tag)).toBe(false);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const broken = restored.FindItem(entity => entity.id === item.id)!;
      expect(broken.components.finiteuses.GetUses()).toBe(0);
      expect(broken.hasTag(CONFIG.broken.tag)).toBe(true);
      expect(broken.components.equippable).toBeUndefined();
      expect(broken.components.forgerepairable?.repairmaterial.value).toBe(CONFIG.repairMaterial);
    } finally {
      restored.dispose();
    }
  } finally {
    owner.remove();
    scene.dispose();
  }
}, 60_000);

interface RecordedOperation {
  readonly target: string;
  readonly name: string;
  readonly args: readonly unknown[];
}

it('replays the recorded set-bonus owner events with the Lua damage and planar bonus sequence', async () => {
  const snapshot = JSON.parse(
    await readFile(new URL('../../tools/profile/snapshots/pickaxe_lunarplant.json', import.meta.url), 'utf8'),
  ) as {
    recordings: {
      scenario: { equip: { ownerEvents: [string, { item?: { prefab: string }; eslot: string }][] } };
      operations: RecordedOperation[];
    }[];
  };
  const master = snapshot.recordings[1];
  // Lua after fn's SetDamage: onequip with the hat on, the owner events, then onunequip. AddBonus(src, bonus, key) and
  // RemoveBonus(src, key) keep their bonus and key.
  const recorded = master.operations
    .filter(op => ['components.weapon', 'components.planardamage'].includes(op.target) && op.name !== 'SetBaseDamage')
    .slice(1)
    .map(op => [op.name, op.name === 'SetDamage' ? op.args[0] : op.args[1]]);

  const inventory = createPickupInventory();
  const owner = testPlayer({ inventory });
  try {
    inventory.add(CONFIG.setBonus.hat, 1);
    expect(inventory.EquipFromInventory(inventory.getEntity(inventorySlotAddress(0))!)).toBe(true);
    inventory.add(CONFIG.prefab, 1);
    const item = inventory.getEntity(inventorySlotAddress(0))!;
    const replayed: unknown[][] = [];
    const weapon = item.components.weapon!;
    const planar = item.components.planardamage!;
    const setDamage = weapon.SetDamage.bind(weapon);
    vi.spyOn(weapon, 'SetDamage').mockImplementation(damage => {
      replayed.push(['SetDamage', damage]);
      setDamage(damage);
    });
    const addBonus = planar.AddBonus.bind(planar);
    vi.spyOn(planar, 'AddBonus').mockImplementation((src, bonus, key) => {
      replayed.push(['AddBonus', bonus]);
      addBonus(src, bonus, key);
    });
    const removeBonus = planar.RemoveBonus.bind(planar);
    vi.spyOn(planar, 'RemoveBonus').mockImplementation((src, key) => {
      replayed.push(['RemoveBonus', key]);
      removeBonus(src, key);
    });

    expect(inventory.EquipFromInventory(item)).toBe(true);
    // The player inventory names EQUIPSLOTS.HEAD / BODY by key in its events.
    for (const [name, data] of master.scenario.equip.ownerEvents) {
      owner.PushEvent(name, { ...data, eslot: data.eslot.toUpperCase() });
    }
    expect(inventory.Unequip('hand')).toBe(item);
    expect(replayed).toEqual(recorded);
    expect(planar.GetDamage()).toBe(CONFIG.weapon.planarDamage);
  } finally {
    owner.remove();
    inventory.dispose();
  }
});
