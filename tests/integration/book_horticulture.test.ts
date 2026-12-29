import { TheSim } from '../../packages/prefab/src/TheSim';
import { readFile } from 'node:fs/promises';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Reader } from '../../packages/componets/src/reader';
import {
  type BookHorticultureSpell,
  BOOK_HORTICULTURE_SPELL_ID,
  bookHorticultureSpellPrefabs,
} from '../../packages/prefab/src/book_horticulture_spell';
import { BOOK_ITEM_SPECS, type BookReader, type BookWorld } from '../../packages/prefab/src/books';
import { addComponent } from '../../packages/prefab/src/components';
import { Pickable } from '../../packages/prefab/src/components/pickable';
import { FarmPlantInstance, farmPlantPrefabs } from '../../packages/prefab/src/farm_plants';
import { BOOK_HORTICULTURE_CONFIG as CONFIG } from '../../packages/prefab/src/generated/book_horticulture.schema';
import { herdPrefabs } from '../../packages/prefab/src/herds';
import { createEmptyEntity, PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { weighted_seed_table } from '../../packages/prefab/src/weed_defs';
import { SimpleMagicGrower } from '../../packages/componets/src/simplemagicgrower';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { testItem } from '../fixtures/testInventory';
import { bindTestWorld } from '../fixtures/worldContentFixture';

interface Operation {
  readonly entity: number;
  readonly kind: 'call' | 'return' | 'write';
  readonly target: string;
  readonly name: string;
  readonly args: readonly unknown[];
}
interface Component {
  readonly fields?: Record<string, unknown>;
  readonly returns?: Record<string, boolean>;
}
interface Recording {
  readonly scenario: {
    readonly name: string;
    readonly findEntities?: readonly { inlimbo?: true; tags?: string[]; components?: Record<string, Component> }[];
  };
  readonly entity: number;
  readonly operations: readonly Operation[];
}
const { recordings }: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/book_horticulture.json', import.meta.url), 'utf8'),
);
const recording = (name: string) => recordings.find(({ scenario }) => scenario.name === name)!;

/** The methods whose calls are compared, by their Lua names. */
const METHODS = ['DoMagicGrowth', 'DoGrowth', 'StartGrowing', 'FinishGrowing', 'ConsumeCycles', 'DoGrow'];

function world() {
  const content = bindTestWorld();
  content.cycle.set('day');
  const displays = new PrefabDisplayGroup(new Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, undefined, {
    tickingarea: () => createMemo(() => true),
  });
  const spawnPrefab = (prefab: string, position: Vector3) => prefabs.spawn(prefab, position);
  prefabs.register(bookHorticultureSpellPrefabs());
  prefabs.register(herdPrefabs({ getWatchWorldContent: content.getWatchWorldContent, spawnPrefab } as never));
  prefabs.register(
    farmPlantPrefabs({
      getWatchWorldContent: content.getWatchWorldContent,
      // Dry, barren soil.
      farming_manager: new Proxy({}, { get: () => () => false }),
      spawnLoot: () => undefined,
      spawnPrefab,
      GetEntitiesOnTileAtPoint: () => [],
      weighted_seed_table,
    } as never),
  );
  const registry = new EntityRegistry([], prefabs, () => new Vector3());
  registry.registerPrefabs(PREFAB_DEFINITIONS.farmPlants);
  registry.registerPrefabs(PREFAB_DEFINITIONS.herds);
  registry.registerPrefabs(PREFAB_DEFINITIONS.bookHorticultureSpells);
  const book = testItem({ itemId: CONFIG.prefab, count: 1 });
  book.configure(BOOK_ITEM_SPECS.book_horticulture);
  prefabs.track(book as never);
  const DoDelta = vi.fn();
  const reader = {
    addTag: () => undefined,
    removeTag: () => undefined,
    getPosition: () => new Vector3(),
    components: { sanity: { DoDelta } },
  } as unknown as BookReader & ConstructorParameters<typeof Reader>[0];
  return {
    book,
    prefabs,
    registry,
    DoDelta,
    read: () => new Reader<typeof reader, BookWorld>(reader, { spawnPrefab } as unknown as BookWorld).Read(book),
    spells: () => [...prefabs.instances(BOOK_HORTICULTURE_SPELL_ID)] as BookHorticultureSpell[],
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      content.unbind();
    },
  };
}
let context: ReturnType<typeof world>;
beforeEach(() => {
  context = world();
});
afterEach(() => {
  context.dispose();
  vi.restoreAllMocks();
});

