import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { traceLuaCalls } from '../../packages/componets/src/luaTrace';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress, type ItemEntity } from '../../packages/inventory/src';
import { CalcNewSize, flop, PONDFISH_CONFIG as CONFIG, PondfishInstance } from '../../packages/prefab/src/pondfish';
import { type EntityTask, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { SavedTransform } from '../../packages/prefab/src/saveRecord';
import { HUD_STRINGS } from '../../packages/prefab/src/strings';
import { GetTime } from '../../packages/signals/src/gameTimeScheduler';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPerishWorld } from '../fixtures/perishWorldFixture';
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
  readonly source: { readonly line: number };
}
interface Recording {
  readonly scenario: { readonly name: string; readonly steps?: readonly Readonly<Record<string, unknown>>[] };
  readonly entity: number;
  readonly operations: readonly Operation[];
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/pondfish.json', import.meta.url), 'utf8'),
);
const recording = (name: string) => lua.recordings.find(({ scenario }) => scenario.name === name)!;
const recorded = ({ operations }: Recording, target: string, name: string, kind?: string) =>
  operations
    .filter(o => o.target === target && o.name === name && (kind === undefined || o.kind === kind))
    .map(o => o.args);

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };

async function setup() {
  const unbind = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const fetched: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    return new Response(await readFile(new URL(`../../public${url}`, import.meta.url)));
  });
  const inventory = createPickupInventory();
  const content = bindTestWorld(area.query);
  const time = createPerishWorld();
  inventory.entities.bindPerishWorld(time);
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
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  const command = (text: string, save?: () => void) =>
    executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save);
  return {
    area,
    advance: (seconds: number) => time.advance(seconds),
    fetched,
    inventory,
    registry,
    command,
    async spawn(): Promise<PondfishInstance> {
      const before = new Set(world.prefabs.instances('pondfish' as never));
      expect(await command('c_spawn("pondfish")')).toMatchObject({ ok: true });
      const inst = [...world.prefabs.instances('pondfish' as never)].find(each => !before.has(each)) as unknown;
      if (!(inst instanceof PondfishInstance)) {
        throw new Error('Expected a pondfish');
      }
      return inst;
    },
    get: (id?: string) => world.prefabs.get(id!) as unknown as PondfishInstance,
    records: () => registry.exportRecords(),
    dispose() {
      registry.dispose();
      world.dispose();
      inventory.dispose();
      content.unbind();
      area.dispose();
      unbind();
    },
  };
}
type Context = Awaited<ReturnType<typeof setup>>;

