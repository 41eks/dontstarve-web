import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { droppedContents } from '../../../tests/fixtures/droppedContents';
import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import white from '../../../tools/profile/snapshots/mushroom_light.json' with { type: 'json' };
import coloured from '../../../tools/profile/snapshots/mushroom_light2.json' with { type: 'json' };
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { prefabDisplay } from '@dontstarve-web/display';
import { inventorySlotAddress, type ItemEntity } from '@dontstarve-web/inventory';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { LIGHT_BATTERY_ITEMS } from '../src/containers';
import { MUSHROOM_LIGHT_CONFIG } from '../src/generated/mushroom_light.schema';
import { MUSHROOM_LIGHT2_CONFIG } from '../src/generated/mushroom_light2.schema';
import type { MushroomLightId, MushroomLightInstance } from '../src/mushroom_light';
import { EntityTask, prefabInstance } from '../src/prefabInstance';
import * as sound from '../src/sound';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { createPerishWorld } from '../../../tests/fixtures/perishWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import '../../../tests/fixtures/resetAnimationAssets';
import { testPlayer } from '../../../tests/fixtures/testPlayer';

const CONFIGS = { mushroom_light: MUSHROOM_LIGHT_CONFIG, mushroom_light2: MUSHROOM_LIGHT2_CONFIG };
const held = inventorySlotAddress(0);
const slot = (id: MushroomLightId, index: number) => ({ containerId: `world:${id}:lamp`, slotKey: String(index) });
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
  const play = vi
    .spyOn(sound, 'PlaySound')
    .mockReturnValue({ stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() });
  const inventory = createPickupInventory();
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
  } as unknown as WorldContext;
  const buildings = managedBuildings(world);
  cleanups.push(() => {
    buildings.dispose();
    inventory.dispose();
  });
  const load = (id: MushroomLightId, record: Record<string, unknown> = {}) =>
    prefabInstance<MushroomLightInstance>(
      buildings.spawnFromSave(id, {
        id: 'lamp',
        transform: { position: [3, 0, -6], rotationY: 0 },
        components: { building: {} },
        ...record,
      }),
    )!;
  return { inventory, buildings, load, play, fetched, collapse, awake };
}

