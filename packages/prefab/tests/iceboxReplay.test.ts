import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import recorded from '../../../tools/profile/snapshots/icebox.json' with { type: 'json' };
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { prefabDisplay } from '@dontstarve-web/display';
import { inventorySlotAddress } from '@dontstarve-web/inventory';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { ICEBOX_CONFIG as CONFIG } from '../src/generated/icebox.schema';
import type { IceBoxInstance } from '../src/icebox';
import { ICEBOX_COFFIN_BAT_ID } from '../src/icebox_coffin_bat_fx';
import { InstanceAnimState } from '../src/instanceAnimState';
import { PrefabInstance, prefabInstance } from '../src/prefabInstance';
import * as sound from '../src/sound';
import { SoundEmitter } from '../src/soundEmitter';
import { TheSim } from '../src/TheSim';
import type { WorldContext } from '../src/worldContext';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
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
  const play = vi
    .spyOn(sound, 'PlaySound')
    .mockReturnValue({ looping: false, stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() });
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
    prefabInstance<IceBoxInstance>(
      buildings.spawnFromSave('icebox', {
        id: 'box',
        transform: { position: [3, 0, -6], rotationY: 0 },
        components: { building: {} },
        ...record,
      }),
    )!;
  return { inventory, buildings, load, play, fetched, collapse, awake };
}

it('loads its art, tags, hail, food and idle loop, and keeps its clip and skin through a tile sleep', async () => {
  const { inventory, buildings, load, play, fetched, awake } = setup();
  const slot = { containerId: 'world:icebox:box', slotKey: '0' };
  const hail = { workleft: 3, buildupcurrent: 0.83125 };
  const inst = load({
    skinname: 'icebox_victorian',
    components: {
      building: {},
      container: {
        items: {
          1: { id: 'meat-1', prefab: 'meat', components: { stackable: { stack: 2 } } },
          2: { id: 'ice-1', prefab: 'ice', components: { stackable: { stack: 39 } } },
        },
      },
      lunarhailbuildup: hail,
    },
  });
  const look = () => {
    const { clip, snowCovered } = inst.sprite.sprite.value;
    return [clip?.name, clip?.loop ?? false, snowCovered, inst.skinId, inst.AnimState.IsCurrentAnimation('closed')];
  };
  const loaded = [CONFIG.initialClip, CONFIG.loop, true, 'icebox_victorian', true];
  expect(look()).toEqual(loaded);
  expect(inst.minimap.icon).toBe(CONFIG.minimapIcon);
  expect(inst.deploySmartRadius).toBe(dstUnitsToWorld(CONFIG.deployRadius));
  expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'SnowCovered']));
  expect(Object.keys(inst.components)).toEqual(expect.arrayContaining([...CONFIG.components]));
  await prefabDisplay(inst.transform.model)!.artLoaded();
  buildings.displays.update(1 / 30);
  expect(fetched).toEqual(
    expect.arrayContaining(
      [CONFIG.archive, CONFIG.skins.icebox_victorian, 'snow.zip'].map(archive =>
        expect.stringContaining(`/anim/${archive}`),
      ),
    ),
  );
  awake.set(false);
  await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
  awake.set(true);
  await vi.waitFor(() => expect(inst.status.value).toBe('active'));
  expect(look()).toEqual(loaded);
  expect(play).toHaveBeenCalledExactlyOnceWith(CONFIG.sounds.idle[0], expect.anything());
  expect(inventory.getEntity(slot)?.prefab).toBe('meat');
  expect(inventory.getEntity({ ...slot, slotKey: '1' })?.prefab).toBe('ice');
  expect(inst.GetPersistData()).toMatchObject({ lunarhailbuildup: hail });

  // params.icebox.itemtestfn: what neither perishes nor has the icebox_valid tag stays out.
  inventory.add('cutgrass', 1);
  expect(inventory.transfer(inventorySlotAddress(0), { ...slot, slotKey: '2' }, 1)).toBe(false);
});

