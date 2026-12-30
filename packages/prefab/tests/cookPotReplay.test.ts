import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import recorded from '../../../tools/profile/snapshots/cookpot.json' with { type: 'json' };
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { prefabDisplay } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { createMemo, createSignal, GetTime, scheduler } from '@dontstarve-web/signals';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { InventoryItem } from '../../componets/src/inventoryitem';
import { Perishable } from '../../componets/src/perishable';
import type { StewerSaveData } from '../../componets/src/stewer';
import type { CookPotInstance } from '../src/cook_pot';
import { COOKPOT_CONFIG as CONFIG } from '../src/generated/cookpot.schema';
import { InstanceAnimState } from '../src/instanceAnimState';
import { prefabInstance } from '../src/prefabInstance';
import * as physics from '../src/physics';
import * as sound from '../src/sound';
import { SoundEmitter } from '../src/soundEmitter';
import { TheSim } from '../src/TheSim';
import type { WorldContext } from '../src/worldContext';
import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import '../../../tests/fixtures/resetAnimationAssets';
import { testPlayer } from '../../../tests/fixtures/testPlayer';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  cleanups.push(BindTileMapSize(2 ** 13));
  const awake = createSignal(true);
  const fetched: string[] = [];
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: vi.fn(), style: {} }),
    body: { appendChild: vi.fn() },
  });
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    return new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)));
  });
  vi.spyOn(sound, 'PlaySound').mockReturnValue({
    looping: false,
    stop: vi.fn(),
    isPlaying: () => false,
    setVolume: vi.fn(),
  });
  const inventory = createPickupInventory();
  inventoryItemWorld(inventory);
  const collapse = vi.fn();
  mockWorldFx({ spawn: vi.fn(), collapse });
  const world = {
    scene: new THREE.Scene(),
    player: new THREE.Object3D(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    tickingarea: () => createMemo(() => awake.get()),
    registerContainer: (...args: Parameters<typeof inventory.registerContainer>) =>
      inventory.registerContainer(...args),
    unregisterContainer: (...args: Parameters<typeof inventory.unregisterContainer>) =>
      inventory.unregisterContainer(...args),
    restoreItem: (record: Parameters<typeof inventory.entities.restore>[0]) => {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
  } as unknown as WorldContext;
  const buildings = managedBuildings(world);
  cleanups.push(() => {
    buildings.dispose();
    inventory.dispose();
  });
  const load = (record: Record<string, unknown> = {}) =>
    prefabInstance<CookPotInstance>(
      buildings.spawnFromSave('cookpot', {
        id: 'pot',
        transform: { position: [10, 0, 20], rotationY: 0 },
        components: { building: {} },
        ...record,
      }),
    )!;
  return { inventory, buildings, load, fetched, collapse, awake };
}

it('loads its art, tags, hail and spoiling product, and keeps its look through a tile sleep', async () => {
  const { buildings, load, fetched, awake } = setup();
  const stewer = {
    product: 'meatballs',
    done: true,
    product_spoilage: 0.75,
    spoiltime: 3600,
    remainingtime: 3000,
    ingredient_prefabs: ['meat', 'carrot', 'carrot', 'carrot'],
    chef_id: 'KU_cook',
  };
  const hail = { workleft: 2, buildupcurrent: 0.83125 };
  const inst = load({
    skinname: 'cookpot_kitchen',
    components: { building: {}, stewer, lunarhailbuildup: hail },
  });
  const look = () => {
    const { clip, snowCovered } = inst.sprite.sprite.value;
    return [clip?.name, clip?.loop ?? false, snowCovered, inst.skinId, inst.light.json.value];
  };
  const loaded = [CONFIG.clips.idle_full.name, false, true, 'cookpot_kitchen', undefined];
  expect(look()).toEqual(loaded);
  expect(inst.minimap.icon).toBe(CONFIG.minimapIcon);
  expect(inst.deploySmartRadius).toBe(dstUnitsToWorld(CONFIG.deployRadius));
  expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'stewer', 'donecooking', 'SnowCovered']));
  expect(Object.keys(inst.components)).toEqual(expect.arrayContaining([...CONFIG.components]));
  await prefabDisplay(inst.transform.model)!.artLoaded();
  buildings.displays.update(1 / 30);
  await vi.waitFor(() =>
    expect(fetched).toEqual(
      expect.arrayContaining(
        [CONFIG.archive, CONFIG.skins.cookpot_kitchen, 'snow.zip', 'cook_pot_food.zip'].map(archive =>
          expect.stringContaining(`/anim/${archive}`),
        ),
      ),
    ),
  );
  awake.set(false);
  await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
  awake.set(true);
  await vi.waitFor(() => expect(inst.status.value).toBe('active'));
  expect(look()).toEqual(loaded);
  expect(inst.GetPersistData()).toMatchObject({ stewer, lunarhailbuildup: hail });
});