/** The plants a recording's FindEntities answered, with their components' answers and a trace of the calls on them. */
function plants(lua: Recording) {
  const trace: unknown[][] = [];
  // harvestable is not ported.
  const found = lua.scenario
    .findEntities!.map((state, index) => ({ state, index }))
    .filter(({ state }) => !state.components?.harvestable);
  const insts = found.map(({ state, index }) => {
    const plant = createEmptyEntity('plant').instance as PrefabInstance;
    context.prefabs.track(plant);
    state.tags?.forEach(tag => plant.addTag(tag));
    if (state.inlimbo) {
      vi.spyOn(plant, 'inlimbo', 'get').mockReturnValue(true);
    }
    for (const [name, { fields = {}, returns = {} }] of Object.entries(state.components ?? {})) {
      const call = (method: string) =>
        vi.fn((...args: unknown[]) => {
          trace.push([index, method, ...args]);
          return returns[method];
        });
      const methods = Object.fromEntries(Object.keys(returns).map(method => [method, call(method)]));
      const component =
        name === 'pickable'
          ? {
              canbepicked: returns.CanBePicked,
              caninteractwith: fields.caninteractwith,
              FinishGrowing: methods.FinishGrowing,
              ConsumeCycles: methods.ConsumeCycles,
            }
          : { ...fields, ...methods };
      Reflect.set(plant.components, name, component);
    }
    return plant;
  });
  return { insts, trace };
}

it.each(['read-nothing', 'read-branches', 'read-limit'])('reads as the Lua scenario recorded: %s', name => {
  const lua = recording(name);
  const { insts, trace } = plants(lua);
  const FindEntities = vi.spyOn(TheSim, 'FindEntities').mockReturnValue(insts as never);
  const result = context.read();

  const [find] = lua.operations.filter(o => o.name === 'FindEntities');
  const [x, y, z, range, must, cant, oneof] = FindEntities.mock.calls[0]!;
  expect([x, y, z]).toEqual(find!.args.slice(0, 3));
  expect([range, must, cant, oneof]).toEqual([dstUnitsToWorld(30), undefined, find!.args[5], find!.args[6]]);
  const returned = lua.operations.find(o => o.kind === 'return' && o.name === 'OnRead')!.args;
  expect(result).toEqual(returned.filter(value => typeof value !== 'object'));
  const used = lua.operations.filter(o => o.name === 'Use').length;
  // An unread book has no saved uses yet: it is full.
  expect(context.book.components.finiteuses.uses.value ?? CONFIG.uses).toBe(CONFIG.uses - used);
  expect(context.DoDelta.mock.calls).toEqual(used ? [[CONFIG.readSanity]] : []);

  // One plant at once, then one after each recorded delay's range, until none or none allowed is left.
  const [spell] = context.spells();
  const counts = spell ? [spell._count] : [];
  for (let i = 0; i < 200 && spell && !spell.isRemoved; i++) {
    const grown = spell._count;
    scheduler.advance(0.05);
    if (!spell.isRemoved && spell._count !== grown) {
      counts.push(spell._count);
    }
  }
  const spellId = lua.operations.find(o => o.name === 'SpawnPrefab')?.args[1] as { entity: number } | undefined;
  expect(spell !== undefined).toBe(spellId !== undefined);
  const start = lua.operations.findIndex(o => o.name === 'SpawnPrefab') + 1;
  const skipped = lua.scenario.findEntities!.flatMap((state, i) => (state.components?.harvestable ? [i] : []));
  // The recorder numbers the found entities in order, before the spell.
  const first = (spellId?.entity ?? 0) - lua.scenario.findEntities!.length;
  const expected = lua.operations.slice(start).flatMap(o => {
    const index = o.entity - first;
    return o.kind === 'call' && METHODS.includes(o.name) && !skipped.includes(index)
      ? [[index, o.name, ...o.args]]
      : [];
  });
  expect(trace.filter(([, method]) => METHODS.includes(method as string))).toEqual(expected);
  const luaCounts = lua.operations.filter(o => o.name === '_count').map(o => o.args[0]);
  if (name === 'read-limit') {
    expect(expected).toHaveLength(CONFIG.spell.maxTargets);
    expect(counts).toEqual(luaCounts.slice(1));
  }
  expect(spell?.isRemoved ?? true).toBe(true);
});

it('loads a spell as the Lua scenario recorded: gone plants skipped, an empty one removed', () => {
  // The longest delays: 0.3 s to the first plant, then 0.4 s, so the first advance below grows once.
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
  const spawn = () => context.prefabs.spawn(BOOK_HORTICULTURE_SPELL_ID, new Vector3()) as BookHorticultureSpell;
  const spell = spawn();
  expect(spell.listTags()).toContain(CONFIG.spell.tags[0]);
  const plant = context.prefabs.spawn('farm_plant_carrot', new Vector3(1, 0, 1));
  const id = plant.entityId!;
  spell.OnLoadPostPass!(spell, key => (key === id ? plant : undefined), { targets: [id, 'gone'], count: 3 });
  const saved = recording('spell-load').operations.find(o => o.kind === 'return')!.args[0];
  expect(saved).toEqual({ count: 3, targets: ['a'] });
  expect(spell.GetPersistData()).toEqual({ count: 3, targets: [id] });
  scheduler.advance(0.3);
  // It may still grow two, so it looks for another before it goes.
  expect([plant.hasTag('magicgrowth'), spell.isRemoved, spell._count]).toEqual([true, false, 2]);
  scheduler.advance(0.4);
  expect(spell.isRemoved).toBe(true);

  const empty = spawn();
  empty.OnLoadPostPass!(empty, () => undefined, {});
  scheduler.advance(0.3);
  expect(empty.isRemoved).toBe(true);
  random.mockRestore();
});

