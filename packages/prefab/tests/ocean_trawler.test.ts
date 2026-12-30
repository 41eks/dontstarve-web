import { mockWorldFx, mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { WORLD_SCALE } from '@dontstarve-web/animation/units';
import { prefabDisplay, SpriteState } from '@dontstarve-web/display';
import { inventorySlotAddress, ItemEntity } from '@dontstarve-web/inventory';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import '../../../tests/fixtures/resetAnimationAssets';
import { sceneAction, sceneActions, sceneDoer } from '../../../tests/fixtures/sceneActions';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Container } from '../../componets/src/container';
import { Health } from '../../componets/src/health';
import type { LootLaunch } from '../../componets/src/inventoryphysics';
import type { OceanTrawler, OceanTrawlerSave } from '../../componets/src/oceantrawler';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { OceanTrawlerStateName } from '../../stategraphs/src/SGoceantrawler';
import { addComponent } from '../src/components';
import { BIRD_IDS } from '../src/birds';
import { createDeployMap } from '../src/deployMap';
import { isCookableItem } from '../src/cookableItems';
import { OCEAN_TRAWLER_CONFIG as CONFIG } from '../src/generated/ocean_trawler.schema';
import { OCEAN_TRAWLER_KIT_CONFIG as KIT } from '../src/generated/ocean_trawler_kit.schema';
import { OCEAN_TRAWLER_ID as ID, type OceanTrawlerInstance } from '../src/ocean_trawler';
import { PrefabInstance, prefabInstance } from '../src/prefabInstance';
import * as sound from '../src/sound';
import { TurfMap, WORLD_TILES } from '../src/turfMap';
import type { WorldContext } from '../src/worldContext';
import { TheWorld } from '../src/TheWorld';

const position = new THREE.Vector3(3, 0, -6);
const SKIN = 'ocean_trawler_pirate';
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(world: Partial<WorldContext> = {}) {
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
  const buildings = managedBuildings({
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
    ...world,
  } as unknown as WorldContext);
  cleanups.push(() => {
    buildings.dispose();
    inventory.dispose();
  });
  const load = (record: Record<string, unknown> = {}) =>
    prefabInstance<OceanTrawlerInstance>(
      buildings.spawnFromSave(ID, {
        id: 'trawler',
        transform: { position: position.toArray(), rotationY: 0 },
        components: { building: {} },
        ...record,
      }),
    )!;
  return { inventory, buildings, load, play, fetched, awake };
}

it('loads a skinned, lowered trawler with its net, icon and art, and sleeps and wakes the same', async () => {
  const { buildings, load, fetched, awake } = setup();
  const saved = { lowered: true, elapsedsleeptime: 0, overflowfish: [], fishescaped: false };
  const inst = load({
    skinname: SKIN,
    components: {
      building: {},
      container: { items: { 1: { id: 'berries-1', prefab: 'berries', components: {} } } },
      lunarhailbuildup: { workleft: 3, buildupcurrent: 0.83125 },
      oceantrawler: saved,
    },
  });
  for (const tag of [...CONFIG.tags, 'trawler_lowered', 'SnowCovered']) {
    expect(inst.hasTag(tag), tag).toBe(true);
  }
  expect(Object.keys(inst.components)).toEqual(expect.arrayContaining([...CONFIG.components]));
  expect(inst.minimap.icon).toBe('ocean_trawler_down.png');
  expect(inst.sg.stateName).toBe('lower');
  inst.PushEvent('animover');
  scheduler.advance(1 / 30);
  const declared = () => {
    const { clip, source } = inst.sprite.sprite.value;
    return { clip, bank: source?.bank, skin: inst.skinId };
  };
  const before = declared();
  expect(inst.AnimState.IsCurrentAnimation(CONFIG.clips.idle_medium.name)).toBe(true);
  await prefabDisplay(inst.transform.model)!.artLoaded();
  buildings.displays.update(1 / 30);
  for (const archive of [...CONFIG.archives, `dynamic/${SKIN}.zip`, 'snow.zip']) {
    expect(fetched, archive).toEqual(expect.arrayContaining([expect.stringContaining(`/anim/${archive}`)]));
  }
  awake.set(false);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(inst.status.value).toBe('asleep');
  awake.set(true);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(inst.status.value).toBe('active');
  expect(declared()).toEqual(before);
  expect(inst.GetPersistData()).toMatchObject({
    lunarhailbuildup: { workleft: 3, buildupcurrent: 0.83125 },
    oceantrawler: saved,
  });
});

