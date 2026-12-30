import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { KlausSackLoot, type KlausSackBundle } from '../../packages/componets/src/klaussackloot';
import { STRINGS } from '../../packages/componets/src/stringutil';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { prefabDisplay } from '../../packages/display/src';
import type { ItemEntity } from '../../packages/inventory/src';
import { KLAUS_SACK_CONFIG as CONFIG } from '../../packages/prefab/src/generated/klaus_sack.schema';
import { KLAUS_SACK_ID, klausSackRegistration, type KlausSackInstance } from '../../packages/prefab/src/klaus_sack';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import * as sound from '../../packages/prefab/src/sound';
import { scheduler } from '../../packages/signals/src';
import { ACTION_FNS } from '../../packages/stategraphs/src/actionfns';
import { COMPONENT_ACTIONS } from '../../packages/stategraphs/src/componentactions';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { catalogLootSpawner, createGroundItems } from '../../src/scenePrefabs/services';
import snapshot from '../../tools/profile/snapshots/klaus_sack.json' with { type: 'json' };
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import '../fixtures/resetAnimationAssets';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import { TheWorld } from '../../packages/prefab/src/TheWorld';

const position = new Vector3(3, 0, -6);
/** The cycles and winter length the recording's world state has. */
const { cycles, winterlength } = snapshot.recordings.find(r => r.scenario.name === 'master')!.scenario.state!;
/** The recording's Winter's Feast food is not ported; another item that stacks stands in for it. */
const STAND_INS: Readonly<Record<string, string>> = { winter_food1: 'honey' };
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup() {
  cleanups.push(BindTileMapSize(1000));
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const play = vi
    .spyOn(sound, 'PlaySound')
    .mockReturnValue({ stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() });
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
    { spawn: vi.fn() },
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
    undefined,
    undefined,
  );
  const state = { cycles };
  const loot = TheWorld.AddComponent('klaussackloot', new KlausSackLoot());
  const spawned: string[] = [];
  const spawnLoot = catalogLootSpawner(createGroundItems(inventory));
  world.prefabs.register(
    klausSackRegistration.create({
      cycles: () => state.cycles,
      winterlength: () => winterlength,
      spawnItem(prefab) {
        spawned.push(prefab);
        const itemId = STAND_INS[prefab] ?? prefab;
        if (!SAVE_CATALOG.items[itemId]) {
          return undefined;
        }
        const item = inventory.entities.create({ itemId, count: 1 });
        inventory.configureItem(item);
        return item;
      },
      spawnLoot(prefab, at) {
        spawned.push(prefab);
        return spawnLoot(prefab, at);
      },
    }),
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  registry.registerPrefabs(PREFAB_DEFINITIONS.klausSacks);
  cleanups.push(() => {
    registry.dispose();
    world.dispose();
    inventory.dispose();
    worldContent.unbind();
    area.dispose();
  });
  const key = (prefab: string): ItemEntity => {
    const item = inventory.entities.create({ itemId: prefab, count: 1 });
    inventory.configureItem(item);
    return item;
  };
  return {
    area,
    fetch,
    play,
    inventory,
    registry,
    world,
    state,
    loot,
    spawned,
    key,
    sack: () => [...world.prefabs.instances(KLAUS_SACK_ID)][0] as KlausSackInstance,
    ground: (prefab: string) => [...world.prefabs.instances(prefab)] as ItemEntity[],
    command: (text: string, save?: () => void) =>
      executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save),
  };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

it('loads a sack with its tags, clip and art, and is taken away on a tile change once its day has come', async () => {
  const s = await setup();
  await s.registry.restoreAll({
    [KLAUS_SACK_ID]: [
      { id: 'sack', transform: { position: [3, 0, -6], rotationY: 0 }, components: { despawnday: 40 } },
    ] as unknown as EntitySaveRecord[],
  });
  const inst = s.sack();
  scheduler.advance(0.1);
  expect(inst.despawnday).toBe(40);
  for (const tag of [...CONFIG.tags, 'blocker']) {
    expect(inst.hasTag(tag), tag).toBe(true);
  }
  expect(Object.keys(inst.components)).toEqual(expect.arrayContaining([...CONFIG.components]));
  expect(inst.sprite.currentAnimation).toBe(CONFIG.initialClip);
  expect(inst.minimap.icon).toBe(CONFIG.minimapIcon);
  await prefabDisplay(inst.transform.model)!.artLoaded();
  expect(s.fetch).toHaveBeenCalledWith(`/dst/data/anim/${CONFIG.archive}`);

  await s.area.visit(new Vector3(400, 0, 400));
  await settle();
  expect(inst.status.value).toBe('asleep');
  await s.area.visit(position);
  await settle();
  expect(inst.isRemoved).toBe(false);
  expect(inst.sprite.currentAnimation).toBe(CONFIG.initialClip);
  s.state.cycles = 40;
  await s.area.visit(new Vector3(400, 0, 400));
  await settle();
  expect(inst.isRemoved).toBe(true);
});

type Operation = (typeof snapshot.recordings)[number]['operations'][number];
/** Lua lines of onuseklauskey that spawn klaus, who is not ported. */
const KLAUS_LINES = [84, 124];

