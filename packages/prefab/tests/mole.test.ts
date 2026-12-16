import { LoadPostPass, PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { addComponent } from '../src/components';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { createEmptyEntity } from '../src/prefabInstance';
import { PrefabDisplayGroup, SpriteState, prefabDisplay } from '@dontstarve-web/display';
import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import {
  createMemo,
  createSignal,
  getWatchWorldContent,
  type WorldPhase,
  type WorldContentEnvironment,
  type GetWatchWorldContent,
} from '../../signals/src';
import { ItemEntity } from '../../inventory/src/entity';
import type { InventoryStack } from '../../inventory/src/types';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { loadAnim } from '../../animation/src/animationAssets';
import { BindMoleWorld, MakeMole, Mole, SetAbovePhysics, UpdateMole, configureMoleEntity } from '../src/mole';
import { createMoleHabitat, molehillPrefabs, MOLEHILL_ID, MolehillInstance } from '../src/molehill';

function molehill(inst: unknown): MolehillInstance {
  if (!(inst instanceof MolehillInstance)) {
    throw new Error('Expected a molehill');
  }
  return inst;
}
import { configureMoleBaitEntity } from '../src/molebait';
import { StealMoleBaitAction } from '../../stategraphs/src/moleactions';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { Combat } from '../../componets/src/combat';
import { configureEquipmentEntity } from '../src/handEquipment';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { inventorySlotAddress } from '../../inventory/src';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { createInventoryStore, testItem, testSavedItem } from '../../../tests/fixtures/testInventory';
import type { HeldEntityRecord } from '../src/saveRecord';

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

async function fixture(daytime = false) {
  const scheduler = new GameTimeScheduler(),
    cycle = createSignal<WorldPhase>(daytime ? 'day' : 'dusk'),
    heading = createSignal(0),
    awake = createSignal(true);
  const items: ItemEntity[] = [],
    drops: { entity?: ItemEntity; prefab: string; position: THREE.Vector3 }[] = [];
  const spawnItem = (state: InventoryStack) => {
    const item = state.itemId === 'mole' ? new Mole(state, undefined, testSavedItem) : testItem(state);
    items.push(item);
    if (item instanceof Mole) {
      MakeMole(item);
      configureMoleEntity(item);
    } else {
      configureMoleBaitEntity(item);
    }
    // The item registry binds each inst to the world's scheduler; TheSim: the moles and the items they steal stand in
    // the manager that holds the hills.
    item.BindScheduler(scheduler);
    prefabs.track(item);
    return item;
  };
  // SpawnSaveRecord: the inst, its record loaded once the item's prefab has configured it.
  const restoreItem = (record: HeldEntityRecord) => {
    const item = spawnItem({ itemId: record.prefab, count: 1, entityId: record.id });
    item.SetPersistData(record.components);
    item.configure({});
    return item;
  };
  const sources: WorldContentEnvironment = {
    ...createTestWorldSources(scheduler),
    playerpositions: createSignal<import('three').Vector3[]>([]),
    snowLevel: createSignal(0),
    wind: createSignal({ angle: 0, velocity: 1 }),
    perishTick: createSignal({ time: 0, total: 0 }),
    scheduler,
    temperature: createSignal(30),
    cycle,
    season: createSignal({ season: 'spring', progress: 0.5 }),
  };
  const requests = vi.fn();
  const watch: GetWatchWorldContent = (key, register) => {
    requests(key);
    return getWatchWorldContent(key, register, sources);
  };
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance<SpriteState, object>>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const fx = vi.fn();
  const habitat = createMoleHabitat({
    getWatchWorldContent: watch,
    cameraHeading: heading,
    isWalkable: () => true,
    spawnPrefab: (prefab, position) => molehill(prefabs.spawn(prefab, position)),
    fx: { spawn: fx },
    spawnItem,
    restoreItem,
    dropItem: (entity, position) => {
      entity.transform.copyPosition(position);
      entity.PushEvent('ondropped', undefined);
      drops.push({ entity, prefab: entity.prefab, position: position.clone() });
    },
    showMole: () => undefined,
    dropLoot: (prefab, position) => drops.push({ prefab, position }),
  });
  prefabs.register(molehillPrefabs(habitat));
  const hills = () => prefabs.exportRecords().map(({ record }) => record);
  const spawnHill = (position: THREE.Vector3, saved?: Parameters<typeof prefabs.spawn>[2]) =>
    molehill(prefabs.spawn(MOLEHILL_ID, position, saved));
  const bank = await loadAnim('mole_basic.zip', '/dst/data/anim');
  const lengths = new Map(bank.animations.map(clip => [clip.name, clip.frames.length / clip.frameRate]));
  const mole = (position = new THREE.Vector3(), entityId?: string) => {
    const entity = spawnItem({ itemId: 'mole', count: 1, ...(entityId ? { entityId } : {}) });
    entity.setPosition(position.x, position.y, position.z);
    if (!(entity instanceof Mole)) {
      throw new Error('a mole item is a Mole');
    }
    BindMoleWorld(entity, habitat, lengths);
    return entity;
  };
  const bait = (id: string, position = new THREE.Vector3(3, 0, 0), count = 1) => {
    const entity = spawnItem({ itemId: id, count });
    entity.setPosition(position.x, position.y, position.z);
    return entity;
  };
  const advance = async (seconds: number, runBrain = true) => {
    for (let i = 0; i < Math.ceil(seconds * 30); i++) {
      scheduler.advance(1 / 30);
      if (runBrain) {
        for (const runtime of habitat.getMoles()) {
          UpdateMole(runtime, 1 / 30);
        }
      }
    }
    await settle();
  };
  const dispose = () => {
    prefabs.dispose();
    displays.dispose();
    items.forEach(e => e.destroy());
    scheduler.dispose();
  };
  return {
    scheduler,
    cycle,
    awake,
    watch: requests,
    prefabs,
    habitat,
    hills,
    spawnHill,
    fx,
    lengths,
    mole,
    bait,
    advance,
    drops,
    items,
    dispose,
  };
}

it('uses the Lua brain to steal minerals, build a home and deposit the same item entities', async () => {
  const f = await fixture(),
    mole = f.mole();
  const bait = f.bait('rocks', new THREE.Vector3(3, 0, 0), 7),
    id = bait.id;
  await f.advance(10);
  expect(mole.components.inventory!.GetItems().map(e => e.id)).toContain(id);
  // ACTIONS.STEALMOLEBAIT cleared the mark TakeBaitAction set on the bait.
  expect(Reflect.get(bait, 'selectedasmoletarget')).toBeUndefined();
  expect(bait.snapshot().count).toBe(7);
  expect(bait.components.inventoryitem.owner).not.toBeNull();
  // The source tests for a missing home after its first delay, then waits another make_home_delay.
  await f.advance(25);
  expect(f.hills()).toHaveLength(1);
  const hill = mole.home!;
  // Walking under to the new home runs SGmole's SpawnMoveFx through world_fx's mole_move_fx.
  expect(f.fx).toHaveBeenCalledWith('mole_move_fx', expect.any(THREE.Vector3));
  expect(hill.getPosition().distanceToSquared(mole.getPosition())).toBeLessThan((20 * 3) ** 2);
  f.cycle.set('day');
  await settle();
  await f.advance(25);
  const record = f.hills()[0];
  // The hill's inventory saves the stolen items; spawner.lua saves the occupant's GetSaveRecord.
  expect(Object.values(record.components.inventory?.items ?? {}).map(item => item.id)).toContain(id);
  expect(record.components.spawner!.child?.id).toBe(mole.id);
  expect(record.components.spawner!.child?.components.health).toMatchObject({ health: 30 });
  expect(mole.hasTag('INLIMBO')).toBe(true);
  f.dispose();
});

it('revalidates stolen bait at frame 12 and cancels a stolen target that moved into an inventory', async () => {
  const f = await fixture(),
    mole = f.mole(),
    bait = f.bait('flint');
  mole.brain!.Stop();
  mole.PushBufferedAction(StealMoleBaitAction(mole, bait));
  f.scheduler.advanceTo(f.lengths.get('enter')! + f.lengths.get('idle')!);
  await settle();
  expect(mole.stategraph.stateName).toBe('steal');
  f.scheduler.advance(11 / 30);
  await settle();
  expect(mole.components.inventory!.IsFull()).toBe(false);
  expect(mole.components.inventory!.GetItems()).toHaveLength(0);
  // A player picked it up: its owner is the player.
  bait.components.inventoryitem.BindHolder(createEmptyEntity('wilson').instance);
  f.scheduler.advance(1 / 30);
  await settle();
  expect(mole.components.inventory!.GetItems()).toHaveLength(0);
  expect(mole.bufferedaction).toBeUndefined();
  f.dispose();
});

it('hammer attacks stun above ground, drop stolen inventory, allow pickup and detach the home child', async () => {
  const f = await fixture(),
    mole = f.mole();
  mole.brain!.Stop();
  const bait = f.bait('nitre', new THREE.Vector3(), 3);
  expect(mole.components.inventory!.GiveItem(bait)).toBe(true);
  const hill = f.spawnHill(new THREE.Vector3(15, 0, 0));
  hill.components.spawner.TakeOwnership(mole);
  SetAbovePhysics(mole);
  mole.stategraph.goToState('idle');
  // The attacker is a player inst whose combat swings the hammer in its hand.
  const attacker = testPlayer();
  attacker.BindScheduler(f.scheduler);
  const hammer = testItem({ itemId: 'hammer', count: 1 });
  configureEquipmentEntity(hammer);
  expect(attacker.components.inventory.Equip(hammer)).toBe(true);
  const combat = addComponent(attacker, 'combat', Combat);
  expect(combat.CanTarget(mole)).toBe(true);
  combat.DoAttack(mole);
  expect(mole.stategraph.stateName).toBe('stunned');
  expect(mole.components.health.currenthealth).toBe(13);
  expect(mole.components.inventoryitem.canbepickedup).toBe(true);
  expect(f.drops[0].entity).toBe(bait);
  expect(f.drops[0].entity!.snapshot().count).toBe(3);
  mole.components.inventoryitem.BindHolder(createEmptyEntity('wilson').instance);
  mole.PushEvent('onputininventory', mole.components.inventoryitem.owner);
  expect(hill.components.spawner.child).toBeUndefined();
  expect(mole.home).toBeUndefined();
  expect(mole.snapshot().mole?.health).toBe(13);
  mole.components.perishable.SetPercent(0.25);
  const food = f.bait('rocks', new THREE.Vector3(), 2);
  expect(mole.components.eater!.Eat(food)).toBe(true);
  expect(mole.components.health.currenthealth).toBe(23);
  expect(mole.components.perishable.GetPercent()).toBe(1);
  expect(food.components.stackable.stacksize).toBe(1);
  // Held, the mole is in limbo: _DisableBrain_Internal dropped its brain.
  expect(mole.inlimbo).toBe(true);
  expect(mole.brain).toBeUndefined();
  mole.components.inventoryitem.OnRemoved();
  mole.PushEvent('ondropped', undefined);
  expect(mole.stategraph.stateName).toBe('stunned');
  await f.advance(10);
  expect(mole.components.inventoryitem.canbepickedup).toBe(false);
  f.dispose();
});

it('saves an occupied molehill with its stored items and releases the same child when dug up after reload', async () => {
  const f = await fixture(true),
    mole = f.mole(new THREE.Vector3(9, 0, 15));
  mole.brain!.Stop();
  const bait = f.bait('goldnugget', new THREE.Vector3(), 4);
  mole.components.inventory!.GiveItem(bait);
  const extra = f.bait('goldnugget', new THREE.Vector3(), 1);
  mole.components.inventory!.GiveItem(extra);
  expect(extra.isRemoved).toBe(true);
  expect(bait.components.stackable.stacksize).toBe(5);
  const hill = f.spawnHill(new THREE.Vector3(9, 0, 15)),
    model = hill.transform.model;
  hill.components.spawner.TakeOwnership(mole);
  // ACTIONS.GOHOME: onwenthome moves the stolen items into the hill, then the spawner takes the mole in.
  expect(CreateBufferedAction(mole, hill, 'GOHOME').do()).toBe(true);
  const record = f.hills()[0],
    moleId = mole.id,
    baitId = bait.id;
  f.awake.set(false);
  await settle();
  expect(hill.status.value).toBe('asleep');
  expect(hill.sprite.loaded).toBe(false);
  expect(model.parent).toBeNull();
  expect(f.hills()).toEqual([record]);
  f.dispose();
  const restored = await fixture(true);
  restored.awake.set(false);
  const loaded = restored.spawnHill(new THREE.Vector3(...record.transform.position), record),
    hillModel = loaded.transform.model;
  await settle();
  expect(loaded.status.value).toBe('asleep');
  expect(loaded.components.spawner.IsOccupied()).toBe(true);
  expect(loaded.components.spawner.child!.id).toBe(moleId);
  expect(loaded.components.inventory.GetItems()[0].id).toBe(baitId);
  expect(loaded.components.inventory.GetItems()[0].snapshot().count).toBe(5);
  restored.awake.set(true);
  await settle();
  // Restored asleep, the hill's display loads its art once the tile wakes.
  await prefabDisplay(hillModel)!.artLoaded();
  expect(loaded.sprite.loaded).toBe(true);
  expect(loaded.sprite.currentAnimation).toBe('mound_idle');
  expect(loaded.position).toBe(hillModel.position);
  // mound_idle stays upright in LAYER_BACKGROUND, including after reload.
  expect(hillModel.children[0].children[0].rotation.x).toBe(0);
  // The terrain's group order, above the turf by its mesh order.
  expect(hillModel.children[0].children[0].renderOrder).toBe(0);
  expect(hillModel.children[0].children[0].children[0].renderOrder).toBe(-0.5);
  loaded.components.workable.WorkedBy(testPlayer(), 1);
  expect(loaded.isValid()).toBe(false);
  expect(loaded.status.value).toBe('removed');
  expect(loaded.components.spawner.child!.stategraph.stateName).toBe('stunned');
  expect(restored.drops.some(d => d.entity?.id === baitId)).toBe(true);
  expect(loaded.components.spawner.timer.value.status).toBe('stopped');
  restored.dispose();
});

it('c_spawn and c_save keep a hill whose child is outside, which reclaims that mole in the load post pass', async () => {
  const f = await fixture(true),
    inventory = createInventoryStore([]);
  const registry = new EntityRegistry([], f.prefabs, () => new THREE.Vector3(6, 0, 3));
  registry.registerPrefabs(PREFAB_DEFINITIONS.molehills);
  expect((await executeDebugCommand('c_spawn("molehill")', inventory, id => registry.spawn(id))).ok).toBe(true);
  const [
    {
      record: { id },
    },
  ] = f.prefabs.exportRecords();
  const hill = molehill(f.prefabs.get(id)),
    mole = f.mole(new THREE.Vector3(9, 0, 3));
  mole.brain!.Stop();
  hill.components.spawner.TakeOwnership(mole);
  expect(mole.home).toBe(hill);
  const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
  let json = '';
  expect(
    (
      await executeDebugCommand('c_save()', inventory, undefined, () => {
        json = serializeSave(
          template,
          {
            entities: registry.exportRecords(),
            inventory: inventory.exportSaved(),
            elapsedSeconds: 0,
            playerTransform: { position: [0, 0, 0], rotationY: 0 },
          },
          SAVE_CATALOG,
        );
      })
    ).ok,
  ).toBe(true);
  const { entities } = deserializeSave(json, SAVE_CATALOG).world,
    moleId = mole.id;
  // spawner.lua OnSave: the GUID of the living child outside; the empty inventory writes nothing.
  expect(entities.molehill).toEqual([expect.objectContaining({ id, components: { spawner: { childid: moleId } } })]);
  registry.dispose();
  f.dispose();
  inventory.dispose();

  // One load, as restoreAll's PopulateWorld: the hill and the mole outside it, then the post pass, where
  // spawner:LoadPostPass takes the child by its GUID.
  const restored = await fixture(true);
  const [record] = entities.molehill!;
  const loaded = molehill(restored.prefabs.restore('molehill', record));
  expect(loaded.position.toArray()).toEqual([6, 0, 3]);
  expect(loaded.components.spawner.child).toBeUndefined();
  // spawner:OnLoad cancelled the hill's first spawn.
  expect(loaded.components.spawner.timer.value.status).toBe('stopped');
  const child = restored.mole(new THREE.Vector3(9, 0, 3), moleId);
  LoadPostPass(
    new Map([
      [id, { entity: loaded, data: record.components }],
      [moleId, { entity: child, data: {} }],
    ]),
  );
  expect(loaded.components.spawner.child).toBe(child);
  expect(child.home).toBe(loaded);
  expect(loaded.components.spawner.timer.value.status).toBe('stopped');
  expect(restored.hills()[0].components).toEqual({ spawner: { childid: moleId } });
  restored.dispose();
});

it('day sleep clears sniff at frame 1, plays only the sleep event and keeps captured moles silent', async () => {
  const f = await fixture(true),
    mole = f.mole();
  mole.brain!.Stop();
  SetAbovePhysics(mole);
  mole.stategraph.goToState('idle');
  const played = vi.spyOn(mole.SoundEmitter!, 'PlaySound'),
    stopped = vi.spyOn(mole.SoundEmitter!, 'KillSound');
  f.scheduler.advance(1 / 30);
  expect(played).toHaveBeenCalledWith('dontstarve_DLC001/creatures/mole/sniff', 'sniff');
  mole.PushEvent('gotosleep');
  f.scheduler.advance(1 / 30);
  expect(stopped).toHaveBeenCalledWith('sniff');
  expect(stopped).toHaveBeenCalledWith('stunned');
  played.mockClear();
  f.scheduler.advance(f.lengths.get('sleep_pre')!);
  expect(mole.stategraph.stateName).toBe('sleeping');
  f.scheduler.advance(28 / 30);
  expect(played.mock.calls.map(call => call[0])).toEqual(['dontstarve_DLC001/creatures/mole/sleep']);
  const owner = createEmptyEntity('wilson').instance;
  mole.components.inventoryitem.BindHolder(owner);
  mole.PushEvent('onputininventory', owner);
  played.mockClear();
  f.scheduler.advance(10);
  expect(played).not.toHaveBeenCalled();
  expect(mole.stategraph.sg.timelineSnapshot!.value.status).toBe('paused');
  mole.components.inventoryitem.OnRemoved();
  mole.PushEvent('ondropped', undefined);
  expect(mole.stategraph.stateName).toBe('stunned');
  f.dispose();
});

it('passes the world watcher to sleeper and keeps both cycle consumers independent through removal', async () => {
  const f = await fixture(),
    mole = f.mole();
  mole.brain!.Stop();
  SetAbovePhysics(mole);
  mole.stategraph.goToState('idle');
  const sleeper = mole.components.sleeper!;
  expect(f.watch).toHaveBeenCalledTimes(2);
  try {
    f.cycle.set('day');
    await settle();
    expect(mole.world.isDay).toBe(true);
    expect(sleeper.IsAsleep()).toBe(true);
    f.cycle.set('dusk');
    await settle();
    expect(mole.world.isDay).toBe(false);
    expect(sleeper.IsAsleep()).toBe(false);
    f.cycle.set('night');
    await settle();
    expect(mole.world.isDay).toBe(false);
    expect(sleeper.IsAsleep()).toBe(false);

    sleeper.dispose();
    const force = vi.spyOn(mole.brain!, 'ForceUpdate');
    f.cycle.set('day');
    await settle();
    expect(mole.world.isDay).toBe(true);
    expect(force).toHaveBeenCalledOnce();
    f.cycle.set('dusk');
    mole.remove();
    await settle();
    expect(force).toHaveBeenCalledOnce();
    expect(mole.world.isDay).toBe(false);
  } finally {
    f.dispose();
  }
});

it('spawns a mole as its own entity, whose brain stops while it is held and is remade when it is dropped', () => {
  const scheduler = new GameTimeScheduler(),
    inventory = createInventoryStore([]),
    restoredInventory = createInventoryStore([]);
  const sources: WorldContentEnvironment = {
    ...createTestWorldSources(scheduler),
    playerpositions: createSignal<THREE.Vector3[]>([]),
    snowLevel: createSignal(0),
    wind: createSignal({ angle: 0, velocity: 1 }),
    perishTick: createSignal({ time: 0, total: 0 }),
    scheduler,
    temperature: createSignal(30),
    cycle: createSignal<WorldPhase>('dusk'),
    season: createSignal({ season: 'spring', progress: 0.5 }),
  };
  const watch: GetWatchWorldContent = (key, register) => getWatchWorldContent(key, register, sources);
  const habitat = (store: typeof inventory) =>
    createMoleHabitat({
      getWatchWorldContent: watch,
      cameraHeading: createSignal(0),
      isWalkable: () => true,
      spawnPrefab: () => {
        throw new Error('no molehill in this test');
      },
      fx: { spawn: () => undefined },
      spawnItem: state => store.entities.create(state),
      restoreItem: record => store.entities.restore(record),
      dropItem: () => {},
      showMole: () => undefined,
      dropLoot: () => {},
    });
  const fixture = (store: typeof inventory) =>
    new ItemWorldFixture(
      new THREE.Scene(),
      new THREE.PerspectiveCamera(),
      undefined,
      '/dst/data/databundles/images.zip',
      store,
      '/dst/data/anim',
      new THREE.Group(),
      undefined,
      undefined,
      undefined,
      undefined,
      scheduler,
      undefined,
      habitat(store),
    );
  const items = fixture(inventory),
    restored = fixture(restoredInventory);
  try {
    items.spawnFromSave('mole', { ...SAVE_CATALOG.items.mole, itemId: 'mole', count: 1 }, new THREE.Vector3(3, 0, 0));
    const mole = items.entities.get('mole');
    if (!(mole instanceof Mole)) {
      throw new Error('the mole prefab makes a Mole');
    }
    const brain = mole.brain;
    expect(brain?.stopped).toBe(false);
    expect(inventory.GiveItem(mole)).toBe(true);
    expect(inventory.getEntity(inventorySlotAddress(0))).toBe(mole);
    expect(mole.brain).toBeUndefined();
    expect(brain?.stopped).toBe(true);
    inventory.DropItem(mole, new THREE.Vector3(5, 0, 0));
    expect(mole.brain).toBeDefined();
    expect(mole.brain).not.toBe(brain);
    // mole.lua ondrop: dropped from an inventory, it lands stunned.
    expect(mole.stategraph.stateName).toBe('stunned');
    restored.restoreEntities(items.exportEntities());
    const [copy] = restored.entities.values();
    expect(copy).toBeInstanceOf(Mole);
  } finally {
    items.dispose();
    restored.dispose();
    inventory.dispose();
    restoredInventory.dispose();
    scheduler.dispose();
  }
});