type Trace = unknown[][];
type Recording = (typeof recorded.recordings)[number];
type Callback = { name?: string };
const round = (seconds: number) => Math.round(seconds * 1e6) / 1e6;

/** What the Lua does once fn has returned: its last call is AddHauntableDropItemOrWork's SetOnHauntFn. */
function luaTrace({ operations, entity: box }: Recording): Trace {
  const constructed = operations.findLastIndex(op => op.name === 'SetOnHauntFn' && op.kind === 'call');
  const steps = operations.slice(constructed + 1);
  const names = new Map<unknown, unknown>([[box, 'icebox']]);
  for (const { name, args } of steps) {
    if (name === 'SpawnPrefab') {
      names.set((args as unknown as [string, { entity: number }])[1].entity, args[0]);
    }
  }
  return steps.flatMap(({ target, name, kind, args, entity }): Trace => {
    const [first, second, third, , fifth] = args as unknown[];
    const owner = names.get(entity) ?? ICEBOX_COFFIN_BAT_ID;
    if (kind === 'return') {
      return [['return', name, (first as { kind?: string } | undefined)?.kind === 'nil' ? undefined : first]];
    }
    switch (`${target}.${name}`) {
      case 'AnimState.PlayAnimation':
        return [[owner, name, first, second ?? false]];
      case 'AnimState.PushAnimation':
        // The frost's PushAnimation("loop") leaves the loop argument out, which the port passes as true.
        return [[owner, name, first, second ?? true]];
      case 'AnimState.OverrideItemSkinSymbol':
        return [[owner, name, first, second, third, fifth]];
      case 'SoundEmitter.PlaySound':
        return [[owner, name, first, typeof third === 'number' ? round(third) : undefined]];
      case 'inst.ListenForEvent':
      case 'inst.RemoveEventCallback':
        return entity === box ? [[owner, name, first, (second as Callback).name]] : [];
      case 'inst.DoTaskInTime':
        return [[owner, name, owner === ICEBOX_COFFIN_BAT_ID ? '5-6 frames' : round(first as number)]];
      case 'inst.SetMaterial':
      case 'global.SpawnPrefab':
        return [[name, first]];
      case 'components.container.DropEverything':
      case 'components.container.Close':
      case 'components.lootdropper.DropLoot':
        return [[name]];
      case 'inst.Remove':
        return entity === box ? [[owner, name]] : [];
      default:
        return [];
    }
  });
}