it('goes on growing farm plants after c_save and a reload, and keeps the book', async () => {
  const inventory = createPickupInventory(),
    second = world(),
    restored = createPickupInventory();
  TheSim.BindEnts(context.prefabs);
  try {
    expect((await executeDebugCommand(`c_give("${CONFIG.prefab}")`, inventory)).ok).toBe(true);
    expect(inventory.count(CONFIG.prefab)).toBe(1);
    const near = [1, 2, 3].map(x => context.prefabs.spawn('farm_plant_carrot', new Vector3(x, 0, 0)));
    const far = context.prefabs.spawn('farm_plant_carrot', new Vector3(dstUnitsToWorld(31), 0, 0));
    expect(context.read()).toEqual([true]);
    // domagicgrowthfn tags the first at once; the others wait for the spell.
    expect(near.map(plant => plant.hasTag('magicgrowth'))).toEqual([true, false, false]);
    const [spell] = context.spells();
    expect(spell!.GetPersistData()).toEqual({ targets: [near[1]!.entityId, near[2]!.entityId], count: 9 });

    let json = '';
    const save = () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 1,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    };
    expect((await executeDebugCommand('c_save()', inventory, undefined, save)).ok).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    const { [BOOK_HORTICULTURE_SPELL_ID]: spells, farm_plant_carrot } = saved.world.entities;
    expect(spells).toHaveLength(1);
    TheSim.BindEnts(second.prefabs);
    await second.registry.restoreAll({ [BOOK_HORTICULTURE_SPELL_ID]: spells, farm_plant_carrot } as never);
    // At most 0.3 s, 0.4 s and 0.4 s to the last look.
    scheduler.advance(1.2);
    const after = [...near, far].map(plant => second.prefabs.get(plant.entityId!) as FarmPlantInstance);
    expect(after.map(plant => plant.hasTag('magicgrowth'))).toEqual([true, true, true, false]);
    expect(second.spells()).toEqual([]);
    loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
    expect(restored.count(CONFIG.prefab)).toBe(1);

    const bad = JSON.parse(json);
    bad.world.entities[BOOK_HORTICULTURE_SPELL_ID][0].components.maximize = true;
    expect(() => deserializeSave(JSON.stringify(bad), SAVE_CATALOG)).toThrow(/maximize/);
  } finally {
    second.dispose();
    inventory.dispose();
    restored.dispose();
  }
});

it('wears a transplanted plant out by one cycle, and a fertilized one by one protected cycle', () => {
  const { instance } = createEmptyEntity('grass');
  const pickable = addComponent(instance, 'pickable', Pickable);
  pickable.SetUp('cutgrass', 1440);
  pickable.OnLoad({
    picked: true,
    regrowSeconds: 1440,
    transplanted: true,
    cyclesLeft: 2,
    maxCycles: 20,
    protectedCycles: 1,
  });
  instance.addTag('plant');
  instance.addTag('lichen');
  context.prefabs.track(instance as PrefabInstance);
  expect(context.read()).toEqual([true]);
  expect(pickable.canbepicked).toBe(true);
  expect(pickable.OnSave()).toMatchObject({ cyclesLeft: 1, protectedCycles: 0 });
  instance.remove();
});

it('grows a tree with a simplemagicgrower to its last stage, tagged magicgrowth meanwhile', () => {
  const { instance } = createEmptyEntity('tree');
  const stage = createSignal(1);
  const growable = {
    magicgrowable: true,
    GetStage: () => stage.value,
    DoGrowth: vi.fn(() => stage.set(stage.value + 1)),
    StartGrowing: vi.fn(),
  };
  Reflect.set(instance.components, 'growable', growable);
  addComponent(instance as never, 'simplemagicgrower' as never, SimpleMagicGrower as never, growable as never);
  (instance.components as unknown as { simplemagicgrower: SimpleMagicGrower }).simplemagicgrower.SetLastStage(3);
  instance.addTag('plant');
  context.prefabs.track(instance as PrefabInstance);
  expect(context.read()).toEqual([true]);
  expect([stage.value, instance.hasTag('magicgrowth')]).toEqual([2, true]);
  scheduler.advance(2);
  expect([stage.value, instance.hasTag('magicgrowth')]).toEqual([3, false]);
  expect(growable.StartGrowing).toHaveBeenCalledOnce();
  instance.remove();
});