it.each(['mushroom_light', 'mushroom_light2'] as const)(
  'loads a skinned %s with its bulbs lit without a transition, and sleeps and wakes the same',
  async id => {
    const CONFIG = CONFIGS[id];
    const { inventory, buildings, load, play, fetched, awake } = setup();
    const [skin] = Object.keys(CONFIG.skins);
    const inst = load(id, {
      skinname: skin,
      components: {
        building: {},
        container: {
          items: {
            1: { id: 'bulb-1', prefab: 'lightbulb', components: {} },
            2: { id: 'bulb-2', prefab: 'lightbulb', components: {} },
          },
        },
      },
    });
    const declared = () => ({
      clip: inst.sprite.sprite.value.clip,
      mult: inst.sprite.getMultColour(),
      light: inst.light.peek(),
    });
    expect(inst.AnimState.IsCurrentAnimation(CONFIG.clips.idle_on.name)).toBe(true);
    expect(play).not.toHaveBeenCalled();
    expect(inst.light.peek()).toEqual({
      radius: dstUnitsToWorld(CONFIG.lightStr[1].radius),
      falloff: CONFIG.lightStr[1].falloff,
      intensity: CONFIG.lightStr[1].intensity,
      colour: id === 'mushroom_light' ? [0.65, 0.65, 0.5] : [0.4, 0.4, 0.4],
    });
    for (const tag of [...CONFIG.tags, 'SnowCovered', 'blocker']) {
      expect(inst.hasTag(tag), tag).toBe(true);
    }
    expect(Object.keys(inst.components)).toEqual(expect.arrayContaining([...CONFIG.components]));
    await prefabDisplay(inst.transform.model)!.artLoaded();
    buildings.displays.update(1 / 30);
    expect(fetched).toEqual(
      expect.arrayContaining(
        [CONFIG.archive, CONFIG.skins[skin as never], 'snow.zip'].map(archive =>
          expect.stringContaining(`/anim/${archive}`),
        ),
      ),
    );
    const before = declared();
    awake.set(false);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(inst.status.value).toBe('asleep');
    awake.set(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(inst.status.value).toBe('active');
    expect(declared()).toEqual(before);
    expect(play).not.toHaveBeenCalled();
    expect(inventory.getEntity(slot(id, 1))?.prefab).toBe('lightbulb');
  },
);

interface RecordedItem {
  readonly prefab: string;
  readonly tags: readonly string[];
  readonly contents?: readonly RecordedItem[];
}
/** The items a scenario's `contents` step puts in the recorded container. */
const recordedItem = ({ prefab, tags, contents }: RecordedItem): ItemEntity =>
  ({
    prefab,
    hasTag: (tag: string) => tags.includes(tag),
    components: contents
      ? { container: { FindItem: (fn: (item: ItemEntity) => boolean) => contents.map(recordedItem).find(fn) } }
      : {},
  }) as unknown as ItemEntity;

type Trace = unknown[][];
const round = (value: unknown): unknown =>
  typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : Array.isArray(value) ? value.map(round) : value;

/** The bloom where it changes: the recorder leaves out a handle set again. */
function bloomChanges(trace: Trace): Trace {
  let bloom: unknown = false;
  return trace.filter(([kind, value]) => {
    if (kind !== 'bloom') {
      return true;
    }
    const changed = value !== bloom;
    bloom = value;
    return changed;
  });
}

/** The operations of a Lua recording that follow construction, with the Light's settings as each clip starts. */
function luaTrace(recording: (typeof coloured.recordings)[number]): Trace {
  const trace: Trace = [];
  const light: Record<string, unknown> = { on: false, colour: [0.65, 0.65, 0.5] };
  let constructed = false;
  for (const op of recording.operations) {
    const args = op.args as unknown[];
    const name = `${op.target}.${op.name}`;
    if (op.target === 'Light') {
      light[op.name === 'Enable' ? 'on' : op.name.slice(3).toLowerCase()] = op.name === 'SetColour' ? args : args[0];
    }
    if (!constructed) {
      constructed = op.target === 'inst' && op.name === 'OnLoad' && op.kind === 'write';
      continue;
    }
    switch (name) {
      case 'components.container.FindItems':
        trace.push(['FindItems', (args[0] as { name: string }).name, args[1]]);
        break;
      case 'components.preserver.SetPerishRateMultiplier':
        trace.push(['perish', args[0]]);
        break;
      case 'AnimState.SetMultColour':
        trace.push(['mult', args]);
        break;
      case 'AnimState.SetBloomEffectHandle':
      case 'AnimState.ClearBloomEffectHandle':
        trace.push(['bloom', op.name === 'SetBloomEffectHandle']);
        break;
      case 'AnimState.PlayAnimation': {
        const { on, radius, falloff, intensity, colour } = light;
        const lit = [dstUnitsToWorld(radius as number), falloff, intensity, colour];
        trace.push(['play', args[0], args[0] === 'burnt' ? undefined : on ? lit : false]);
        break;
      }
      case 'AnimState.PushAnimation':
        trace.push(['push', args[0], args[1]]);
        break;
      case 'SoundEmitter.PlaySound':
        trace.push(['sound', args[0]]);
        break;
      case 'inst.DoTaskInTime':
        trace.push(['task', args[0]]);
        break;
      case 'task.Cancel':
        trace.push(['cancel']);
        break;
      case 'components.container.DropEverything':
      case 'components.container.Close':
        trace.push([op.name]);
        break;
      case 'components.lootdropper.DropLoot':
      case 'inst.Remove':
        trace.push([op.name]);
        break;
      case 'inst.SetMaterial':
        trace.push(['collapse', args[0]]);
        break;
      case 'components.inspectable.getstatus':
        trace.push(['status', args[0]]);
        break;
      case 'inst.OnSave':
        trace.push(['save', (args[0] as { burnt?: boolean }).burnt ?? false]);
        break;
    }
  }
  return bloomChanges(trace).map(entry => entry.map(round));
}

/** Runs the scenario's steps on the real prefab, whose container finds the recorded items. */
function tsTrace(id: MushroomLightId, scenario: (typeof coloured.recordings)[number]['scenario']): Trace {
  const { load, play, collapse } = setup();
  const inst = load(id);
  const trace: Trace = [];
  const container = inst.components.container!;
  let contents: ItemEntity[] = [];
  vi.spyOn(container, 'FindItems').mockImplementation(fn => {
    const found = contents.filter(fn);
    trace.push(['FindItems', fn.name, found.length]);
    return found;
  });
  const spy = <T extends object>(target: T, method: keyof T & string, entry: (...args: never[]) => unknown[]) => {
    const original = target[method] as (...args: unknown[]) => unknown;
    vi.spyOn(target, method as never).mockImplementation(function (this: unknown, ...args: unknown[]) {
      trace.push(entry(...(args as never[])));
      return original.apply(this, args);
    } as never);
  };
  spy(inst.components.preserver, 'SetPerishRateMultiplier', (rate: number) => ['perish', rate]);
  spy(inst.AnimState, 'SetMultColour', (...rgba: number[]) => ['mult', rgba]);
  spy(inst.AnimState, 'SetBloomEffectHandle', () => ['bloom', true]);
  spy(inst.AnimState, 'ClearBloomEffectHandle', () => ['bloom', false]);
  spy(inst.AnimState, 'PlayAnimation', (clip: string) => {
    const light = inst.light.peek();
    const lit = light && [light.radius, light.falloff, light.intensity, light.colour];
    return ['play', clip, clip === 'burnt' ? undefined : (lit ?? false)];
  });
  spy(inst.AnimState, 'PushAnimation', (clip: string, loop: boolean) => ['push', clip, loop]);
  spy(inst, 'DoTaskInTime', (delay: number) => ['task', delay]);
  spy(EntityTask.prototype, 'Cancel', () => ['cancel']);
  spy(container, 'DropEverything', () => ['DropEverything']);
  // Container.dispose closes the container again as its component ends, which is no call of the prefab's.
  const dispose = container.dispose.bind(container);
  let disposing = false;
  vi.spyOn(container, 'dispose').mockImplementation(() => {
    disposing = true;
    dispose();
  });
  const close = container.Close.bind(container);
  vi.spyOn(container, 'Close').mockImplementation(doer => {
    if (!disposing) {
      trace.push(['Close']);
    }
    close(doer);
  });
  spy(inst.components.lootdropper!, 'DropLoot', () => ['DropLoot']);
  spy(inst, 'remove', () => ['Remove']);
  play.mockImplementation(((path: string) => {
    trace.push(['sound', path]);
    return { stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() };
  }) as never);
  collapse.mockImplementation((_size, _position, material) => trace.push(['collapse', material]));

  const save = () => inst.GetPersistData().building?.burnt ?? false;
  for (const step of (scenario as unknown as { steps: Record<string, unknown[]>[] }).steps) {
    if (step.contents) {
      contents = (step.contents as RecordedItem[]).map(recordedItem);
    } else if (step.event) {
      inst.PushEvent(step.event[0] as 'onbuilt');
    } else if (step.field) {
      trace.push(['status', inst.components.inspectable!.getstatus!(inst as never)]);
    } else if (step.taskAt) {
      scheduler.advance(step.taskAt as unknown as number);
    } else if (step.work) {
      // WorkedBy counts the work down itself; the recording's last hit is the callback pair of one WorkedBy.
      if (step.work[0] === 'SetOnWorkCallback' && !inst.hasTag('burnt')) {
        inst.components.workable!.WorkedBy(testPlayer());
      }
    } else if (step.save) {
      if (!inst.isRemoved) {
        trace.push(['save', save()]);
      }
    } else if (step.call) {
      const { burnt } = (step.call[1] ?? {}) as { burnt?: boolean };
      inst.OnLoad!(inst, { building: burnt ? { burnt } : {} });
    }
  }
  return bloomChanges(trace).map(entry => entry.map(round));
}

const REPLAYED = ['batteries', 'fulllight', 'colours', 'tints', 'work', 'burnt'];
const replays = [white, coloured].flatMap(snapshot =>
  (snapshot as unknown as typeof coloured).recordings
    .filter(({ scenario }) => REPLAYED.includes(scenario.name.replace('master-', '')))
    .map(recording => [snapshot.prefab as MushroomLightId, recording.scenario.name, recording] as const),
);
it.each(replays)('%s replays %s as the Lua recording does', (id, name, recording) => {
  const lua = luaTrace(recording);
  // The recording saves the hammered lamp after its Remove, which a removed entity does not do here.
  const expected = name === 'master-work' ? lua.filter(([kind]) => kind !== 'save') : lua;
  expect(expected.length).toBeGreaterThan(5);
  expect(tsTrace(id, recording.scenario)).toEqual(expected);
});

it('takes only light batteries, one a slot, and slows what it holds to its preserver’s rate', () => {
  const { inventory, load } = setup();
  const world = createPerishWorld();
  inventory.entities.bindPerishWorld(world);
  cleanups.push(() => world.dispose());
  inventoryItemWorld(inventory);
  const inst = load('mushroom_light2');
  inventory.add('cutgrass', 1);
  expect(inventory.transfer(held, slot('mushroom_light2', 0), 1)).toBe(false);
  for (const id of LIGHT_BATTERY_ITEMS) {
    const item = inventory.entities.create({ itemId: id, count: 1 } as never);
    inventory.configureItem(item);
    expect(item.hasTag('lightbattery'), id).toBe(true);
  }
  inventory.add('lightbulb', 3);
  const bulbs = inventorySlotAddress(1);
  expect(inventory.transfer(bulbs, slot('mushroom_light2', 0), 1)).toBe(true);
  expect(inst.light.peek()).toBeDefined();
  const loose = inventory.getEntity(bulbs)!.components.perishable;
  const kept = inventory.getEntity(slot('mushroom_light2', 0))!.components.perishable;
  const [looseFrom, keptFrom] = [loose, kept].map(item => item.perishremainingtime!);
  world.advance(100);
  for (const item of [loose, kept]) {
    item.flush();
  }
  const spent = (looseFrom - loose.perishremainingtime!) * MUSHROOM_LIGHT2_CONFIG.perishRate;
  expect(spent).toBeGreaterThan(0);
  expect(keptFrom - kept.perishremainingtime!).toBeCloseTo(spent);
});

it('c_spawn and c_save keep a lit lamp and a burnt one; c_give is refused', async () => {
  const first = setup();
  const id = 'mushroom_light2';
  const spawn = async (prefab: string) => {
    first.load(prefab as MushroomLightId);
    return true;
  };
  expect((await executeDebugCommand(`c_spawn("${id}"); c_give("lightbulb", 2)`, first.inventory, spawn)).ok).toBe(true);
  expect((await executeDebugCommand(`c_give("${id}")`, first.inventory)).ok).toBe(false);
  expect(first.inventory.transfer(held, slot(id, 0), 1)).toBe(true);
  let json = '';
  const save = async () => {
    const saved = await executeDebugCommand('c_save()', first.inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: { [id]: first.buildings.exportRecords().map(({ record }) => record) } as never,
          inventory: first.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(saved.ok).toBe(true);
    return deserializeSave(json, SAVE_CATALOG).world.entities[id]![0];
  };
  const lit = await save();
  const [lamp] = first.buildings.prefabs.instances(id);
  lamp.components.burnable!.Ignite();
  const burning = await save();
  expect(burning.components.building).toEqual({ burnt: true });

  const second = setup();
  const restored = second.load(id, lit as never);
  expect(restored.position.toArray()).toEqual([3, 0, -6]);
  expect(restored.AnimState.IsCurrentAnimation('idle_on')).toBe(true);
  expect(second.inventory.getEntity(slot(id, 0))?.prefab).toBe('lightbulb');

  const third = setup();
  const dropped = droppedContents();
  const burnt = third.load(id, burning as never);
  expect(burnt.AnimState.IsCurrentAnimation('burnt')).toBe(true);
  expect(burnt.light.peek()).toBeUndefined();
  expect(burnt.components.container).toBeUndefined();
  expect(dropped()).toHaveLength(1);
  burnt.components.workable!.WorkedBy(testPlayer());
  expect(burnt.isRemoved).toBe(true);
});