it('c_spawn and c_save keep a trawler, its net and what it holds; c_give is refused', async () => {
  const first = setup();
  const spawn = async () => {
    first.load();
    return true;
  };
  expect((await executeDebugCommand(`c_spawn("${ID}")`, first.inventory, spawn)).ok).toBe(true);
  expect((await executeDebugCommand(`c_give("${ID}")`, first.inventory)).ok).toBe(false);
  const [inst] = first.buildings.prefabs.instances(ID) as Iterable<OceanTrawlerInstance>;
  inst.components.oceantrawler.Lower();
  const save = async () => {
    let json = '';
    const saved = await executeDebugCommand('c_save()', first.inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: { [ID]: first.buildings.exportRecords().map(({ record }) => record) } as never,
          inventory: first.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(saved.ok).toBe(true);
    return deserializeSave(json, SAVE_CATALOG).world.entities[ID]?.[0];
  };
  const lowered = (await save())!;
  expect(lowered.components.oceantrawler).toMatchObject({ lowered: true, fishescaped: false, overflowfish: [] });
  // standardcomponents.lua DefaultBurnFn: it is no `structure`, so it stops being saved as it catches fire.
  inst.components.burnable!.Ignite();
  expect(await save()).toBeUndefined();

  const restored = setup().load(lowered as never);
  expect(restored.position.toArray()).toEqual(position.toArray());
  expect(restored.components.oceantrawler.IsLowered()).toBe(true);
  expect(restored.AnimState.IsCurrentAnimation(CONFIG.clips.lower.name)).toBe(true);
  const burnt = setup().load({ components: { building: { burnt: true } } });
  expect(burnt.AnimState.IsCurrentAnimation('burnt')).toBe(true);
  expect(burnt.components.container).toBeUndefined();
  burnt.components.workable!.WorkedBy(testPlayer());
  expect(burnt.isRemoved).toBe(true);

  // An unported fish could not be thrown out of the net again.
  const record = structuredClone(lowered) as { components: { oceantrawler: OceanTrawlerSave } };
  record.components.oceantrawler.overflowfish = ['oceanfish_small_1_inv'];
  const world = { ...structuredClone(initialWorld), world: { ...initialWorld.world, entities: { [ID]: [record] } } };
  expect(() => deserializeSave(JSON.stringify(world), SAVE_CATALOG)).toThrow(/overflowfish/);
});

it('deploys the c_give kit from open water into a placed trawler of its linked skin, not on land or beside one', async () => {
  const { inventory, buildings } = setup();
  // Land for cols -10..-1, ocean for cols 0..9.
  const tiles = Array.from({ length: 200 }, (_, i) => ({
    col: Math.floor(i / 20),
    row: (i % 20) - 10,
    tileId: WORLD_TILES.OCEAN_COASTAL,
  }));
  const map = createDeployMap({
    turf: new TurfMap(240, tiles),
    ents: buildings.prefabs,
  });
  const water = new THREE.Vector3(66, 0, 6);
  expect((await executeDebugCommand(`c_give("${KIT.prefab}")`, inventory)).ok).toBe(true);
  // The kit goes through a held-item save with its skin.
  const [slot] = Object.values(inventory.exportSaved().inventory.items);
  expect(slot).toMatchObject({ prefab: KIT.prefab });
  const kit = inventory.entities.restore({ ...slot!, id: 'kit', skinname: 'ocean_trawler_pirate_kit' });
  inventory.configureItem(kit);
  expect(kit.listTags()).toEqual(expect.arrayContaining([...KIT.tags]));
  expect(kit.components.fuel).toMatchObject({ fuelvalue: KIT.fuel, fueltype: 'BURNABLE' });
  const { deployable } = kit.components;
  expect(deployable).toMatchObject({
    mode: 'WATER',
    spacing: KIT.deployable.spacing * WORLD_SCALE,
    placer: { bank: CONFIG.bank, build: CONFIG.build, animation: CONFIG.clips.idle.name },
  });
  expect(deployable!.CanDeploy(new THREE.Vector3(-30, 0, 6), map)).toBe(false);
  // The shore: land = 0.2 and the deploy radius of 1 must be water all around.
  expect(deployable!.CanDeploy(new THREE.Vector3(1.1 * WORLD_SCALE, 0, 6), map)).toBe(false);
  expect(deployable!.CanDeploy(water, map)).toBe(true);
  const deployer = { position: new THREE.Vector3(54, 0, 6), PushEvent: vi.fn() };
  expect(deployable!.Deploy(water, deployer, map)).toBe(true);
  expect(kit.isRemoved).toBe(true);
  const [inst] = buildings.prefabs.instances(ID) as Iterable<OceanTrawlerInstance>;
  expect([inst.skinId, inst.sg.stateName, inst.position.toArray()]).toEqual([SKIN, 'place', water.toArray()]);

  const next = inventory.entities.create({ itemId: KIT.prefab, count: 1 } as never);
  inventory.configureItem(next);
  const beside = (units: number) => water.clone().add(new THREE.Vector3(units * WORLD_SCALE, 0, 0));
  expect(next.components.deployable!.CanDeploy(beside(1.1), map)).toBe(false);
  // map.lua IsNearOther: the larger of the trawler's extra spacing (1.15) and boat + radius (1.2), not their sum.
  expect(next.components.deployable!.CanDeploy(beside(1.5), map)).toBe(true);
});

it('offers lowering, raising and fixing by its state, and takes cookable items and ocean fish', () => {
  const { inventory, load } = setup();
  const inst = load();
  const { model } = inst.transform;
  const { oceantrawler } = inst.components;
  const offered = (right: boolean) =>
    sceneActions(model, sceneDoer, right).filter(action => action.startsWith('OCEAN_TRAWLER'));
  expect([offered(false), offered(true)]).toEqual([[], ['OCEAN_TRAWLER_LOWER']]);
  expect(sceneAction('OCEAN_TRAWLER_LOWER', model).do()).toBe(true);
  expect([oceantrawler.IsLowered(), offered(true)]).toEqual([true, ['OCEAN_TRAWLER_RAISE']]);
  expect(sceneActions(model)).not.toContain('RUMMAGE');
  expect(sceneAction('OCEAN_TRAWLER_RAISE', model).do()).toBe(true);
  oceantrawler.OnLoad({ fishescaped: true });
  expect(offered(false)).toEqual(['OCEAN_TRAWLER_FIX']);
  expect(sceneAction('OCEAN_TRAWLER_FIX', model).do()).toBe(true);
  expect(oceantrawler.HasFishEscaped()).toBe(false);

  const address = { containerId: `world:${ID}:trawler`, slotKey: '0' };
  inventory.add('cutgrass', 1);
  expect(inventory.transfer(inventorySlotAddress(0), address, 1)).toBe(false);
  inventory.add('berries', 1);
  expect(inventory.transfer(inventorySlotAddress(1), address, 1)).toBe(true);
});

it('knows by prefab the items that have the cookable tag', () => {
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    setup().inventory,
    '/dst/data/anim',
    new THREE.Group(),
  );
  cleanups.push(() => items.dispose());
  // The mole, the oar and the birds need more of a world than the fixture has. The item catalog gives the two cooked
  // seeds the tag of the raw ones, which acorn.lua and seeds.lua do not.
  const skipped = ['mole', 'oar', ...BIRD_IDS, 'acorn_cooked', 'seeds_cooked'];
  const wrong = Object.keys(SAVE_CATALOG.items).filter(
    itemId =>
      !skipped.includes(itemId) &&
      items.entities.create({ itemId, count: 1 } as never).hasTag('cookable') !== isCookableItem(itemId),
  );
  expect(wrong).toEqual([]);
  expect(['mole', ...BIRD_IDS].filter(itemId => !isCookableItem(itemId))).toEqual([]);
});