/** What a recording does after construction, less klaus. */
function luaTrace(operations: readonly Operation[]): unknown[][] {
  const start = operations.findIndex(op => op.name === 'OnLoadPostPass' && op.kind === 'write') + 1;
  const prefabs = new Map<number, string>();
  const trace: unknown[][] = [];
  for (const op of operations.slice(start)) {
    const args = op.args as unknown[];
    const line = op.source?.line ?? 0;
    if (op.source?.file === 'prefabs/klaus_sack.lua' && line >= KLAUS_LINES[0]! && line <= KLAUS_LINES[1]!) {
      continue;
    }
    switch (`${op.target}.${op.name}`) {
      case 'global.SpawnPrefab':
        prefabs.set((args[1] as { entity: number }).entity, args[0] as string);
        trace.push(['spawn', args[0]]);
        break;
      case 'AnimState.PlayAnimation':
        trace.push(['play', args[0]]);
        break;
      case 'AnimState.PushAnimation':
        trace.push(['push', args[0], args[1]]);
        break;
      case 'SoundEmitter.PlaySound':
        trace.push(['sound', args[0]]);
        break;
      case 'components.unwrappable.WrapItems':
        trace.push(['wrap', (args[0] as { entity: number }[]).map(({ entity }) => prefabs.get(entity))]);
        break;
      case 'components.lootdropper.FlingItem':
        trace.push(['fling', prefabs.get((args[0] as { entity: number }).entity)]);
        break;
      case 'inst.DoTaskInTime':
        trace.push(['task', args[0]]);
        break;
      case 'inst.RemoveComponent':
        trace.push(['RemoveComponent', args[0]]);
        break;
      case 'components.klaussacklock.UseKey':
        if (op.kind === 'return') {
          trace.push(['return', ...args]);
        }
        break;
    }
  }
  return trace;
}

/** The items every recorded sack drops, as klaussackloot answers in the recording. */
const recordedLoot = (
  snapshot.recordings.find(r => r.scenario.name === 'master-true-key')!.scenario as unknown as {
    worldReturns: { GetLoot: KlausSackBundle[] };
  }
).worldReturns.GetLoot;

