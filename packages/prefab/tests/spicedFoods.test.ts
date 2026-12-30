import { readFile } from 'node:fs/promises';
import { prefabDisplay } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initial from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { INVENTORY_ITEM_SPECS } from '../../../src/inventoryItems';
import { createInventorySlotItem } from '../../../src/inventorySlotItem';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { inventoryItemWorld, ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { playerStatsFixture } from '../../../tests/fixtures/playerStatsFixture';
import { CalculateRecipe } from '../../componets/src/cooking';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { Temperature } from '../../componets/src/temperature';
import { SpriteState } from '../../display/src';
import { addComponent } from '../src/components';
import { HasDebuff } from '../src/debuffs';
import { createPlayerStats } from '../src/player_common';
import { PrefabInstance } from '../src/prefabInstance';
import { testEnts } from '../../../tests/fixtures/entsFixture';

afterEach(() => vi.unstubAllGlobals());

function foods() {
  const inventory = createPickupInventory();
  inventoryItemWorld(inventory);
  return (itemId: string, freshnessPercent = 1): ItemEntity => {
    const inst = inventory.entities.create({ itemId, count: 1, freshnessPercent });
    inventory.configureItem(inst);
    return inst;
  };
}

function eater() {
  const inst = testEnts().track(new PrefabInstance('wilson', new SpriteState({ name: '' })));
  inst.BindWorld({});
  createPlayerStats(inst);
  return inst;
}

it('puts each spice on a food: the salt heals more while the food is fresh, the others buff', () => {
  const make = foods();
  const player = eater();
  // meatballs heal 3 and perishes in 10 days.
  const salted = make('meatballs_spice_salt').components.edible!;
  expect([salted.GetHealth(), salted.GetHunger(), salted.GetSanity()]).toEqual([3.75, 62.5, 5]);
  // Stale: 0.333 and the salt's 0.25. Spoiled: the salt is lost.
  expect(make('meatballs_spice_salt', 0.4).components.edible!.GetHealth()).toBeCloseTo(3 * 0.583);
  expect(make('meatballs_spice_salt', 0.1).components.edible!.GetHealth()).toBe(0);

  for (const [food, buff] of [
    ['meatballs_spice_garlic', 'buff_playerabsorption'],
    ['meatballs_spice_sugar', 'buff_workeffectiveness'],
    ['meatballs_spice_chili', 'buff_attack'],
    ['frogfishbowl', 'buff_moistureimmunity'],
    ['voltgoatjelly', 'buff_electricattack'],
  ] as const) {
    make(food).components.edible!.OnEaten(player);
    expect(HasDebuff(player, buff), food).toBe(true);
  }
  // The food's own effect is kept under the spice's.
  const both = eater();
  make('voltgoatjelly_spice_garlic').components.edible!.OnEaten(both);
  expect([HasDebuff(both, 'buff_electricattack'), HasDebuff(both, 'buff_playerabsorption')]).toEqual([true, true]);
  player.remove();
  both.remove();
});

it('warms or cools the eater for as long as the food says, and longer with chili', () => {
  const make = foods();
  const player = playerStatsFixture({});
  const temperature = addComponent(player, 'temperature', Temperature);
  const belly = () => {
    const { bellytemperaturedelta, bellytime } = temperature.OnSave();
    return [bellytemperaturedelta, bellytime];
  };
  make('meatballs').components.edible!.OnEaten(player);
  expect(belly()).toEqual([undefined, undefined]);
  // dragonpie is hot for 10 seconds, icecream cold for 15; chili heats any food but a cold one for 15.
  for (const [food, delta, duration] of [
    ['dragonpie', 40, 10],
    ['dragonpie_spice_chili', 40, 15],
    ['meatballs_spice_chili', 40, 15],
    ['icecream_spice_chili', -40, 15],
  ] as const) {
    make(food).components.edible!.OnEaten(player);
    expect(belly(), food).toEqual([delta, duration]);
  }
  make('meatballs_spice_chili').components.edible!.OnEaten(player);
  temperature.SetTemperature(20);
  temperature.OnUpdate(1);
  expect(temperature.GetCurrent()).toBeGreaterThan(20);
  scheduler.advance(10);
  const saved = temperature.OnSave();
  expect(saved.bellytime).toBeCloseTo(5);
  const loaded = playerStatsFixture({});
  addComponent(loaded, 'temperature', Temperature).OnLoad(saved);
  expect(loaded.components.temperature!.OnSave().bellytime).toBeCloseTo(5);
  scheduler.advance(5.1);
  expect(belly()).toEqual([undefined, undefined]);
  player.remove();
  loaded.remove();
});

it('makes the foods only in their own cookers', () => {
  expect(CalculateRecipe('portablespicer', ['meatballs', 'spice_chili'])).toEqual(['meatballs_spice_chili', 0.12]);
  expect(CalculateRecipe('portablespicer', ['wetgoop', 'spice_salt'])).toEqual(['wetgoop_spice_salt', 0.12]);
  const jelly = ['lightninggoathorn', 'honey', 'honey', 'berries'];
  expect(CalculateRecipe('portablecookpot', jelly)?.[0]).toBe('voltgoatjelly');
  expect(CalculateRecipe('cookpot', jelly)?.[0]).not.toBe('voltgoatjelly');
});

function itemWorld() {
  const inventory = createPickupInventory();
  const manager = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    { domElement: new EventTarget() } as unknown as THREE.WebGLRenderer,
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
  );
  return { inventory, manager };
}