async function saveOf(context: Context): Promise<string> {
  let json = '';
  const saved = await context.command('c_save()', () => {
    json = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities: context.records(),
        inventory: context.inventory.exportSaved(),
        elapsedSeconds: 0,
        playerTransform: transform,
      },
      SAVE_CATALOG,
    );
  });
  expect(saved).toMatchObject({ ok: true });
  return json;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('builds what the Lua constructor recorded, and asks for its own art', async () => {
  const [client, master] = [recording('client'), recording('master')];
  const context = await setup();
  try {
    const inst = await context.spawn();
    const { components } = inst;
    expect(inst.listTags()).toEqual(
      expect.arrayContaining([...recorded(client, 'inst', 'AddTag').flat(), 'murderable', 'cookable', 'tradable']),
    );
    const [[clip, loop]] = recorded(client, 'AnimState', 'PlayAnimation');
    const [[width, height]] = recorded(client, 'DynamicShadow', 'SetSize');
    expect(inst.sprite.sprite.value).toMatchObject({ clip: { name: clip, loop }, shadow: { width, height } });
    await vi.waitFor(() => expect(context.fetched).toContain('/dst/data/anim/fish.zip'));

    // Components in Lua order, but for those the item registry makes before the fn and tradable.ts after it.
    const added = recorded(master, 'inst', 'AddComponent').flat() as string[];
    expect(Object.keys(components)).toEqual(expect.arrayContaining(added));
    const shared = ['perishable', 'inspectable', 'inventoryitem', 'tradable'];
    const own = added.filter(name => !shared.includes(name));
    expect(Object.keys(components).filter(name => own.includes(name))).toEqual(own);

    const write = (component: string, name: string) => recorded(master, `components.${component}`, name)[0][0];
    expect(components.perishable.perishtime.value).toBe(write('perishable', 'SetPerishTime'));
    expect(components.perishable.IsPerishing()).toBe(true);
    expect(components.perishable.onperishreplacement).toBe(write('perishable', 'onperishreplacement'));
    expect(components.perishable.ignorewentness).toBe(write('perishable', 'ignorewentness'));
    expect(components.cookable!.product).toBe(write('cookable', 'product'));
    expect(components.inventoryitem.sinks).toBe(write('inventoryitem', 'SetSinks'));
    expect(components.lootdropper!.loot).toEqual(write('lootdropper', 'SetLoot'));
    expect(components.tradable!.goldvalue).toBe(write('tradable', 'goldvalue'));
    for (const name of ['healthvalue', 'hungervalue', 'sanityvalue', 'foodtype'] as const) {
      expect(components.edible![name]).toBe(write('edible', name));
    }
    expect(inst.build).toBe(recorded(master, 'inst', 'build')[0][0]);
    const [min, max] = recorded(master, 'components.weighable', 'Initialize')[0] as [number, number];
    expect(components.weighable.type).toBe(write('weighable', 'type'));
    expect([components.weighable.min_weight, components.weighable.max_weight]).toEqual([min, max]);
    expect(components.weighable.weight).toBeGreaterThanOrEqual(min);
    expect(components.weighable.weight).toBeLessThanOrEqual(max);

    // A wet fish perishes no faster (ignorewentness).
    const before = components.perishable.perishremainingtime!;
    inst.setWet(true);
    context.advance(20);
    expect(before - components.perishable.perishremainingtime!).toBeCloseTo(20 * 1.5, 6);
  } finally {
    context.dispose();
  }
});

/** What a recording's callbacks did to the clip and the flop task, from the constructor's task on. */
function luaTrace({ operations }: Recording): unknown[][] {
  const start = operations.findIndex(o => o.name === 'ListenForEvent');
  return operations.slice(start).flatMap(o => {
    if (o.target === 'AnimState') {
      return [[o.name, ...o.args]];
    }
    if (o.target === 'task' && o.name === 'Cancel') {
      return [['Cancel']];
    }
    return o.name === 'DoTaskInTime' ? [['flop in', o.args[0]]] : [];
  });
}

/** The random numbers that gave a recording its weight, delays and idles, by the function that drew them, in order. */
function luaDraws(recording: Recording): Record<string, number[][]> {
  const [min, max] = CONFIG.weighable.minMax;
  const draws: Record<string, number[][]> = { CalcNewSize: [], flop: [], ondropped: [] };
  const [[weight]] = recorded(recording, 'components.weighable', 'SetWeight') as [[number]];
  let idles = 0;
  for (const o of recording.operations) {
    if (o.name === 'PushAnimation') {
      idles += 1;
    } else if (o.name === 'DoTaskInTime') {
      const delay = o.args[0] as number;
      if (o.source.line === 161) {
        const p = Math.cbrt((2 * (weight - min)) / (max - min) - 1);
        draws.CalcNewSize.push([(p + 1) / 2, (delay - 1) / 2]);
      } else if (o.source.line === 51) {
        draws.ondropped.push([delay / 3]);
      } else {
        draws.flop.push([(idles - 1) / 2, (delay - idles * 2) / 2]);
        idles = 0;
      }
    }
  }
  return draws;
}