/** The same calls of the port's box and of the effects it spawns, from now on. */
function traceCalls(inst: IceBoxInstance, collapse: ReturnType<typeof vi.fn>): Trace {
  const trace: Trace = [];
  const spy = (target: object, method: string, entry: (self: never, ...args: never[]) => unknown[] | undefined) => {
    const methods = target as Record<string, (...args: unknown[]) => unknown>;
    const original = methods[method];
    vi.spyOn(methods, method).mockImplementation(function (this: unknown, ...args) {
      const call = entry(this as never, ...(args as never[]));
      // Removing the box disposes its components, whose own closing is no call of the prefab's.
      if (call && trace.at(-1)?.[1] !== 'Remove') {
        trace.push(call);
      }
      return original.apply(this, args);
    });
  };
  const ours = [
    'icebox',
    ICEBOX_COFFIN_BAT_ID,
    ...[...Object.values(CONFIG.frostFx), ...Object.values(CONFIG.openFx)].map(({ prefab }) => prefab),
  ];
  const owners = new Map<unknown, string>();
  const own = (entity: PrefabInstance, part: unknown) => {
    owners.set(part, entity.prefab);
    return entity.prefab;
  };
  own(inst, inst.AnimState);
  own(inst, inst.SoundEmitter);
  // An effect's AnimState and SoundEmitter are first reached from its fn.
  const animState = Object.getOwnPropertyDescriptor(PrefabInstance.prototype, 'AnimState')!.get!;
  vi.spyOn(PrefabInstance.prototype, 'AnimState', 'get').mockImplementation(function (this: PrefabInstance) {
    const part = animState.call(this) as InstanceAnimState;
    own(this, part);
    return part;
  });
  const addSoundEmitter = PrefabInstance.prototype.AddSoundEmitter;
  vi.spyOn(PrefabInstance.prototype, 'AddSoundEmitter').mockImplementation(function (this: PrefabInstance) {
    const part = addSoundEmitter.call(this);
    own(this, part);
    return part;
  });
  const clip = (method: string) =>
    spy(InstanceAnimState.prototype, method, (self, name, loop) => [owners.get(self), method, name, loop ?? false]);
  clip('PlayAnimation');
  clip('PushAnimation');
  spy(InstanceAnimState.prototype, 'OverrideItemSkinSymbol', (self, symbol, skin, source, _guid, base) =>
    owners.get(self) === undefined
      ? undefined
      : [owners.get(self), 'OverrideItemSkinSymbol', symbol, skin, source, base],
  );
  spy(SoundEmitter.prototype, 'PlaySound', (self, path, _name, volume?: number) => [
    owners.get(self),
    'PlaySound',
    path,
    volume === undefined ? undefined : round(volume),
  ]);
  for (const method of ['ListenForEvent', 'RemoveEventCallback']) {
    spy(PrefabInstance.prototype, method, (self: PrefabInstance, event, fn: Callback) =>
      self === inst ? ['icebox', method, event, fn.name] : undefined,
    );
  }
  spy(PrefabInstance.prototype, 'DoTaskInTime', ({ prefab }: PrefabInstance, seconds: number) => {
    if (prefab === ICEBOX_COFFIN_BAT_ID) {
      expect([5, 6]).toContain(Math.round(seconds * 30));
    }
    return ours.includes(prefab)
      ? [prefab, 'DoTaskInTime', prefab === ICEBOX_COFFIN_BAT_ID ? '5-6 frames' : round(seconds)]
      : undefined;
  });
  spy(inst.components.container!, 'DropEverything', () => ['DropEverything']);
  spy(inst.components.container!, 'Close', () => ['Close']);
  spy(inst.components.lootdropper!, 'DropLoot', () => ['DropLoot']);
  spy(inst, 'remove', () => ['icebox', 'Remove']);
  // setup's mockWorldFx already answers for collapse_small.
  const mocked = vi.mocked(TheSim.SpawnPrefab);
  const spawn = mocked.getMockImplementation()!;
  mocked.mockImplementation(((prefab: string, ...args: [never, never]) => {
    const fx = spawn(prefab, ...args);
    // The Lua makes the bat with CreateEntity.
    if (ours.includes(prefab) && prefab !== ICEBOX_COFFIN_BAT_ID) {
      trace.push(['SpawnPrefab', prefab]);
    }
    return fx;
  }) as never);
  collapse.mockImplementation((size: string, _position: unknown, material: string) =>
    trace.push(['SpawnPrefab', `collapse_${size}`], ['SetMaterial', material]),
  );
  return trace;
}

const recording = (name: string) => recorded.recordings.find(({ scenario }) => scenario.name === name)!;

it.each(['master-use', 'master-haunt'])('does what the Lua ice box recorded: %s', name => {
  const { load, collapse } = setup();
  const inst = load();
  const trace = traceCalls(inst, collapse);
  const { container, workable, hauntable } = inst.components;
  const worker = testPlayer();
  for (const step of (recording(name).scenario as unknown as { steps: Record<string, [string, never, never]>[] })
    .steps) {
    if (step.event) {
      inst.PushEvent('onbuilt', { builder: worker } as never);
    } else if (step.field) {
      const field = step.field[1] as 'onopenfn' | 'onclosefn';
      trace.push(['return', field, container![field]!(inst, worker)]);
    } else if (step.run) {
      trace.push(['return', step.run[1], hauntable!.onhaunt!(inst as never, worker as never)]);
    } else {
      const [setter, workleft, numworks] = step.work;
      if (setter === 'SetOnFinishCallback') {
        workable!['onfinish']!(inst, worker as never);
      } else {
        workable!['onwork']!(inst, worker as never, workleft, numworks);
      }
    }
  }
  const lua = luaTrace(recording(name));
  expect(lua.length).toBeGreaterThan(0);
  expect(trace).toEqual(lua);
});

