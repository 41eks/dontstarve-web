import { EventEmitter } from '@dontstarve-web/signals';
import type { WorldEvents } from '../../packages/prefab/src/worldContext';
import { lordFruitFlyPrefabs } from '../../packages/prefab/src/lordfruitfly';
import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { LootDropper } from '../../packages/componets/src/lootdropper';
import { TOTAL_DAY_TIME } from '../../packages/componets/src/perishable';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { equipmentSlotAddress, type ItemEntity } from '../../packages/inventory/src';
import {
  OVERSIZED_VEGGIE_IDS,
  OversizedVeggie,
  POTATO_OVERSIZED_CONFIG as CONFIG,
} from '../../packages/prefab/src/veggies_oversized';
import type { SavedTransform } from '../../packages/prefab/src/saveRecord';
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
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

interface Operation {
  readonly entity: number;
  readonly kind: 'call' | 'return' | 'write';
  readonly target?: string;
  readonly name: string;
  readonly args: readonly unknown[];
}
interface Recording {
  readonly scenario: { readonly name: string; readonly prefab: string; readonly state?: { readonly cycles: number } };
  readonly entity: number;
  readonly operations: readonly Operation[];
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/potato_oversized.json', import.meta.url), 'utf8'),
);
const ROTTEN = CONFIG.rotten;
const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };
const bodySlot = equipmentSlotAddress('body');