it.each(['master', 'second-seed', 'third-seed', 'drop-pickup', 'no-pickup'])(
  'flops as the Lua recorded: %s',
  async name => {
    const expected = recording(name);
    const draws = luaDraws(expected);
    const trace: unknown[][] = [];
    // Each function draws the numbers its Lua call drew; everything else draws .5.
    let next: number[] = [];
    vi.spyOn(Math, 'random').mockImplementation(() => next.shift() ?? 0.5);
    const stopTrace = traceLuaCalls(call => {
      next = draws[call.name]?.shift() ?? next;
    });
    const DoTaskInTime = PrefabInstance.prototype.DoTaskInTime;
    vi.spyOn(PrefabInstance.prototype, 'DoTaskInTime').mockImplementation(function (
      this: PrefabInstance,
      time: number,
      fn: (inst: PrefabInstance) => void,
    ): EntityTask {
      const task = DoTaskInTime.call(this, time, fn);
      if ((fn as unknown) === flop) {
        trace.push(['flop in', time]);
        const Cancel = task.Cancel.bind(task);
        vi.spyOn(task, 'Cancel').mockImplementation(() => {
          trace.push(['Cancel']);
          Cancel();
        });
      }
      return task;
    });
    const context = await setup();
    try {
      const inst = await context.spawn();
      const [[weight]] = recorded(expected, 'components.weighable', 'SetWeight') as [[number]];
      expect(inst.components.weighable.weight).toBeCloseTo(Math.floor(weight * 100) / 100, 1);
      for (const play of ['PlayAnimation', 'PushAnimation'] as const) {
        const original = inst.AnimState[play].bind(inst.AnimState);
        vi.spyOn(inst.AnimState, play).mockImplementation((clip, loop = false) => {
          trace.push([play, clip, loop]);
          original(clip, loop);
        });
      }
      const player = testPlayer({ inventory: context.inventory, position });
      const { inventoryitem } = inst.components;
      for (const { task, run, set } of expected.scenario.steps!) {
        if (task) {
          context.advance((trace.findLast(([op]) => op === 'flop in')![1] as number) + 1 / 30);
        } else if (set) {
          inventoryitem.canbepickedup = false;
        } else if ((run as string[])[1] === 'SetOnDroppedFn') {
          inventoryitem.OnDropped();
        } else {
          inventoryitem.OnPutInInventory(player as never);
        }
      }
      const want = luaTrace(expected);
      expect(inst.flop_task === undefined).toBe(name === 'no-pickup' || name === 'drop-pickup');
      expect(trace.map(([op, ...args]) => [op, ...args.map(a => (typeof a === 'number' ? a.toFixed(6) : a))])).toEqual(
        want.map(([op, ...args]) => [op, ...args.map(a => (typeof a === 'number' ? a.toFixed(6) : a))]),
      );
      expect(Object.values(draws).flat()).toEqual([]);
    } finally {
      stopTrace();
      context.dispose();
    }
  },
);

it('answers loot, its adjective, a haunt and its end as the Lua recorded', async () => {
  const context = await setup();
  try {
    const inst = await context.spawn();
    const { weighable, inventoryitem, hauntable, perishable } = inst.components;
    for (const r of [0, 0.25, 0.5, 1]) {
      vi.spyOn(Math, 'random').mockReturnValue(r);
      expect(CalcNewSize()).toBe(((2 * r - 1) ** 3 + 1) / 2);
    }
    vi.restoreAllMocks();

    inst.PushEvent('on_loot_dropped', {});
    expect(weighable.prefab_override_owner).toBeUndefined();
    inst.PushEvent('on_loot_dropped', { dropper: { prefab: 'merm' } });
    expect([[weighable.prefab_override_owner]]).toEqual(
      recorded(recording('loot'), 'components.weighable', 'prefab_override_owner'),
    );

    const adjectives = [1, 0.4, 0.1].map(percent => {
      perishable.SetPercent(percent);
      return inst.displayadjectivefn!(inst);
    });
    const names = recorded(recording('adjective'), 'inst', 'displayadjectivefn', 'return').map(([name]) => name);
    expect(adjectives).toEqual(names.map(name => HUD_STRINGS[name as keyof typeof HUD_STRINGS]));
    perishable.SetPercent(1);

    const SetLanded = vi.spyOn(inventoryitem, 'SetLanded');
    const ghost = testPlayer({ position: { x: 4, y: 0, z: -6 } });
    inventoryitem.SetLanded(true, false);
    SetLanded.mockClear();
    expect(hauntable!.onhaunt!(inst as never, ghost as never)).toBe(true);
    expect(SetLanded.mock.calls[0]).toEqual(recorded(recording('haunt'), 'components.inventoryitem', 'SetLanded')[0]);

    const at = inst.getPosition().clone();
    const perished = vi.fn();
    inst.ListenForEvent('perished', perished);
    perishable.Perish();
    expect(perished).toHaveBeenCalledOnce();
    expect(inst.isRemoved).toBe(true);
    const [[replacement]] = recorded(recording('perish'), 'global', 'SpawnPrefab') as [[string]];
    const [left, ...others] = context.records()[replacement]!;
    expect(others).toEqual([]);
    expect(left.transform!.position[0]).toBeCloseTo(at.x, 5);
    expect(left.transform!.position[2]).toBeCloseTo(at.z, 5);
    expect(context.records().pondfish ?? []).toEqual([]);
  } finally {
    context.dispose();
  }
});

