import { droppedContents } from '../../../tests/fixtures/droppedContents';
import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import recorded from '../../../tools/profile/snapshots/saltbox.json' with { type: 'json' };
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { prefabDisplay } from '@dontstarve-web/display';
import { inventorySlotAddress } from '@dontstarve-web/inventory';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { BIRD_IDS } from '../src/birds';
import { isSaltBoxItem } from '../src/cookableItems';
import { SALTBOX_CONFIG as CONFIG } from '../src/generated/saltbox.schema';
import { prefabInstance } from '../src/prefabInstance';
import type { SaltBoxInstance } from '../src/saltbox';
import * as sound from '../src/sound';
import { VEGGIE_SEED_IDS } from '../src/veggies';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { createPerishWorld } from '../../../tests/fixtures/perishWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import '../../../tests/fixtures/resetAnimationAssets';
import { testPlayer } from '../../../tests/fixtures/testPlayer';

const held = inventorySlotAddress(0);
const slot = (index: number) => ({ containerId: 'world:saltbox:box', slotKey: String(index) });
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
    prefabInstance<SaltBoxInstance>(
      buildings.spawnFromSave('saltbox', {
        id: 'box',
        transform: { position: [3, 0, -6], rotationY: 0 },
        components: { building: {} },
        ...record,
      }),
    )!;
  return { inventory, buildings, load, play, fetched, collapse, awake };
}

const MEAT = { 1: { id: 'meat-1', prefab: 'meat', components: { stackable: { stack: 2 } } } };

it('loads its art, tags, hail and food, and keeps its clip and skin through a tile sleep', async () => {
  const { inventory, buildings, load, play, fetched, awake } = setup();
  const inst = load({
    skinname: 'saltbox_shaker',
    components: {
      building: {},
      container: { items: MEAT },
      lunarhailbuildup: { workleft: 2, buildupcurrent: 0.83125 },
    },
  });
  const look = () => {
    const { clip, snowCovered } = inst.sprite.sprite.value;
    return [clip?.name, clip?.loop ?? false, snowCovered, inst.skinId, inst.AnimState.IsCurrentAnimation('closed')];
  };
  const loaded = [CONFIG.initialClip, CONFIG.loop, true, 'saltbox_shaker', true];
  expect(look()).toEqual(loaded);
  expect(inst.minimap.icon).toBe(CONFIG.minimapIcon);
  expect(inst.deploySmartRadius).toBe(dstUnitsToWorld(CONFIG.deployRadius));
  expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'SnowCovered']));
  expect(inst.hasTag('blocker')).toBe(false);
  expect(Object.keys(inst.components)).toEqual(expect.arrayContaining([...CONFIG.components]));
  await prefabDisplay(inst.transform.model)!.artLoaded();
  buildings.displays.update(1 / 30);
  expect(fetched).toEqual(
    expect.arrayContaining(
      [CONFIG.archive, CONFIG.skins.saltbox_shaker, 'snow.zip'].map(archive =>
        expect.stringContaining(`/anim/${archive}`),
      ),
    ),
  );
  awake.set(false);
  await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
  awake.set(true);
  await vi.waitFor(() => expect(inst.status.value).toBe('active'));
  expect(look()).toEqual(loaded);
  expect(play).not.toHaveBeenCalled();
  expect(inventory.getEntity(slot(0))?.prefab).toBe('meat');
  expect(inst.GetPersistData()).toMatchObject({ lunarhailbuildup: { workleft: 2, buildupcurrent: 0.83125 } });
});

type Trace = unknown[][];
type Recording = (typeof recorded.recordings)[number];