const recording = (name: string) => lua.recordings.find(({ scenario }) => scenario.name === name)!;
/** A component's or the inst's recorded calls and writes of `name`. */
const recorded = ({ operations, entity }: Recording, target: string, name: string) =>
  operations.filter(o => o.entity === entity && o.target === target && o.name === name).map(o => o.args);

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
  const worldContent = bindTestWorld(area.query);
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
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
  world.prefabs.register(
    lordFruitFlyPrefabs({
      getWatchWorldContent: worldContent.getWatchWorldContent,
      player: new Group(),
      fx: { spawn: () => {}, shatter: () => {}, collapse: () => {} } as never,
      worldEvents: new EventEmitter<WorldEvents>(),
      isPassableAtPoint: () => true,
      spawnLoot: () => undefined,
      spawnPrefab: (prefab, at) => world.prefabs.spawn(prefab, at),
      TheSim: world.prefabs,
    }),
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  registry.registerPrefabs(PREFAB_DEFINITIONS.lordFruitFlies);
  const all = () => Object.entries(registry.exportRecords()).flatMap(([prefab, records]) => records.map(() => prefab));
  return {
    area,
    inventory,
    registry,
    all,
    command: (text: string, save?: () => void) =>
      executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save),
    async spawn(prefab: string): Promise<OversizedVeggie> {
      const before = new Set(world.prefabs.instances(prefab as never));
      const result = await this.command(`c_spawn("${prefab}")`);
      expect(result).toMatchObject({ ok: true });
      const inst = [...world.prefabs.instances(prefab as never)].find(each => !before.has(each));
      if (!((inst as unknown) instanceof OversizedVeggie)) {
        throw new Error(`Expected a ${prefab}`);
      }
      return inst as unknown as OversizedVeggie;
    },
    get: (id?: string) => world.prefabs.get(id!) as unknown as OversizedVeggie,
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

it.each([
  ['master', ''],
  ['rotten-master', 'rotten-'],
])('builds what the Lua constructor recorded: %s', async (name, prefix) => {
  const master = recording(name);
  const { prefab, state } = master.scenario;
  scheduler.Reset(state!.cycles * TOTAL_DAY_TIME);
  const context = await setup();
  try {
    const inst = await context.spawn(prefab);
    const { components } = inst;
    const tags = recorded(master, 'inst', 'AddTag').map(([tag]) => tag);
    expect(inst.listTags()).toEqual(expect.arrayContaining(tags));
    const [[idle, loop = false]] = recorded(recording(`${prefix}client`), 'AnimState', 'PlayAnimation');
    expect(inst.sprite.sprite.value).toMatchObject({ clip: { name: idle, loop } });
    expect(inst.gymweight).toBe(recorded(master, 'inst', 'gymweight')[0][0]);
    expect(inst.harvested_on_day).toBe(recorded(master, 'inst', 'harvested_on_day')[0]?.[0]);
    expect(components.inventoryitem.cangoincontainer).toBe(false);
    expect(components.inventoryitem.sinks).toBe(true);
    expect(components.equippable!.walkspeedmult).toBe(recorded(master, 'components.equippable', 'walkspeedmult')[0][0]);
    expect([components.symbolswapdata.build, components.symbolswapdata.symbol]).toEqual(
      recorded(master, 'components.symbolswapdata', 'SetData')[0],
    );
    expect(components.workable!.workleft.value).toBe(recorded(master, 'components.workable', 'SetWorkLeft')[0][0]);
    expect(components.heavyobstaclephysics.IsObstacle()).toBe(true);
    if (prefix) {
      expect(components.lootdropper.loot).toEqual(recorded(master, 'components.lootdropper', 'SetLoot')[0][0]);
      expect(components.inspectable!.nameoverride).toBe(ROTTEN.nameoverride);
      expect(components.perishable.perishtime.value).toBeUndefined();
    } else {
      expect(components.perishable.perishtime.value).toBe(
        recorded(master, 'components.perishable', 'SetPerishTime')[0][0],
      );
      const weighable = components.weighable!;
      const [min, max] = recorded(master, 'components.weighable', 'Initialize')[0] as [number, number];
      expect(inst.hasTag(`weighable_${CONFIG.weighable.type}`)).toBe(true);
      expect([weighable.min_weight, weighable.max_weight]).toEqual([min, max]);
      expect(weighable.weight).toBeGreaterThanOrEqual(min);
      expect(weighable.weight).toBeLessThanOrEqual(max);
      expect(weighable.weight_percent).toBeCloseTo((weighable.weight! - min) / (max - min), 10);
      const loot = recorded(master, 'components.lootdropper', 'SetLoot')[0][0] as string[];
      expect(components.lootdropper.loot!.slice(0, 4)).toEqual(loot.slice(0, 4));
      expect(['potato', 'potato_seeds']).toContain(components.lootdropper.loot![4]);
    }
  } finally {
    context.dispose();
  }
});

it.each(['perish-ground', 'perish-carried', 'hammered', 'burnt', 'rotten-hammered', 'rotten-burnt'])(
  'ends as the Lua scenario recorded: %s',
  async name => {
    const lua = recording(name);
    const context = await setup();
    try {
      const inst = await context.spawn(lua.scenario.prefab);
      const { components } = inst;
      if (name === 'perish-carried') {
        components.lootdropper.SetLoot(['potato', 'potato', 'potato_seeds', 'potato_seeds', 'potato']);
        expect(context.inventory.Equip(inst as unknown as ItemEntity)).toBe(true);
      }
      const trace: unknown[][] = [];
      const SetLoot = components.lootdropper.SetLoot.bind(components.lootdropper);
      vi.spyOn(components.lootdropper, 'SetLoot').mockImplementation(loot => {
        trace.push(['SetLoot', loot]);
        SetLoot(loot);
      });
      const DropLoot = LootDropper.prototype.DropLoot;
      vi.spyOn(components.lootdropper, 'DropLoot').mockImplementation(function (this: LootDropper, pt) {
        trace.push(['DropLoot']);
        DropLoot.call(components.lootdropper, pt);
      });
      inst.onRemove(() => trace.push(['Remove']));
      if (name.startsWith('perish')) {
        components.perishable.Perish();
      } else if (name.endsWith('hammered')) {
        components.workable!.WorkedBy(testPlayer({ inventory: context.inventory, position }), 1);
      } else {
        components.burnable!.Ignite();
        scheduler.advance(CONFIG.burnable.burnTime + 1);
      }

      // What the callback itself did, after the constructor's last write.
      const start = lua.operations.findLastIndex(o => o.name === 'SetOnHauntFn' || o.name === 'OnPreLoad') + 1;
      const expected = lua.operations.slice(start).flatMap(o => {
        if (o.kind !== 'call' || o.entity !== lua.entity) {
          return [];
        }
        return o.name === 'SetLoot'
          ? [['SetLoot', o.args[0]]]
          : ['DropLoot', 'Remove'].includes(o.name)
            ? [[o.name]]
            : [];
      });
      expect(expected.at(-1)).toEqual(['Remove']);
      expect(trace).toEqual(expected);
      expect(inst.isRemoved).toBe(true);

      const left = context.all().sort();
      if (name === 'perish-ground') {
        expect(left).toEqual([ROTTEN.prefab]);
      } else if (name === 'perish-carried') {
        expect(left).toEqual(Array(5).fill('spoiled_food'));
        expect(context.inventory.getEntity(bodySlot)).toBeNull();
      } else if (name === 'hammered') {
        expect(left).toHaveLength(5);
        expect(left.slice(0, 2)).toEqual(['potato', 'potato']);
      } else if (name === 'rotten-hammered') {
        expect(left).toEqual(['fruitfly', 'fruitfly', 'potato_seeds', 'spoiled_food', 'spoiled_food', 'spoiled_food']);
      }
    } finally {
      context.dispose();
    }
  },
);

it('is carried with the right button in the art its symbolswapdata names, and saves as the Lua record', async () => {
  const context = await setup();
  try {
    const player = testPlayer({ inventory: context.inventory, position });
    for (const [prefab, name] of [
      [CONFIG.prefab, 'carried'],
      [ROTTEN.prefab, 'rotten-carried'],
    ] as const) {
      const inst = await context.spawn(prefab);
      expect(collectSceneActions(inst as never, player, false)).not.toContain('PICKUP');
      expect(collectSceneActions(inst as never, player, true)).toContain('PICKUP');
      const calls = recording(name).operations.filter(o => o.target === 'AnimState' && o.entity === 2);
      const AnimState = { OverrideSymbol: vi.fn(), ClearOverrideSymbol: vi.fn() };
      inst.components.equippable!.onequipfn!(inst as never, { AnimState } as never);
      inst.components.equippable!.onunequipfn!(inst as never, { AnimState } as never);
      const [equip, unequip] = calls.filter(o => o.name.endsWith('OverrideSymbol'));
      expect(AnimState.OverrideSymbol).toHaveBeenCalledWith(...equip.args);
      expect(AnimState.ClearOverrideSymbol).toHaveBeenCalledWith(...unequip.args);
    }

    const inst = await context.spawn(CONFIG.prefab);
    const { from_plant, harvested_on_day } = inst.GetPersistData();
    expect({ from_plant, harvested_on_day }).toEqual({ from_plant: false, harvested_on_day: 1 });
    const [, second, third] = recording('save-load').operations.filter(o => o.kind === 'return' && o.name === 'OnSave');
    inst.OnPreLoad!(inst as never, { from_plant: false, harvested_on_day: 7 });
    expect(inst.GetPersistData()).toMatchObject(second.args[0] as object);
    inst.OnPreLoad!(inst as never, { harvested_on_day: 9 });
    expect(inst.GetPersistData()).toMatchObject(third.args[0] as object);
  } finally {
    context.dispose();
  }
});

it('spawns as loot like SpawnPrefab: harvested today, and not from a plant until its dropper says so', async () => {
  const context = await setup();
  try {
    const loot = context.inventory.entities.create({ itemId: CONFIG.prefab, count: 1 }) as OversizedVeggie;
    expect([loot.from_plant, loot.harvested_on_day]).toEqual([false, 1]);
    // Pickable gives the loot to the picker, whose slots refuse it: it is dropped at the picker's feet.
    context.inventory.GiveItem(loot, position);
    expect(context.inventory.count(CONFIG.prefab)).toBe(0);
    expect([loot.inlimbo, loot.components.inventoryitem.owner]).toEqual([false, null]);
  } finally {
    context.dispose();
  }
});

it('gives a rotten one to the picker as loot and removes it', async () => {
  const context = await setup();
  try {
    const inst = await context.spawn(ROTTEN.prefab);
    const player = testPlayer({ inventory: context.inventory, position });
    expect(collectSceneActions(inst as never, player, false)).toContain('PICK');
    inst.components.pickable!.Pick({ picker: player } as never);
    expect(inst.isRemoved).toBe(true);
    expect(context.inventory.count('spoiled_food')).toBe(3);
    expect(context.inventory.count('potato_seeds')).toBe(1);
    // The fruit flies are no items: they stay where it was.
    expect(context.all()).toEqual(['fruitfly', 'fruitfly']);
  } finally {
    context.dispose();
  }
});

it('keeps spawned and carried giant potatoes through c_save, and their art through a tile sleep', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    const ground = await context.spawn(CONFIG.prefab);
    const rotten = await context.spawn(ROTTEN.prefab);
    const worn = await context.spawn(CONFIG.prefab);
    ground.from_plant = true;
    ground.components.perishable.LongUpdate(100);
    expect(ground.components.perishable.perishremainingtime).toBeLessThan(CONFIG.perishTime);
    expect(context.inventory.Equip(worn as unknown as ItemEntity)).toBe(true);
    const idle = ground.sprite.sprite.value;
    await context.area.visit(new Vector3(300, 0, 300));
    await context.area.visit(position);
    expect(ground.sprite.sprite.value).toEqual(idle);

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
    const again = restored.get(ground.entityId);
    expect(again.position.toArray()).toEqual(position.toArray());
    expect([again.from_plant, again.harvested_on_day]).toEqual([true, 1]);
    expect(again.components.weighable!.weight).toBe(ground.components.weighable!.weight);
    expect(again.components.perishable.perishremainingtime).toBeCloseTo(
      ground.components.perishable.perishremainingtime!,
      0,
    );
    expect(again.sprite.sprite.value).toMatchObject({ clip: { name: CONFIG.idle } });
    expect(restored.get(rotten.entityId).sprite.sprite.value).toMatchObject({ clip: { name: ROTTEN.idle } });
    const carried = restored.inventory.getEntity(bodySlot) as OversizedVeggie | null;
    expect(carried?.id).toBe(worn.id);
    expect(carried?.components.weighable!.weight).toBe(worn.components.weighable!.weight);
    expect(restored.inventory.IsHeavyLifting()).toBe(true);

    const record = JSON.parse(json);
    record.world.entities[CONFIG.prefab].find(
      (e: { id: string }) => e.id === ground.entityId,
    ).components.weighable.size = 1;
    expect(() => deserializeSave(JSON.stringify(record), SAVE_CATALOG)).toThrow(/weighable/);
    expect(OVERSIZED_VEGGIE_IDS.every(id => SAVE_CATALOG.items[id].canGoInContainer === false)).toBe(true);
  } finally {
    restored.dispose();
    context.dispose();
  }
});
