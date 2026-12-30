import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { AnimState } from '../../packages/animation/src/animState';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { WaterSource } from '../../packages/componets/src/watersource';
import { inventorySlotAddress, type ItemEntity } from '../../packages/inventory/src';
import { addComponent } from '../../packages/prefab/src/components';
import { WORLD_TILES } from '../../packages/prefab/src/turfMap';
import { PlaySound } from '../../packages/prefab/src/sound';
import { WATERINGCAN_USES, wateringcanVisual } from '../../packages/prefab/src/wateringcan';
import { createBufferedAction, type PlayerActionDoer } from '../../packages/stategraphs/src/actionfns';
import { getActionString } from '../../packages/stategraphs/src/actions';
import {
  collectEquippedItemActions,
  collectPointActions,
  collectUseItemActions,
  type PointActionDoer,
} from '../../packages/stategraphs/src/componentactions';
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
import { createTestArea } from '../fixtures/tileMapFixture';
import { TheWorld } from '../../packages/prefab/src/TheWorld';

vi.mock('../../packages/prefab/src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true })),
}));

const ID = 'wateringcan';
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
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  return {
    world,
    inventory,
    registry,
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

/** A pond, or anything else FILL takes water from: its watersource component. */
function waterSource(overrideFillUses?: number) {
  const source = entityOf(new THREE.Group(), 'pond');
  const watersource = addComponent(source, 'watersource', WaterSource);
  watersource.override_fill_uses = overrideFillUses;
  const onuse = vi.fn();
  watersource.onusefn = onuse;
  return Object.assign(source, { getPhysicsRadius: () => 0, onuse });
}

const doer = { position } as unknown as PlayerActionDoer;
const act = (action: string, item: ItemEntity, objects: Parameters<typeof createBufferedAction>[1] = { doer }) =>
  createBufferedAction(action, { ...objects, doer, invobject: item }).do();

it('starts empty, fills from a water source, puts out a fire around its target and round-trips its water', async () => {
  const scene = await setup();
  try {
    expect(
      (
        await executeDebugCommand(`c_spawn("${ID}"); c_spawn("log"); c_give("${ID}")`, scene.inventory, prefab =>
          scene.registry.spawn(prefab),
        )
      ).ok,
    ).toBe(true);
    const can = scene.world.entities.get(`spawn:${ID}`)!;
    const log = scene.world.entities.get('spawn:log')!;
    const uses = can.components.finiteuses;
    // SetUses(0): an empty can, which burns as fuel and says so when inspected.
    expect(uses.remaining).toBe(0);
    for (const tag of ['wateringcan', 'fillable', 'fillable_showoceanaction', 'usesdepleted', 'BURNABLE_fuel']) {
      expect(can.hasTag(tag)).toBe(true);
    }
    expect(can.components.inspectable?.GetStatus()).toBe('EMPTY');
    expect(can.components.weapon?.GetDamage(undefined, can)).toBe(10);

    // EQUIPPED / USEITEM / POINT: fill at a water source; pour on fire, withered plants and farming soil.
    const pond = waterSource();
    const fire = Object.assign(entityOf(new THREE.Group(), 'campfire', ['fire']), { getPhysicsRadius: () => 0 });
    expect(collectEquippedItemActions(can, undefined, pond, true)).toEqual(['FILL']);
    expect(collectEquippedItemActions(can, undefined, pond, false)).toEqual([]);
    expect(collectUseItemActions(can, doer, pond, false)).toEqual(['FILL']);
    expect(collectEquippedItemActions(can, undefined, fire, true)).toContain('POUR_WATER');
    expect(getActionString({ action: 'POUR_WATER', target: fire, invobject: can })).toBe('扑灭');
    const map = (tile: number) => ({ Map: { GetTileAtPoint: () => tile } }) as unknown as PointActionDoer;
    expect(collectPointActions(can, map(WORLD_TILES.FARMING_SOIL), position, true)).toEqual(['POUR_WATER_GROUNDTILE']);
    expect(collectPointActions(can, map(WORLD_TILES.GRASS), position, true)).toEqual([]);

    // An empty can pours nothing.
    log.components.burnable!.Ignite();
    expect(act('POUR_WATER', can, { doer, target: log })).toBe(false);
    expect(log.components.burnable!.IsBurning()).toBe(true);

    expect(act('FILL', can, { doer, target: pond })).toBe(true);
    expect(pond.onuse).toHaveBeenCalledOnce();
    expect(uses.remaining).toBe(WATERINGCAN_USES);
    expect(can.hasTag('usesdepleted')).toBe(false);
    expect(can.components.fuel).toBeUndefined();
    expect(can.components.inspectable?.GetStatus()).toBeUndefined();
    expect(PlaySound).toHaveBeenCalledWith('turnoftides/common/together/water/emerge/small', expect.anything());

    // SpreadProtection around the burning log: it goes out, and the can loses one use.
    expect(act('POUR_WATER', can, { doer, target: log })).toBe(true);
    expect(log.components.burnable!.IsBurning()).toBe(false);
    expect(uses.remaining).toBe(WATERINGCAN_USES - 1);
    // Ice-like sources top up by override_fill_uses instead.
    expect(act('FILL', can, { doer, target: waterSource(1) })).toBe(true);
    expect(uses.remaining).toBe(WATERINGCAN_USES);
    uses.setUses(2);
    expect(act('FILL', can, { doer, target: waterSource(1) })).toBe(true);
    expect(uses.remaining).toBe(3);

    // The poured tile takes the can's 25 of moisture, and a burnt can a tenth of what its water would give.
    const AddSoilMoistureAtPoint = vi.fn();
    TheWorld.AddComponent('farming_manager', { AddSoilMoistureAtPoint } as never);

    // Pouring the last water leaves an empty can that is kept and burns again.
    uses.setUses(1);
    expect(act('POUR_WATER_GROUNDTILE', can, { doer, pos: position })).toBe(true);
    expect(AddSoilMoistureAtPoint).toHaveBeenCalledExactlyOnceWith(position, 25);
    expect(can.isRemoved).toBe(false);
    expect(uses.remaining).toBe(0);
    expect(can.hasTag('usesdepleted')).toBe(true);
    expect(can.components.fuel?.fuelvalue).toBe(15);
    uses.setUses(7);
    can.PushEvent('onburnt', undefined);
    expect(AddSoilMoistureAtPoint).toHaveBeenLastCalledWith(can.getPosition(), 18);

    const events = vi.fn();
    const animState = new AnimState();
    const override = vi.spyOn(animState, 'OverrideSymbol');
    const held = wateringcanVisual(can);
    held.onequip({ AnimState: animState, PushEvent: events });
    expect(override).toHaveBeenCalledWith('swap_object', 'swap_wateringcan', 'swap_wateringcan');
    held.onunequip();
    expect(events).not.toHaveBeenCalled();

    let json = '';
    const before = scene.registry.exportRecords();
    const saveResult = await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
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
    expect(saveResult.ok).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(saved.world.entities[ID]).toEqual(before[ID]);
    // The given can is saved empty: SetDoesNotStartFull writes its uses even at 0.
    expect(Object.values(saved.players.local.inventory.items)).toEqual([
      expect.objectContaining({ prefab: ID, components: { finiteuses: { uses: 0 } } }),
    ]);
    can.remove();
    log.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(`spawn:${ID}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.finiteuses.remaining).toBe(7);
    expect(reloaded.hasTag('usesdepleted')).toBe(false);
    expect(reloaded.components.fuel).toBeUndefined();
    // The held can loads empty, not as a new stack's full uses.
    const restored = createPickupInventory();
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const held = restored.getEntity(inventorySlotAddress(0))!;
      expect(held.prefab).toBe(ID);
      expect(held.components.finiteuses.remaining).toBe(0);
      expect(held.hasTag('usesdepleted')).toBe(true);
      expect(held.components.fuel).toBeDefined();
    } finally {
      restored.dispose();
    }
  } finally {
    scene.dispose();
  }
});
