import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { addComponent } from '../src/components';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { inventorySlotAddress, type ItemEntity } from '../../inventory/src';
import { getActionString } from '../../stategraphs/src/actions';
import { ACTION_FNS } from '../../stategraphs/src/actionfns';
import { collectUseItemActions } from '../../stategraphs/src/componentactions';
import { FURNITURE_TABLE_IDS, FurnitureTableInstance, type FurnitureTableId } from '../src/furniture_tables';
import { STONE_TABLE_ROUND_CONFIG } from '../src/generated/stone_table_round.schema';
import { WOOD_TABLE_SQUARE_CONFIG } from '../src/generated/wood_table_square.schema';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import * as sound from '../src/sound';
import { FireFxHost } from '../src/treeFire';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { definePrefabIds } from '../src/prefabRegistration';
import { ITEM_PREFAB_IDS, PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';

const VASE = 'ruinsrelic_vase';
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** The buildings and the ground items of one scene, behind one registry as the application has them. */
function setup() {
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene),
    awake = createSignal(true),
    fire = FireFxHost.create(),
    inventory = createPickupInventory();
  const collapse = vi.fn(),
    dropLoot = vi.fn();
  const items = new ItemWorldFixture(scene, null!, null, inventory, '/dst/data/anim', new THREE.Object3D(), {}, {
    tickingarea: () => createMemo(() => awake.get()),
  } as never);
  mockWorldFx({ collapse });
  const world = {
    scene,
    player: new THREE.Object3D(),
    ground: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    renderer: { domElement: new EventTarget() },
    fire,
    dropLoot,
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
  } as unknown as WorldContext;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const placement = new PlaceableBuildingPlacement(world, () => true, undefined, prefabs);
  const registry = new EntityRegistry([], prefabs, () => new THREE.Vector3(3, 0, -6));
  registry.register(PREFAB_DEFINITIONS.buildings, {
    restore: (id, record) => placement.spawnFromSave(id, record),
    debugSpawn: (id, position) => placement.spawn(id, position),
    exportRecords: () => placement.exportRecords(),
    dispose: () => placement.dispose(),
  });
  registry.register(definePrefabIds(ITEM_PREFAB_IDS, [VASE]) as never, items.registration() as never);
  const table = (id: FurnitureTableId) => {
    const [inst] = prefabs.instances(id);
    expect(inst).toBeInstanceOf(FurnitureTableInstance);
    return inst as FurnitureTableInstance;
  };
  return {
    awake,
    inventory,
    items,
    registry,
    collapse,
    table,
    spawn: async (id: FurnitureTableId) => {
      expect((await executeDebugCommand(`c_spawn("${id}")`, inventory, prefab => registry.spawn(prefab))).ok).toBe(
        true,
      );
      return table(id);
    },
    vase: () => items.spawnGroundItem({ ...SAVE_CATALOG.items[VASE], itemId: VASE, count: 1 }, new THREE.Vector3()),
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      fire.dispose();
      inventory.dispose();
    },
  };
}

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const record = (id: string, components: EntitySaveRecord['components'], skinname?: string): EntitySaveRecord => ({
  id,
  transform: { position: [1, 0, 2], rotationY: 0 },
  components,
  ...(skinname ? { skinname } : {}),
});