it('round-trips ground, held and packed fish through c_save, and stops them flopping where they are held', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    const ground = await context.spawn();
    ground.PushEvent('on_loot_dropped', { dropper: { prefab: 'merm' } });
    ground.components.perishable.LongUpdate(100);
    const idle = ground.sprite.sprite.value;
    await context.area.visit(new Vector3(300, 0, 300));
    await context.area.visit(position);
    expect(ground.sprite.sprite.value).toEqual(idle);

    expect(await context.command('c_give("pondfish")')).toMatchObject({ ok: true });
    const held = context.inventory.getEntity(inventorySlotAddress(0)) as PondfishInstance;
    expect(held).toBeInstanceOf(PondfishInstance);
    expect(held.flop_task).toBeUndefined();
    expect(await context.command('c_spawn("backpack")')).toMatchObject({ ok: true });
    const pack = context.inventory.entities.values().find(({ prefab }) => prefab === 'backpack')!;
    const packed = context.inventory.entities.create({ itemId: 'pondfish', count: 1 });
    expect(pack.components.container!.GiveItem(packed, 1)).toBe(true);
    packed.components.inventoryitem.OnPutInInventory(pack);

    const json = await saveOf(context);
    const save = deserializeSave(json, SAVE_CATALOG);
    await restored.registry.restoreAll(save.world.entities);
    loadSavedInventory(restored.inventory, save, SAVE_CATALOG.recipes);

    const again = restored.get(ground.entityId);
    expect(again).toBeInstanceOf(PondfishInstance);
    expect(again.getPosition().toArray()).toEqual(ground.getPosition().toArray());
    expect(again.components.weighable.OnSave()).toEqual({
      weight: ground.components.weighable.weight,
      prefab_override_owner: 'merm',
    });
    expect(again.components.perishable.perishremainingtime).toBeCloseTo(
      ground.components.perishable.perishremainingtime!,
      0,
    );
    expect(again.sprite.sprite.value).toMatchObject({ clip: { name: 'idle', loop: false } });
    expect(again.flop_task).toBeDefined();

    const entities = restored.inventory.entities;
    for (const [id, weight] of [
      [held.id, held.components.weighable.weight],
      [packed.id, packed.components.weighable!.weight],
    ] as const) {
      const loaded = entities.get(id) as PondfishInstance;
      expect(loaded.components.weighable.weight).toBe(weight);
      // inventory.lua and container.lua OnLoad: GiveItem's OnPutInInventory.
      expect(loaded.flop_task).toBeUndefined();
    }

    // Dropped again, it plays idle and flops within three seconds.
    const back = entities.get(held.id) as PondfishInstance & ItemEntity;
    restored.inventory.DropItem(back, true, true);
    expect(back.flop_task!.NextTime()! - GetTime()).toBeLessThanOrEqual(CONFIG.flop.dropped.span);

    const record = JSON.parse(json);
    record.world.entities.pondfish[0].components.weighable.size = 1;
    expect(() => deserializeSave(JSON.stringify(record), SAVE_CATALOG)).toThrow(/weighable/);
  } finally {
    restored.dispose();
    context.dispose();
  }
});