const frosts = Object.entries(CONFIG.frostFx);
it.each(frosts)('breathes the frost the Lua recorded until it closes: %s', (skin, { prefab, clipSeconds }) => {
  const { load, collapse, buildings } = setup();
  const inst = load();
  const trace = traceCalls(inst, collapse);
  const fx = () => [...buildings.prefabs.instances(prefab)];
  inst.skinId = skin;
  inst.PushEvent('onopen');
  inst.PushEvent('onopen');
  expect(fx().map(({ position, persists }) => [position.toArray(), persists])).toEqual([[[3, 0, -6], false]]);
  // Half a second into its loop.
  scheduler.advance(clipSeconds.pre + 0.5);
  inst.PushEvent('onclose');
  (fx()[0] as unknown as { Kill(): void }).Kill();
  scheduler.advance(clipSeconds.loop - 0.5);
  inst.PushEvent('onclose');
  inst.PushEvent('onopen');
  scheduler.advance(0.5);
  inst.skinId = undefined;
  expect(trace).toEqual(luaTrace(recording(`master-${skin}`)));
  scheduler.advance(10);
  expect(fx()).toEqual([]);
  expect(inst._frostfx).toBeUndefined();
});

it('starts the frost of a skin it is given while open, and lets it go as the box is removed', () => {
  const { load, collapse, buildings } = setup();
  const inst = load();
  const trace = traceCalls(inst, collapse);
  trace.push(['return', 'onopenfn', inst.components.container!.onopenfn!(inst, testPlayer())]);
  inst.skinId = 'icebox_crystal';
  expect(trace).toEqual(luaTrace(recording('master-reskin-open')));
  inst.remove();
  scheduler.advance(10);
  expect([...buildings.prefabs.instances('icebox_crystal_fx')]).toEqual([]);
});

it.each([42, 43, 44, 45, 46])('lets out the bats the Lua recorded with seed %i', seed => {
  const { load, collapse, buildings } = setup();
  const inst = load();
  const trace = traceCalls(inst, collapse);
  const lua = luaTrace(recording(`master-icebox_coffin-${seed}`));
  const variation = Number(String(lua.find(([owner]) => owner === ICEBOX_COFFIN_BAT_ID)![2]).slice(3));
  vi.spyOn(Math, 'random').mockReturnValue((variation - 0.5) / 3);
  inst.skinId = 'icebox_coffin';
  inst.PushEvent('onopen');
  scheduler.advance(1.2);
  inst.PushEvent('onopen');
  scheduler.advance(0.1);
  inst.PushEvent('onopen');
  scheduler.advance(0.1);
  expect([...buildings.prefabs.instances(ICEBOX_COFFIN_BAT_ID)].at(-1)?.position.toArray()).toEqual([3, 0, -6]);
  scheduler.advance(10);
  inst.skinId = undefined;
  // The recording draws the second opening's bats alone; here each opening's fly.
  const bats = (entry: unknown[]) => entry[0] === ICEBOX_COFFIN_BAT_ID;
  expect(trace.filter(entry => !bats(entry))).toEqual(lua.filter(entry => !bats(entry)));
  const [clip, ...flutter] = lua.filter(bats);
  const drawn = trace.filter(bats);
  expect(drawn.filter(entry => entry[1] === 'PlayAnimation')).toEqual([clip, clip]);
  // animover takes the bats before their last flutters when their clip is shorter.
  const flown = drawn.filter(entry => entry[1] === 'PlaySound').map(entry => entry[3]);
  const volumes = flutter.filter(entry => entry[1] === 'PlaySound').map(entry => entry[3]);
  expect(volumes.filter(volume => flown.includes(volume))).toEqual([...new Set(flown)].sort((a, b) => +b! - +a!));
  expect([...buildings.prefabs.instances(ICEBOX_COFFIN_BAT_ID)]).toEqual([]);
  expect([...buildings.prefabs.instances(CONFIG.openFx.icebox_coffin.prefab)]).toEqual([]);
});