type Trace = unknown[][];
type Recording = (typeof recorded.recordings)[number];
type Step = Record<string, never> & {
  readonly time?: number;
  readonly fixture?: string;
  readonly component?: readonly [name: string, method: string, ...args: unknown[]];
  readonly work?: readonly [setter: string, workleft: number, numworks: number];
  readonly call?: readonly [method: string, ...args: unknown[]];
};

/** The stewer tags its ondone, oncheckready and onnotready write. */
const TAGS = ['donecooking', 'readytocook'];
const EVENTS = ['onopen', 'onclose', 'itemget', 'itemlose'];
/** The ported tasks run at the first tick at or after their time, up to a tick later than the recording runs them. */
const near = (value: unknown): unknown => {
  if (typeof value === 'number' && !Number.isInteger(value)) {
    return expect.closeTo(value, value > 1 ? 1 : 4);
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, near(field)]));
  }
  return value;
};
const isNil = (value: unknown) => (value as { kind?: string } | undefined)?.kind === 'nil';

/** What the Lua does once fn has returned: container:WidgetSetup is its last call. */
function luaTrace({ operations, entity: pot }: Recording): Trace {
  const steps = operations.slice(operations.findLastIndex(({ name }) => name === 'WidgetSetup') + 1);
  const names = new Map<unknown, unknown>();
  for (const { name, args } of steps) {
    if (name === 'SpawnPrefab') {
      names.set((args as unknown as [string, { entity: number }])[1].entity, args[0]);
    }
  }
  return steps.flatMap(({ target, name, kind, args, entity }): Trace => {
    const [first, second, third] = args as unknown[];
    const item = names.get(entity);
    if (kind === 'return') {
      return ['getstatus', 'Harvest'].includes(name) || target === 'components.stewer'
        ? [['return', name, isNil(first) ? false : near(first)]]
        : [];
    }
    if (kind !== 'call') {
      return [];
    }
    switch (`${target}.${name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return entity === pot ? [[name, first, second ?? false]] : [];
      case 'AnimState.Show':
      case 'AnimState.Hide':
      case 'Light.Enable':
        return entity === pot ? [[name, first]] : [];
      case 'AnimState.OverrideSymbol':
        return entity === pot ? [[name, first, second, third]] : [];
      case 'SoundEmitter.PlaySound':
        return [[name, first, second]];
      case 'SoundEmitter.KillSound':
        return [[name, first]];
      case 'inst.AddTag':
      case 'inst.RemoveTag':
        return entity === pot && TAGS.includes(first as string) ? [[name, first]] : [];
      case 'inst.PushEvent':
        return first === 'learncookbookrecipe'
          ? [[name, first, second]]
          : entity === pot && EVENTS.includes(first as string)
            ? [[name, first]]
            : [];
      case 'inst.DoTaskInTime':
        return entity === pot && ['dostew', 'dospoil'].includes((second as { name?: string }).name!)
          ? [[name, near(first)]]
          : [];
      case 'global.SpawnPrefab':
      case 'inst.SetMaterial':
        return [[name, first]];
      case 'global.LaunchAt':
        return [[name, names.get((first as { entity: number }).entity)]];
      case 'components.inventory.GiveItem':
        return [[name, names.get((first as { entity: number }).entity)]];
      case 'components.perishable.SetPercent':
        return [[name, item, near(first)]];
      case 'components.perishable.StartPerishing':
      case 'components.inventoryitem.OnDropped':
        return item === undefined ? [] : [[name, item]];
      case 'components.lootdropper.DropLoot':
      case 'components.burnable.Extinguish':
        return [[name]];
      case 'inst.Remove':
        return entity === pot ? [[name]] : [];
      default:
        return [];
    }
  });
}

/** The same calls of the port's pot, its products and its cook, from now on. */
function traceCalls(
  inst: CookPotInstance,
  cook: ReturnType<typeof testPlayer>,
  collapse: ReturnType<typeof vi.fn>,
): Trace {
  const trace: Trace = [];
  let removed = false;
  const spy = (target: object, method: string, entry: (self: never, ...args: never[]) => unknown[] | undefined) => {
    const methods = target as Record<string, (...args: unknown[]) => unknown>;
    const original = methods[method];
    vi.spyOn(methods, method).mockImplementation(function (this: unknown, ...args) {
      const call = entry(this as never, ...(args as never[]));
      // Removing the pot disposes its components, whose own clearing is no call of the prefab's.
      if (call && !removed) {
        trace.push(call);
      }
      return original.apply(this, args);
    });
  };
  const own = (part: unknown) => part === inst.AnimState;
  for (const method of ['PlayAnimation', 'PushAnimation']) {
    spy(InstanceAnimState.prototype, method, (self, clip, loop) =>
      own(self) ? [method, clip, loop ?? false] : undefined,
    );
  }
  for (const method of ['Show', 'Hide']) {
    spy(InstanceAnimState.prototype, method, (self, layer) => (own(self) ? [method, layer] : undefined));
  }
  spy(InstanceAnimState.prototype, 'OverrideSymbol', (self, symbol, build, source) =>
    own(self) ? ['OverrideSymbol', symbol, build, source] : undefined,
  );
  spy(SoundEmitter.prototype, 'PlaySound', (self, path, name) =>
    self === inst.SoundEmitter ? ['PlaySound', path, name] : undefined,
  );
  // PlaySound itself kills the sound of its name.
  spy(SoundEmitter.prototype, 'KillSound', (self, name) =>
    self === inst.SoundEmitter && !(trace.at(-1)?.[0] === 'PlaySound' && trace.at(-1)?.[2] === name)
      ? ['KillSound', name]
      : undefined,
  );
  spy(inst.light, 'set', (_self, light: unknown) => ['Enable', light !== null]);
  spy(inst, 'addTag', (_self, tag: string) => (TAGS.includes(tag) ? ['AddTag', tag] : undefined));
  spy(inst, 'removeTag', (_self, tag: string) => (TAGS.includes(tag) ? ['RemoveTag', tag] : undefined));
  spy(inst, 'PushEvent', (_self, event: string) => (EVENTS.includes(event) ? ['PushEvent', event] : undefined));
  spy(cook, 'PushEvent', (_self, event: string, data) =>
    event === 'learncookbookrecipe' ? ['PushEvent', event, data] : undefined,
  );
  spy(inst, 'DoTaskInTime', (_self, seconds: number) =>
    new Error().stack!.includes('stewer.ts') ? ['DoTaskInTime', seconds] : undefined,
  );
  // The product stays where the harvest made it.
  vi.spyOn(cook.components.inventory!, 'GiveItem').mockImplementation((item: ItemEntity) => {
    trace.push(['GiveItem', item.prefab]);
    return true;
  });
  const { LaunchAt } = physics;
  vi.spyOn(physics, 'LaunchAt').mockImplementation((item, ...args) => {
    trace.push(['LaunchAt', (item as ItemEntity).prefab]);
    LaunchAt(item, ...args);
  });
  let spawned: string[] = [];
  spy(Perishable.prototype, 'SetPercent', ({ inst: item }: { inst: ItemEntity }, percent) =>
    spawned.includes(item.prefab) ? ['SetPercent', item.prefab, percent] : undefined,
  );
  spy(Perishable.prototype, 'StartPerishing', ({ inst: item }: { inst: ItemEntity }) =>
    trace.at(-1)?.[0] === 'SetPercent' && spawned.includes(item.prefab) ? ['StartPerishing', item.prefab] : undefined,
  );
  spy(InventoryItem.prototype, 'OnDropped', ({ inst: item }: { inst: ItemEntity }) =>
    spawned.includes(item.prefab) ? ['OnDropped', item.prefab] : undefined,
  );
  // What it drops is the loot dropper's.
  vi.spyOn(inst.components.lootdropper!, 'DropLoot').mockImplementation(() => {
    trace.push(['DropLoot']);
    return undefined as never;
  });
  // Burning down removes the burnable, which puts itself out; the recording's stand-in does not.
  spy(inst.components.burnable!, 'Extinguish', () => (inst.hasTag('burnt') ? undefined : ['Extinguish']));
  const { remove } = inst;
  vi.spyOn(inst, 'remove').mockImplementation(() => {
    trace.push(['Remove']);
    removed = true;
    remove.call(inst);
  });
  // setup's mockWorldFx already answers for collapse_small.
  const mocked = vi.mocked(TheSim.SpawnPrefab);
  const spawn = mocked.getMockImplementation()!;
  mocked.mockImplementation(((prefab: string, ...args: [never, never]) => {
    const item = spawn(prefab, ...args);
    if (!prefab.startsWith('collapse_')) {
      spawned = [...spawned, prefab];
      trace.push(['SpawnPrefab', prefab]);
    }
    return item;
  }) as never);
  collapse.mockImplementation((size: string, _position: unknown, material: string) =>
    trace.push(['SpawnPrefab', `collapse_${size}`], ['SetMaterial', material]),
  );
  return trace;
}

/** Runs one step of a recorded scenario on the port. */
function run(
  step: Step,
  {
    inst,
    cook,
    trace,
    ingredient,
  }: {
    inst: CookPotInstance;
    cook: ReturnType<typeof testPlayer>;
    trace: Trace;
    ingredient(name: string, percent?: number): ItemEntity;
  },
): void {
  const { container, stewer, workable, burnable, inspectable } = inst.components;
  if (step.taskAt !== undefined || step.task) {
    // The recording runs the stewer's task when it is due; here the scheduler does, at its tick.
    const { task } = stewer!;
    expect(task).toBeDefined();
    scheduler.advance(Math.max(0, stewer!.targettime! - GetTime() - 1 / 30));
    for (let tick = 0; stewer!.task === task; tick++) {
      expect(tick).toBeLessThan(4);
      scheduler.advance(1 / 30);
    }
    return;
  }
  if (step.time !== undefined) {
    scheduler.advance(step.time - GetTime());
  }
  if (step.event) {
    inst.PushEvent('onbuilt', { builder: cook } as never);
  } else if (step.field) {
    trace.push(['return', 'getstatus', inspectable!.getstatus!(inst as never, cook as never)]);
  } else if (step.work) {
    const [setter, workleft, numworks] = step.work;
    if (setter === 'SetOnFinishCallback') {
      workable!['onfinish']!(inst, cook as never);
    } else {
      workable!['onwork']!(inst, cook as never, workleft, numworks);
    }
  } else if (step.run) {
    burnable!.onburnt!(inst as never);
  } else if (step.call) {
    const [method, ...data] = step.call;
    if (method === 'OnLoad') {
      const { burnt } = (data[0] ?? {}) as { burnt?: boolean };
      inst.OnLoad!(inst, burnt ? { building: { burnt } } : {});
    } else {
      inst.OnLoadPostPass!(inst, {} as never, data[1] as never);
    }
  } else if (step.component) {
    const [, method, ...args] = step.component;
    if (method === 'Harvest') {
      trace.push(['return', method, stewer!.Harvest(args.length ? cook : undefined)]);
    } else if (method === 'OnSave') {
      trace.push(['return', method, stewer!.OnSave()]);
    } else if (method === 'OnLoad') {
      stewer!.OnLoad(args[0] as StewerSaveData);
    } else if (method === 'LongUpdate') {
      stewer!.LongUpdate(args[0] as number);
    } else {
      stewer!.StartCooking();
    }
  } else if (step.fixture) {
    const given = /GiveItem\(ingredient\("(\w+)", ([\w.]+)\)\)/.exec(step.fixture);
    if (given) {
      container!.GiveItem(ingredient(given[1], given[2] === 'nil' ? undefined : Number(given[2])));
    } else if (step.fixture.includes(':Open(cook)')) {
      container!.Open(cook);
    } else if (step.fixture.includes(':Close(cook)')) {
      container!.Close(cook);
    } else if (step.fixture.includes(':StartCooking(cook)')) {
      stewer!.StartCooking(cook);
    } else {
      throw new Error(`Unknown fixture ${step.fixture}`);
    }
  } else if (!step.save) {
    throw new Error(`Unknown step ${JSON.stringify(step)}`);
  }
}

/** Every scenario with steps but the hat's, whose item is not ported (preparednonfoods.lua). */
const replayed = recorded.recordings.filter(({ scenario }) => 'steps' in scenario && scenario.name !== 'master-hat');

it.each(replayed.map(({ scenario }) => scenario.name))('does what the Lua crock pot recorded: %s', name => {
  const recording = recorded.recordings.find(({ scenario }) => scenario.name === name)!;
  const { load, collapse, inventory } = setup();
  const inst = load();
  const cook = Object.assign(testPlayer({ position: inst.position }), { userid: 'KU_cook' });
  if (name === 'master-burning') {
    vi.spyOn(inst.components.burnable!, 'IsBurning').mockReturnValue(true);
  }
  const ingredient = (prefab: string, percent?: number) => {
    const item = inventory.entities.create({ itemId: prefab, count: 1 });
    inventory.configureItem(item);
    if (percent !== undefined) {
      vi.spyOn(item.components.perishable!, 'GetPercent').mockReturnValue(percent);
    }
    return item;
  };
  const trace = traceCalls(inst, cook, collapse);
  const [, ...steps] = (recording.scenario as unknown as { steps: Step[] }).steps;
  for (const step of steps) {
    run(step, { inst, cook, trace, ingredient });
  }
  const lua = luaTrace(recording);
  expect(trace).toEqual(lua);
});