it('loads the tables with their Lua clip, tags, facings and art, and keeps them through a tile sleep', async () => {
  const s = setup();
  try {
    await s.registry.restoreAll({
      wood_table_square: [record('square', { building: {}, savedrotation: { rotation: 90 } })],
      wood_table_round: [record('round', { building: {}, savedrotation: { rotation: 90 } })],
      stone_table_round: [record('shell', { building: {} }, 'stonetable_round_shell')],
    });
    const square = s.table('wood_table_square'),
      round = s.table('wood_table_round'),
      shell = s.table('stone_table_round');
    const json = square.sprite.sprite.value;
    expect(json).toMatchObject({ clip: { name: 'idle', loop: false }, queue: [], behindFoot: true, facingMode: 4 });
    expect(json.facingRotation).toBeCloseTo(90);
    // SetNoFaced keeps the saved rotation on the transform only.
    expect(round.transform.rotation).toBeCloseTo(90);
    expect(round.sprite.sprite.value.facingRotation).toBeUndefined();
    // stone_table_round_init_fn(inst, "stonetable_round_shell", 8); clearing the skin faces the camera again.
    expect(STONE_TABLE_ROUND_CONFIG.skinFacings.stonetable_round_shell).toBe(8);
    expect(shell.sprite.sprite.value).toMatchObject({ facingMode: 8, facingRotation: 0 });
    shell.skinId = undefined;
    expect(shell.sprite.sprite.value.facingRotation).toBeUndefined();

    expect([...square.listTags()].sort()).toEqual(
      [
        ...WOOD_TABLE_SQUARE_CONFIG.tags,
        'blocker',
        'furnituredecortaker',
        'inspectable',
        'canlight',
        'HAMMER_workable',
      ].sort(),
    );
    expect(Object.keys(square.components).sort()).toEqual([...WOOD_TABLE_SQUARE_CONFIG.components].sort());
    expect(shell.components.burnable).toBeUndefined();
    expect(square.components.inspectable.nameoverride).toBe('WOOD_TABLE');

    await prefabDisplay(square.transform.model)!.artLoaded();
    for (const archive of ['wood_table.zip', 'wood_table_square.zip']) {
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${archive}`));
    }
    s.awake.set(false);
    await settle();
    expect(square.status.value).toBe('asleep');
    s.awake.set(true);
    await settle();
    await prefabDisplay(square.transform.model)!.artLoaded();
    expect(square.sprite.sprite.value).toEqual({ ...json, status: square.sprite.sprite.value.status });
    expect(square.sprite.currentAnimation).toBe('idle');
  } finally {
    s.dispose();
  }
});

it('GIVEs a held decor item to the table, shows it at swap_object and tosses it when hammered', async () => {
  const s = setup(),
    played = vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop() {} } as never);
  try {
    const inst = await s.spawn('wood_table_round');
    await prefabDisplay(inst.transform.model)!.artLoaded();
    prefabDisplay(inst.transform.model)!.update(0);
    s.inventory.add(VASE, 1);
    const giver = testPlayer({ inventory: s.inventory });
    const item = s.inventory.getEntity(inventorySlotAddress(0))!;
    expect(collectUseItemActions(item, giver as never, inst as never, false)).toContain('GIVE');
    const act = { action: 'GIVE', doer: giver, invobject: item, target: inst } as never;
    expect(getActionString(act)).toMatch(/^放置/);

    expect(ACTION_FNS.GIVE.fn(act)).toBe(true);
    expect(s.inventory.getEntity(inventorySlotAddress(0))).toBeNull();
    expect(inst.components.furnituredecortaker.decor_item).toBe(item);
    expect(inst.components.inspectable.GetStatus()).toBe('HAS_ITEM');
    expect(collectUseItemActions(item, giver as never, inst as never, false)).not.toContain('GIVE');
    // onputonfurniture of the relic: it is not hammered while on the table.
    expect(item.components.workable!.CanBeWorked()).toBe(false);
    prefabDisplay(inst.transform.model)!.update(0);
    // Above the table, and still an entity of the world that can be picked up.
    expect(item.position.x).toBeCloseTo(inst.position.x, 1);
    expect(item.position.y).toBeGreaterThan(0);
    expect(item.inlimbo).toBe(false);
    expect([...inst.sprite.peekFx().values()]).toHaveLength(1);
    expect(ACTION_FNS.GIVE.fn({ ...(act as object), invobject: s.vase() } as never)).toMatchObject({
      success: false,
    });

    const worker = giver as never;
    inst.components.workable.WorkedBy(worker, 1);
    expect(inst.sprite.sprite.value).toMatchObject({ clip: { name: 'hit' }, queue: [{ name: 'idle' }] });
    const fling = vi.spyOn(inst.components.lootdropper, 'FlingItem');
    inst.components.workable.WorkedBy(worker, 4);
    expect(inst.isRemoved).toBe(true);
    expect(s.collapse).toHaveBeenCalledWith('small', expect.anything(), 'wood');
    expect(fling).toHaveBeenCalledWith(item);
    expect(item.isRemoved).toBe(false);
    expect(item.components.workable!.CanBeWorked()).toBe(true);
    expect(played).toHaveBeenCalledWith('wintersfeast2019/winters_feast/table/food', expect.anything());
  } finally {
    s.dispose();
  }
});

it('lets the fire take the item off, lighting it unless a controlled burner lit the table', async () => {
  for (const controlled of [false, true]) {
    const s = setup();
    try {
      const inst = await s.spawn('wood_table_square'),
        item = s.vase(),
        ignited = vi.fn();
      addComponent(
        item,
        'burnable',
        class {
          Ignite = ignited;
        } as never,
      );
      inst.components.furnituredecortaker.AcceptDecor(item);
      const burner = s.vase();
      if (controlled) {
        burner.addTag('controlled_burner');
      }
      inst.components.burnable!.Ignite(false, undefined, burner);
      expect(inst.GetPersistData()).toMatchObject({
        building: { burnt: true },
        furnituredecortaker: { item_guid: item.id },
      });
      expect(inst.GetPersistData().controlled_burn).toBe(controlled || undefined);
      scheduler.advance(20.1);
      expect(inst.hasTag('burnt')).toBe(true);
      expect(inst.components.burnable).toBeUndefined();
      expect(inst.components.furnituredecortaker.decor_item).toBeUndefined();
      expect(inst.hasTag('furnituredecortaker')).toBe(false);
      expect(inst.components.inspectable.GetStatus()).toBe('BURNT');
      expect(ignited).toHaveBeenCalledTimes(controlled ? 0 : 1);
    } finally {
      s.dispose();
    }
  }
});

it('keeps a spawned table and the item on it through c_save and a reload, and refuses c_give', async () => {
  const first = setup(),
    second = setup();
  try {
    for (const id of FURNITURE_TABLE_IDS) {
      expect((await executeDebugCommand(`c_give("${id}")`, first.inventory)).ok).toBe(false);
      await first.spawn(id);
    }
    const inst = first.table('stone_table_square'),
      item = first.vase();
    inst.setRotation(90);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    prefabDisplay(inst.transform.model)!.update(0);
    inst.components.furnituredecortaker.AcceptDecor(item);
    const template = deserializeSave(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
      SAVE_CATALOG,
    );
    let exported = '';
    const saved = await executeDebugCommand('c_save()', first.inventory, undefined, () => {
      exported = serializeSave(
        template,
        {
          entities: { ...template.world.entities, ...first.registry.exportRecords() },
          inventory: first.inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: 0,
        },
        SAVE_CATALOG,
      );
    });
    expect(saved.ok).toBe(true);
    const { entities } = deserializeSave(exported, SAVE_CATALOG).world;
    const records = Object.fromEntries([...FURNITURE_TABLE_IDS, VASE].map(id => [id, entities[id]!]));
    expect(records.stone_table_square[0]).toMatchObject({
      id: String(inst.entityId),
      components: { building: {}, furnituredecortaker: { item_guid: item.id } },
    });

    // The table is restored before its item: the post pass finds it by its ID.
    await second.registry.restoreAll(records);
    const restored = second.table('stone_table_square'),
      vase = restored.components.furnituredecortaker.decor_item as ItemEntity;
    expect(vase.id).toBe(item.id);
    expect(vase.prefab).toBe(VASE);
    expect(restored.hasTag('furnituredecortaker')).toBe(false);
    expect(restored.sprite.sprite.value.facingRotation).toBeCloseTo(90);
    expect(second.registry.exportRecords().stone_table_square).toEqual(records.stone_table_square);

    // A burnt table is burnt in the post pass, and its save rejects what only a wooden table has.
    await second.registry.restoreAll({
      wood_table_round: [record('burnt', { building: { burnt: true }, controlled_burn: true }, 'round_table_rose')],
    });
    const burnt = second.registry.exportRecords().wood_table_round.find(entry => entry.id === 'burnt')!;
    expect(burnt).toMatchObject({
      skinname: 'round_table_rose',
      components: { building: { burnt: true }, controlled_burn: true },
    });
    const invalid = JSON.parse(exported);
    invalid.world.entities.stone_table_square[0].components.controlled_burn = true;
    expect(() => deserializeSave(JSON.stringify(invalid), SAVE_CATALOG)).toThrow(/controlled_burn/);
  } finally {
    first.dispose();
    second.dispose();
  }
});