/** What the Lua callbacks do once fn has returned: its last call is AddHauntableDropItemOrWork's SetOnHauntFn. */
function luaTrace({ operations, entity }: Recording): Trace {
  const constructed = operations.findLastIndex(op => op.name === 'SetOnHauntFn' && op.kind === 'call');
  return operations.slice(constructed + 1).flatMap(({ target, name, kind, args, entity: owner }): Trace => {
    const [first, second] = args as unknown[];
    if (kind === 'return') {
      const value = (first as { kind?: string } | undefined)?.kind === 'nil' ? undefined : first;
      return [['return', name, value]];
    }
    switch (`${target}.${name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return [[name, first, second ?? false]];
      case 'SoundEmitter.PlaySound':
      case 'inst.SetMaterial':
      case 'global.SpawnPrefab':
        return [[name, first]];
      case 'components.container.DropEverything':
      case 'components.container.Close':
      case 'components.lootdropper.DropLoot':
        return [[name]];
      case 'inst.Remove':
        return owner === entity ? [[name]] : [];
      default:
        return [];
    }
  });
}

function traceCalls(inst: SaltBoxInstance, collapse: ReturnType<typeof vi.fn>): Trace {
  const trace: Trace = [];
  const spy = (target: object, method: string, entry: (...args: never[]) => unknown[]) => {
    const methods = target as Record<string, (...args: unknown[]) => unknown>;
    const original = methods[method];
    vi.spyOn(methods, method).mockImplementation((...args) => {
      // Removing the inst disposes its components, whose own closing is no call of the prefab's.
      if (trace.at(-1)?.[0] !== 'Remove') {
        trace.push(entry(...(args as never[])));
      }
      return original.apply(target, args);
    });
  };
  const clip = (method: string) => spy(inst.AnimState, method, (name, loop) => [method, name, loop ?? false]);
  clip('PlayAnimation');
  clip('PushAnimation');
  spy(inst.SoundEmitter, 'PlaySound', path => ['PlaySound', path]);
  spy(inst.components.container!, 'DropEverything', () => ['DropEverything']);
  spy(inst.components.container!, 'Close', () => ['Close']);
  spy(inst.components.lootdropper!, 'DropLoot', () => ['DropLoot']);
  spy(inst, 'remove', () => ['Remove']);
  collapse.mockImplementation((size: string, _position: unknown, material: string) =>
    trace.push(['SpawnPrefab', `collapse_${size}`], ['SetMaterial', material]),
  );
  return trace;
}

const played = recorded.recordings.filter(({ scenario }) => 'steps' in scenario);
it.each(played.map(recording => [recording.scenario.name, recording] as const))(
  'does what the Lua salt box recorded: %s',
  (_name, recording) => {
    const { load, collapse } = setup();
    const inst = load();
    const trace = traceCalls(inst, collapse);
    const { container, workable, hauntable } = inst.components;
    const worker = testPlayer();
    for (const step of (recording.scenario as unknown as { steps: Record<string, [string, never, never]>[] }).steps) {
      if (step.event) {
        inst.PushEvent('onbuilt', { builder: worker } as never);
      } else if (step.field) {
        const field = step.field[1] as 'onopenfn' | 'onclosefn';
        trace.push(['return', field, container![field]!(inst, worker)]);
        // The recorder writes a call's return after what the call did, as here.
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
    const lua = luaTrace(recording);
    expect(lua.length).toBeGreaterThan(0);
    expect(trace).toEqual(lua);
  },
);

it('closes under the hammer with its close clip, drops its food and goes with the last hit', () => {
  const { load, collapse } = setup();
  const inst = load({ components: { building: {}, container: { items: MEAT } } });
  const dropped = droppedContents();
  const player = testPlayer();
  inst.components.container!.Open(player as never);
  const trace = traceCalls(inst, collapse);
  inst.components.workable!.WorkedBy(player);
  // container.lua Close runs onclosefn, so an open box ends on `close` where a closed one ends on `closed`.
  expect(trace).toEqual([
    ['PlayAnimation', 'hit', false],
    ['DropEverything'],
    ['PushAnimation', 'closed', false],
    ['Close'],
    ['PlayAnimation', 'close', false],
    ['PlaySound', CONFIG.sounds.close],
  ]);
  expect(dropped()).toHaveLength(1);
  expect(inst.components.container!.IsEmpty()).toBe(true);
  inst.components.workable!.WorkedBy(player);
  expect(inst.isRemoved).toBe(true);
  expect(collapse).toHaveBeenCalledExactlyOnceWith('small', expect.anything(), CONFIG.collapse.material);
});

/** seeds.lua 165, veggies.lua 523 and acorn.lua 123: their deployable is not ported, so the items do not carry its tag. */
const DEPLOYABLE = ['seeds', 'acorn', ...VEGGIE_SEED_IDS];
/** spoiledfood.lua 90: the ported items do not carry the tag. */
const SALTBOX_VALID = ['spoiled_food', 'spoiled_fish', 'spoiled_fish_small'];
/** meats.lua 200 and mushrooms.lua 347 give these a perishable; the ported items have no perish time yet. */
const PERISH_NOT_PORTED = [
  ...['barnacle', 'batnose', 'batwing', 'drumstick', 'fishmeat', 'fishmeat_small', 'humanmeat', 'mitegland'],
  ...['monstermeat', 'plantmeat', 'blue_cap', 'green_cap'],
];

it('takes what containers.lua lets into a salt box, by the tags of the items', () => {
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    setup().inventory,
    '/dst/data/anim',
    new THREE.Group(),
  );
  cleanups.push(() => items.dispose());
  // The fixture's world is too small for these; the catalog gives the cooked seeds the cookable tag of the raw ones.
  const skipped = ['mole', 'oar', ...BIRD_IDS, 'acorn_cooked', 'seeds_cooked'];
  const accepted: string[] = [];
  const wrong = Object.keys(SAVE_CATALOG.items).filter(itemId => {
    if (skipped.includes(itemId)) {
      return false;
    }
    const item = items.entities.create({ itemId, count: 1 } as never);
    const has = (...tags: string[]) => tags.some(tag => item.hasTag(tag));
    const allowed =
      ((item.components.perishable.perishtime.get() !== undefined || PERISH_NOT_PORTED.includes(itemId)) &&
        has('cookable') &&
        !has('deployable', 'smallcreature') &&
        !DEPLOYABLE.includes(itemId) &&
        (item.components as { health?: unknown }).health === undefined) ||
      SALTBOX_VALID.includes(itemId);
    if (allowed) {
      accepted.push(itemId);
    }
    return allowed !== isSaltBoxItem(itemId);
  });
  expect(wrong).toEqual([]);
  expect(accepted).toEqual(expect.arrayContaining(['meat', 'bird_egg', 'kelp', 'red_cap', 'spoiled_food']));
  expect([...BIRD_IDS, 'mole'].filter(isSaltBoxItem)).toEqual([]);
});

it('keeps raw food at a quarter of its perish rate and refuses the rest', () => {
  const { inventory, load } = setup();
  const world = createPerishWorld();
  inventory.entities.bindPerishWorld(world);
  cleanups.push(() => world.dispose());
  load();
  inventory.add('cutgrass', 1);
  expect(inventory.transfer(held, slot(0), 1)).toBe(false);
  inventory.add('meat', 2);
  const meat = inventorySlotAddress(1);
  expect(inventory.transfer(meat, slot(0), 1)).toBe(true);
  const [loose, kept] = [meat, slot(0)].map(address => inventory.getEntity(address)!.components.perishable);
  const [looseFrom, keptFrom] = [loose, kept].map(item => item.perishremainingtime!);
  world.advance(100);
  for (const item of [loose, kept]) {
    item.flush();
  }
  const spent = (looseFrom - loose.perishremainingtime!) * CONFIG.perishRate;
  expect(spent).toBeGreaterThan(0);
  expect(keptFrom - kept.perishremainingtime!).toBeCloseTo(spent);
});

it('spawns through c_spawn, keeps its food, skin and hail through c_save, and is no item', async () => {
  const first = setup();
  let inst!: SaltBoxInstance;
  const spawn = async (id: string) => {
    if (id !== 'saltbox') {
      return false;
    }
    inst = first.load({ skinname: 'saltbox_nautical' });
    return true;
  };
  expect((await executeDebugCommand('c_spawn("saltbox"); c_give("meat", 2)', first.inventory, spawn)).ok).toBe(true);
  expect((await executeDebugCommand('c_give("saltbox")', first.inventory)).ok).toBe(false);
  expect(first.inventory.transfer(held, slot(4), 2)).toBe(true);
  inst.components.lunarhailbuildup!.OnLoad({ workleft: 1, buildupcurrent: 0.5 });
  let json = '';
  const saved = await executeDebugCommand('c_save()', first.inventory, undefined, () => {
    json = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities: { saltbox: first.buildings.exportRecords().map(({ record }) => record) } as never,
        inventory: first.inventory.exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
  });
  expect(saved.ok).toBe(true);
  const [record] = deserializeSave(json, SAVE_CATALOG).world.entities.saltbox!;
  expect(record).toMatchObject({
    id: 'box',
    skinname: 'saltbox_nautical',
    transform: { position: [3, 0, -6] },
    components: {
      building: {},
      container: { items: { 5: { prefab: 'meat', components: { stackable: { stack: 2 } } } } },
      lunarhailbuildup: { workleft: 1, buildupcurrent: 0.5 },
    },
  });

  const second = setup();
  const restored = second.load(record as never);
  expect(second.inventory.getEntity(slot(4))?.components.stackable.stacksize).toBe(2);
  expect([restored.skinId, restored.AnimState.IsCurrentAnimation('closed')]).toEqual(['saltbox_nautical', true]);
  expect(restored.components.lunarhailbuildup!.OnSave()).toEqual({ workleft: 1, buildupcurrent: 0.5 });
  const overfull = { ...record, components: { ...record.components, lunarhailbuildup: { workleft: 3 } } };
  const world = JSON.parse(json);
  world.world.entities.saltbox = [overfull];
  expect(() => deserializeSave(JSON.stringify(world), SAVE_CATALOG)).toThrow(/lunarhailbuildup/);
});