interface StoredItem {
  prefab: string;
  tags?: string[];
  edible?: boolean;
  loot?: string[];
}
interface ReplayEntity {
  id: string;
  prefab?: string;
  position: [number, number, number];
  tags?: string[];
  health?: { dead: boolean };
  home?: string;
}
interface ReplayStep {
  advance?: number;
  animationDone?: 'animover';
  goToState?: OceanTrawlerStateName;
  data?: unknown;
  event?: 'onbuilt' | 'death';
  random?: number | number[];
  store?: StoredItem;
  componentCall?: ['oceantrawler', keyof OceanTrawler, ...unknown[]];
  callback?: string;
  work?: 'SetOnWorkCallback' | 'SetOnFinishCallback';
  run?: unknown[];
  instanceCall?: 'OnSave';
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      random: number;
      skinBuild?: string;
      spawnTags: Record<string, string[]>;
      entities: ReplayEntity[] | Record<string, never>;
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/ocean_trawler.json', import.meta.url), 'utf8'),
);

/** What the trawler does, one line an operation, and the tick it does it on. */
type Trace = [string, number][];

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  let height = 0;
  return operations.flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [[parts.join(' '), o.tick]];
    if (o.kind === 'transition') {
      return line('state', o.name);
    }
    if (o.kind === 'remove') {
      return line('caught', o.name);
    }
    if (o.kind === 'return' && o.name === 'getstatus') {
      return line('status', o.args[0]);
    }
    if (o.kind !== 'call') {
      return [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
        return line(o.name, o.args[0], o.args[1] === true);
      case 'AnimState.OverrideSymbol':
        return line('net', o.args[2]);
      case 'AnimState.OverrideItemSkinSymbol':
        return line('net', o.args[1], o.args[2]);
      case 'SoundEmitter.PlaySound':
      case 'MiniMapEntity.SetIcon':
        return line(o.name, o.args[0]);
      case 'inst.AddTag':
      case 'inst.RemoveTag':
        return String(o.args[0]).startsWith('trawler_') ? line(o.name, o.args[0]) : [];
      case 'global.SpawnPrefab':
        return o.args[0] === 'collapse_small' ? line('collapse') : line('spawn', o.args[0]);
      case 'Physics.Teleport':
        height = o.args[1] as number;
        return [];
      case 'Physics.SetVel': {
        const [x, y, z] = o.args as number[];
        return line('launch', height, Math.round(Math.hypot(x, z)), y);
      }
      case 'TheWorld.PushEvent':
        return line(o.args[0], (o.args[1] as { prefab?: string }).prefab ?? 'none');
      case 'components.lootdropper.DropLoot':
      case 'components.container.DropEverything':
        return line(o.name);
      case 'inst.Remove':
        return line('Remove');
      default:
        return [];
    }
  });
}