it('spawns, gives, saves and restores a spiced food, plated, and shows the spice over the food', async () => {
  const fetched: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const { pathname } = new URL(url, 'http://test');
    fetched.push(pathname.split('/').at(-1)!);
    return new Response(await readFile(new URL(`../../../public${pathname}`, import.meta.url)));
  });
  const id = 'shroomcake_spice_chili';
  expect(INVENTORY_ITEM_SPECS[id]).toMatchObject({ name: '辣蘑菇蛋糕', maxStack: 40, perishTime: 15 * 480 });
  const world = itemWorld();
  const registry = new EntityRegistry([], undefined, () => new THREE.Vector3(3, 0, 4));
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.manager.registration(prefab => `debug:${prefab}`),
  );
  try {
    for (const food of [id, 'voltgoatjelly']) {
      const result = await executeDebugCommand(`c_spawn("${food}"); c_give("${food}", 3)`, world.inventory, name =>
        registry.spawn(name),
      );
      expect(result.ok, result.message).toBe(true);
    }
    const held = world.inventory.FindItem(item => item.prefab === id)!;
    expect(createInventorySlotItem(world.inventory)(held)).toMatchObject({
      count: 3,
      icon: 'spice_chili_over.tex',
      imageBackground: { icon: 'shroomcake.tex' },
    });
    const entities = registry.exportRecords();
    const saved = deserializeSave(
      serializeSave(
        deserializeSave(JSON.stringify(initial), SAVE_CATALOG),
        {
          entities,
          inventory: world.inventory.exportSaved(),
          elapsedSeconds: 10,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
          playerStats: { health: 150, hunger: 150, sanity: 200, temperature: 30, belly: { delta: 40, time: 5 } },
        },
        SAVE_CATALOG,
      ),
      SAVE_CATALOG,
    );
    expect(saved.world.entities).toEqual(entities);
    expect(saved.players.local.stats!.belly).toEqual({ delta: 40, time: 5 });
    const restored = itemWorld();
    try {
      const models = restored.manager.restoreEntities(saved.world.entities);
      await Promise.all(models.map(model => prefabDisplay(model)!.artLoaded()));
      const item = [...restored.manager.entities.values()].find(item => item.prefab === id)!;
      expect(item.sprite.currentAnimation).toBe('idle');
      const { appearance } = item.sprite.sprite.value;
      expect(appearance.get('archive-symbol:swap_garnish')).toMatchObject({ sourceSymbol: 'spice_chili' });
      expect(appearance.get('archive-symbol:swap_food')).toMatchObject({ sourceSymbol: 'shroomcake' });
      expect(fetched).toEqual(expect.arrayContaining(['plate_food.zip', 'spices.zip', 'cook_pot_food6.zip']));
    } finally {
      restored.manager.dispose();
      restored.inventory.dispose();
    }
  } finally {
    registry.dispose();
    world.manager.dispose();
    world.inventory.dispose();
  }
});