it.each([
  ['master-true-key', ['klaussackkey']],
  ['master-true-key-klaus', ['klaussackkey']],
  ['master-wrong-key', ['deer_antler1', 'deer_antler2']],
  ['master-not-a-key', ['log']],
])('answers its keys as the Lua recording %s does', async (name, keys) => {
  const s = await setup();
  await s.command(`c_spawn("${KLAUS_SACK_ID}")`);
  const inst = s.sack();
  vi.spyOn(s.loot, 'GetLoot').mockReturnValue(recordedLoot);
  if (name === 'master-true-key-klaus') {
    const klaus = { entityId: 'klaus', isRemoved: false, onRemove: () => () => undefined };
    inst.components.entitytracker.TrackEntity('klaus', klaus as unknown as PrefabInstance);
  }
  const trace: unknown[][] = [];
  s.spawned.push = (prefab: string) => trace.push(['spawn', prefab]);
  s.play.mockClear();
  s.play.mockImplementation(((path: string) => {
    trace.push(['sound', path]);
    return { stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() };
  }) as never);
  const spy = (target: object, method: string, entry: (...args: never[]) => unknown[]) => {
    const original = Reflect.get(target, method) as (...args: unknown[]) => unknown;
    vi.spyOn(target as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation(function (
      this: unknown,
      ...args: unknown[]
    ) {
      trace.push(entry(...(args as never[])));
      return original.apply(this, args);
    });
  };
  spy(inst.AnimState, 'PlayAnimation', (clip: string) => ['play', clip]);
  spy(inst.AnimState, 'PushAnimation', (clip: string, loop: boolean) => ['push', clip, loop]);
  spy(inst.components.lootdropper, 'FlingItem', (item: ItemEntity) => {
    const wrapped = item.components.unwrappable!.itemdata!.map(({ prefab }) => prefab);
    trace.push(['wrap', wrapped]);
    return ['fling', item.prefab];
  });
  spy(inst, 'DoTaskInTime', (delay: number) => ['task', delay]);
  const lock = inst.components.klaussacklock!;
  const items = keys.map(s.key);
  for (const item of items) {
    trace.push(['return', ...lock.UseKey(item, testPlayer()).filter(value => value !== undefined)]);
  }
  if (inst.components.klaussacklock === undefined) {
    trace.splice(-1, 0, ['RemoveComponent', 'klaussacklock']);
  }
  const lua = luaTrace(snapshot.recordings.find(r => r.scenario.name === name)!.operations);
  const expected = lua
    .map(([kind, value, ...rest]) =>
      kind === 'wrap'
        ? ['wrap', (value as string[]).map(prefab => STAND_INS[prefab] ?? prefab)]
        : [kind, value, ...rest].filter(arg => arg !== undefined && (arg as { kind?: string }).kind !== 'nil'),
    )
    // The second item of that scenario is no longer valid, which only a removed one is here.
    .slice(0, name === 'master-not-a-key' ? 1 : undefined);
  expect(expected.length).toBeGreaterThan(0);
  expect(trace).toEqual(expected);
  const consumed = name === 'master-true-key' || name === 'master-wrong-key';
  expect(items.map(item => item.isRemoved)).toEqual(items.map(() => consumed));
  if (name === 'master-true-key') {
    expect([inst.persists, inst.hasTag('NOCLICK'), inst.hasTag('klaussacklock')]).toEqual([false, true, false]);
    expect(s.ground('bundle')).toHaveLength(recordedLoot.length);
    expect(s.ground('bundle')[1]!.components.unwrappable!.itemdata![0]!.components.stackable).toEqual({ stack: 4 });
    scheduler.advance(CONFIG.erodeDelay + 0.9);
    expect(inst.isRemoved).toBe(false);
    scheduler.advance(0.2);
    expect(inst.isRemoved).toBe(true);
  }
});

it('offers Unlock only for a key on a locked sack, and fails a wrong key with its reason', async () => {
  const s = await setup();
  await s.command(`c_spawn("${KLAUS_SACK_ID}")`);
  const inst = s.sack();
  const antler = s.key('deer_antler3');
  const doer = testPlayer();
  const actions: string[] = [];
  COMPONENT_ACTIONS.USEITEM.klaussackkey!(antler, doer as never, inst as never, actions as never, false);
  expect(actions).toEqual(['USEKLAUSSACKKEY']);
  const act = { action: 'USEKLAUSSACKKEY', doer, invobject: antler, target: inst } as never;
  expect(ACTION_FNS.USEKLAUSSACKKEY.fn(act)).toEqual({ success: false, reason: 'WRONGKEY' });
  expect(antler.isRemoved).toBe(true);
  const lines = (STRINGS as unknown as { CHARACTERS: { GENERIC: { ACTIONFAIL: Record<string, object> } } }).CHARACTERS
    .GENERIC.ACTIONFAIL;
  expect(Object.keys(lines.USEKLAUSSACKKEY!)).toEqual(expect.arrayContaining(['WRONGKEY', 'KLAUS']));
  const truekey = { action: 'USEKLAUSSACKKEY', doer, invobject: s.key('klaussackkey'), target: inst } as never;
  expect(ACTION_FNS.USEKLAUSSACKKEY.fn(truekey)).toBe(true);
  actions.length = 0;
  COMPONENT_ACTIONS.USEITEM.klaussackkey!(s.key('deer_antler1'), doer as never, inst as never, actions as never, false);
  expect(actions).toEqual([]);
});

it('rolls four bundles and keeps the roll in the save until a sack takes it', () => {
  const loot = TheWorld.AddComponent('klaussackloot', new KlausSackLoot());
  const saved = structuredClone(loot.OnSave());
  const restored = new KlausSackLoot();
  restored.OnLoad(saved);
  const [first, second, third, giant] = restored.GetLoot();
  expect([first, second, third, giant]).toEqual(saved.loot);
  expect(first!.slice(0, 3)).toEqual(['amulet', 'goldnugget', 'charcoal']);
  for (const bundle of [first, second, third, giant]) {
    expect(bundle!.length).toBeLessThanOrEqual(4);
    expect(bundle!.length).toBeGreaterThanOrEqual(3);
  }
  expect(new Set(giant).size).toBe(giant!.length);
  expect(restored.OnSave().loot).not.toBe(saved.loot);
});

it('keeps a spawned sack, its loot and an antler through c_save; c_give refuses the sack', async () => {
  const first = await setup();
  const spawned = await first.command(`c_spawn("${KLAUS_SACK_ID}"); c_spawn("klaussackkey"); c_give("deer_antler2")`);
  expect(spawned).toMatchObject({ ok: true });
  expect((await first.command(`c_give("${KLAUS_SACK_ID}")`)).ok).toBe(false);
  scheduler.advance(0.1);
  let json = '';
  const saved = await first.command('c_save()', () => {
    json = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities: first.registry.exportRecords(),
        inventory: first.inventory.exportSaved(),
        elapsedSeconds: 0,
        klaussackloot: first.loot.OnSave(),
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
  });
  expect(saved.ok).toBe(true);
  const document = deserializeSave(json, SAVE_CATALOG);
  expect(document.world.systems.klaussackloot).toEqual(first.loot.OnSave());
  expect(JSON.stringify(document.players.local.inventory)).toContain('deer_antler2');
  const records = document.world.entities[KLAUS_SACK_ID]!;
  expect(records[0]!.components).toEqual({ despawnday: cycles + winterlength });

  const second = await setup();
  await second.registry.restoreAll(document.world.entities);
  const inst = second.sack();
  expect(inst.entityId).toBe(records[0]!.id);
  expect(inst.position.toArray()).toEqual(position.toArray());
  expect(inst.despawnday).toBe(cycles + winterlength);
  expect(inst.sprite.currentAnimation).toBe(CONFIG.initialClip);
  const [key] = second.ground('klaussackkey');
  expect(key!.components.klaussackkey!.truekey).toBe(true);
  expect(inst.components.klaussacklock!.UseKey(key, testPlayer())).toEqual([true]);
});