/** Drives the TS trawler with a scenario's steps. */
function replay({ scenario, replay: recorded }: Recording): Trace {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const trace: Trace = [];
  let tick = 0;
  const line = (...parts: unknown[]) => trace.push([parts.join(' '), tick]);
  // The recording has the container's DropEverything as one call, without how each item lands.
  let dropping = false;
  const item = ({ prefab, tags = input.spawnTags[prefab] ?? [], edible, loot }: StoredItem): ItemEntity => {
    const made = new ItemEntity({ itemId: prefab, count: 1 }, undefined, id => item({ prefab: id }));
    for (const tag of tags) {
      made.addTag(tag);
    }
    Object.entries({
      edible: edible && {},
      lootdropper: loot && { GenerateLoot: () => loot },
      inventoryphysics: {
        Launch: ({ height, speed, ySpeed }: LootLaunch) =>
          dropping || line('launch', height, Math.round(speed.min), ySpeed.min),
      },
    }).forEach(([name, component]) => component && Reflect.set(made.components, name, component));
    return made;
  };
  let random = [input.random];
  vi.spyOn(Math, 'random').mockImplementation(() => (random.length > 1 ? random.shift()! : random[0]));
  mockWorldFx({ spawn: vi.fn(), collapse: () => line('collapse') });
  mockSpawnPrefab((prefab, at) => {
    line('spawn', prefab);
    const spawned = item({ prefab });
    spawned.copyPosition(at);
    return spawned;
  });
  const context = setup();
  TheWorld.AddComponent('schoolspawner', {
    GetFishPrefabAtPoint: () => 'oceanfish_small_1',
    CalcPercentOceanTilesAtPoint: () => 1,
  });
  TheWorld.ListenForEvent('ms_shoalfishhooked', shoal => line('ms_shoalfishhooked', shoal?.prefab ?? 'none'));
  scheduler.advance(input.startTick * dt - scheduler.now);
  const { load, play, buildings } = context;
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const playAnimation = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    line('PlayAnimation', clip, loop === true);
    playAnimation.call(this, clip, loop);
    this.pause();
  });
  const inst = load({ skinname: input.skinBuild });
  play.mockImplementation(((path: string) => {
    line('PlaySound', path);
    return { stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() };
  }) as never);
  for (const { id, prefab = id, position: at, tags = [], health, home } of Array.isArray(input.entities)
    ? input.entities
    : []) {
    const entity = new PrefabInstance(prefab, new SpriteState({ name: '', none: true }));
    entity.copyPosition(new THREE.Vector3(...at).multiplyScalar(WORLD_SCALE).add(position));
    tags.forEach(tag => entity.addTag(tag));
    buildings.prefabs.track(entity);
    if (health) {
      addComponent(entity, 'health', Health).SetMaxHealth(1);
      vi.spyOn(entity.components.health as Health, 'IsDead').mockReturnValue(health.dead);
    }
    if (home) {
      Reflect.set(entity.components, 'homeseeker', { home: { prefab: home, isValid: () => true } });
    }
    entity.onRemove(() => void line('caught', id));
  }
  /** Records the calls of `method` as `args` shows them, then runs it. */
  const spy = (on: object, method: string, args: (...args: never[]) => unknown[] | undefined) => {
    const methods = on as Record<string, (...args: never[]) => unknown>;
    const call = methods[method].bind(on);
    vi.spyOn(methods, method).mockImplementation((...values: never[]) => {
      const shown = args(...values);
      if (shown) {
        line(...shown);
      }
      return call(...values);
    });
  };
  const container = inst.components.container as unknown as Container<never, never, never>;
  const trawlerTag = (name: string) => (tag: string) => (tag.startsWith('trawler_') ? [name, tag] : undefined);
  spy(inst.AnimState, 'OverrideSymbol', (_symbol, _build, net) => ['net', net]);
  spy(inst.AnimState, 'OverrideItemSkinSymbol', (_symbol, build, net) => ['net', build, net]);
  spy(inst.minimap, 'SetIcon', icon => ['SetIcon', icon]);
  spy(inst, 'addTag', trawlerTag('AddTag'));
  spy(inst, 'removeTag', trawlerTag('RemoveTag'));
  // The recording's DropLoot drops nothing.
  vi.spyOn(inst.components.lootdropper!, 'DropLoot').mockImplementation(() => line('DropLoot') as never);
  const DropEverything = container.DropEverything.bind(container);
  vi.spyOn(container, 'DropEverything').mockImplementation(pt => {
    line('DropEverything');
    dropping = true;
    DropEverything(pt);
    dropping = false;
  });
  spy(inst, 'remove', () => ['Remove']);
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  spy(sg, 'enterState', name => ['state', name]);
  inst.sg.goToState('idle');
  trace.length = 0;
  line('state', 'idle');
  line('PlayAnimation', 'idle', true);

  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
      }
    } else if (step.random !== undefined) {
      random = [step.random].flat();
    } else if (step.store) {
      container.GiveItem(item(step.store) as never);
    } else if (step.componentCall) {
      const [, method, ...args] = step.componentCall;
      (inst.components.oceantrawler[method] as (...args: unknown[]) => unknown)(...args);
    } else if (step.callback === 'inspectable.getstatus') {
      line('status', inst.components.inspectable!.getstatus!(inst as never));
    } else if (step.callback === 'container.onopenfn') {
      container.onopenfn!(inst as never);
    } else if (step.callback === 'container.onclosefn') {
      container.onclosefn!(inst as never);
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState, step.data as never);
    } else if (step.animationDone ?? step.event) {
      inst.PushEvent((step.animationDone ?? step.event)!);
    } else if (step.work === 'SetOnWorkCallback') {
      inst.components.workable!.WorkedBy(testPlayer());
    } else if (step.work) {
      inst.components.workable!['onfinish']!(inst as never, testPlayer() as never);
    } else if (step.run) {
      inst.components.burnable!.onburnt!(inst as never);
    } else if (step.instanceCall) {
      expect(inst.GetPersistData().building).toEqual({ burnt: true });
    } else {
      throw new Error(`Unhandled replay step ${JSON.stringify(step)}`);
    }
  }
  return [...trace];
}

it.each(
  lua.recordings.filter(recording => recording.replay).map(recording => [recording.scenario.name, recording] as const),
)('%s: does what the original Lua does', (_name, recording) => {
  expect(replay(recording)).toEqual(recordedTrace(recording.replay!.operations));
});
