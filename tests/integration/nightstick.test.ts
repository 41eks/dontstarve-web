import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import {
  NIGHTSTICK_CONFIG as CONFIG,
  NIGHTSTICK_ID,
  type NightstickEntity,
} from '../../packages/prefab/src/nightstick';
import { WINONA_BATTERY_LOW_ID, winonaBatteryLowPrefabs } from '../../packages/prefab/src/winona_battery_low';
import { worldFxPrefabs } from '../../packages/prefab/src/world_fx';
import type { WorldContext } from '../../packages/prefab/src/worldContext';
import { fns_OnItemRanOut } from '../../packages/prefab/src/player_common';
import { TheSim } from '../../packages/prefab/src/TheSim';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
import { executeDebugCommand } from '../../src/debugCommands';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { createItemConsoleScene } from '../fixtures/itemConsoleScene';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';

const position = new THREE.Vector3(3, 0, -6);
const SKIN = 'nightstick_swamp';
const { maxFuel } = CONFIG.fueled;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('is made by the debug commands, charges from a generator, and is saved with its fuel and skin', async () => {
  const scene = await createItemConsoleScene(position);
  try {
    const result = await executeDebugCommand(
      `c_spawn("${NIGHTSTICK_ID}"); c_give("${NIGHTSTICK_ID}", 2)`,
      scene.inventory,
      prefab => scene.registry.spawn(prefab),
    );
    expect(result.ok).toBe(true);
    const ground = scene.world.entities.get(`spawn:${NIGHTSTICK_ID}`) as NightstickEntity;
    expect(ground.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
    expect(CONFIG.tags.every(tag => ground.hasTag(tag))).toBe(true);
    expect([ground.components.burnable!.IsBurning(), ground.components.fueled!.consuming]).toEqual([false, false]);
    ground.components.fueled!.SetPercent(0.25);

    // ACTIONS.CHARGE_FROM with one from the inventory: the generator pays and the two spark.
    scene.world.prefabs.register(winonaBatteryLowPrefabs({} as WorldContext) as never);
    scene.world.prefabs.register(worldFxPrefabs() as never);
    const cell = scene.world.prefabs.spawn(WINONA_BATTERY_LOW_ID, new THREE.Vector3())!;
    const doer = testPlayer({ inventory: scene.inventory });
    const held = scene.inventory.FindItem(item => item.prefab === NIGHTSTICK_ID) as NightstickEntity;
    held.components.fueled!.SetPercent(0.5);
    expect(collectUseItemActions(held, doer as never, cell as never, true)).toContain('CHARGE_FROM');
    const spawned = vi.spyOn(TheSim, 'SpawnPrefab');
    const act = createBufferedAction('CHARGE_FROM', { doer: doer as never, target: cell as never, invobject: held });
    const before = cell.components.fueled!.currentfuel;
    expect(act.do()).toBeTruthy();
    expect(held.components.fueled!.GetPercent()).toBe(1);
    expect(cell.components.fueled!.currentfuel).toBeLessThan(before);
    expect(spawned.mock.calls.map(([prefab]) => prefab)).toContain('electrichitsparks');
    held.components.fueled!.SetPercent(0.75);

    cell.remove();
    const entities = scene.registry.exportRecords();
    const json = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities: { [NIGHTSTICK_ID]: entities[NIGHTSTICK_ID] },
        inventory: scene.inventory.exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
      } as never,
      SAVE_CATALOG,
    );
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(saved.world.entities[NIGHTSTICK_ID]).toMatchObject([{ components: { fueled: { fuel: maxFuel / 4 } } }]);
    ground.remove();
    const records = { [NIGHTSTICK_ID]: saved.world.entities[NIGHTSTICK_ID].map(r => ({ ...r, skinname: SKIN })) };
    scene.world.restoreEntities(records as never);
    const reloaded = scene.world.entities.get(`spawn:${NIGHTSTICK_ID}`)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.skinId).toBe(SKIN);
    expect(reloaded.components.fueled!.currentfuel).toBe(maxFuel / 4);
    reloaded.setActive(false);
    reloaded.setActive(true);
    expect(reloaded.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
    expect(reloaded.skinId).toBe(SKIN);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const kept = restored.FindItem(item => item.id === held.id) as NightstickEntity;
      expect(kept.components.fueled!.GetPercent()).toBe(0.75);
      expect(restored.EquipFromInventory(kept)).toBe(true);
      expect(kept.components.burnable!.IsBurning()).toBe(true);
      // Used up it is gone before its owner hears of it, who takes up the next.
      const owner = testPlayer({ inventory: restored });
      owner.ListenForEvent('itemranout', fns_OnItemRanOut as never);
      kept.components.fueled!.MakeEmpty();
      const next = restored.GetEquippedItem('hand') as NightstickEntity;
      expect([kept.isRemoved, next?.prefab, next?.components.burnable!.IsBurning()]).toEqual([
        true,
        NIGHTSTICK_ID,
        true,
      ]);
    } finally {
      restored.dispose();
    }
  } finally {
    scene.dispose();
  }
}, 60_000);
