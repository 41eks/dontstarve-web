import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { scheduler } from '@dontstarve-web/signals';
import { afterEach, expect, it, vi } from 'vitest';
import { FRUITFLYFRUIT_ID, FruitFlyFruitInstance } from '../src/fruitflyfruit';
import { FRIENDLYFRUITFLY_ID, friendlyFruitFlyPrefabs, FriendlyFruitFlyInstance } from '../src/friendlyfruitfly';
import { FRUITFLYFRUIT_CONFIG as CONFIG } from '../src/generated/fruitflyfruit.schema';
import { WORLD_SCALE } from '../src/tile';
import snapshot from '../../../tools/profile/snapshots/fruitflyfruit.json' with { type: 'json' };
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { createSignal } from '../../signals/src';
import { DisposeTileStates, GetTileStateAtPoint } from '../../componets/src/tileManager';
import { useTestTileMap } from '../../../tests/fixtures/tileMapFixture';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };

useTestTileMap();

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('window', new EventTarget());
  const inventory = createPickupInventory(),
    scene = new THREE.Scene(),
    player = new THREE.Group();
  const ground = new ItemWorldFixture(
    scene,
    new THREE.PerspectiveCamera(),
    { domElement: new EventTarget() } as THREE.WebGLRenderer,
    inventory,
    '/dst/data/anim',
    player,
  );
  // The friendly fruit fly is the fruit's follower, in the same manager as the scene's.
  ground.prefabs.register(
    friendlyFruitFlyPrefabs({
      getWatchWorldContent: bindTestWorld().getWatchWorldContent,
      fx: { spawn: vi.fn(), shatter: vi.fn(), collapse: vi.fn() } as never,
      player,
      worldEvents: { on: () => () => {} } as never,
      isPassableAtPoint: () => true,
      spawnLoot: () => undefined,
    }),
  );
  // The scene's findPrefab (TheSim:FindFirstEntityWithTag) and walkable ground.
  ground.world.findPrefab = prefab => ground.prefabs.instances(prefab).next().value;
  ground.world.actionMap = { isAboveGroundAtPoint: () => true } as never;
  const registry = new EntityRegistry([], ground.prefabs, () => player.position);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    ground.registration(id => `command:${id}`),
  );
  const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
  const save = () =>
    serializeSave(
      template,
      {
        entities: ground.exportEntities(),
        inventory: inventory.exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
  const fruit = (position = new THREE.Vector3()) =>
    ground.prefabs.spawn(FRUITFLYFRUIT_ID, position) as FruitFlyFruitInstance;
  const flies = () => [...ground.prefabs.instances(FRIENDLYFRUITFLY_ID)] as FriendlyFruitFlyInstance[];
  const dispose = () => {
    ground.displays.dispose();
    ground.prefabs.dispose();
  };
  return { ground, registry, inventory, save, fruit, flies, fetch, dispose };
}

/** The recorded Lua results of a scenario's operations, by their call. */
function recorded(scenario: string) {
  const recording = snapshot.recordings.find(r => r.scenario.name === scenario);
  if (!recording) {
    throw new Error(`No ${scenario} recording`);
  }
  return recording;
}

it('spawns with the fruit art, tags, components and requests, then rebinds or spawns its fly', () => {
  const { fruit, flies, fetch, dispose } = setup();
  try {
    const inst = fruit(new THREE.Vector3(4, 0, 2));
    expect(inst).toBeInstanceOf(FruitFlyFruitInstance);
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.initialClip, loop: false });
    expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(inst.components.inventoryitem.image.get()?.icon).toBe('fruitflyfruit.tex');
    expect(inst.getPhysicsRadius()).toBeCloseTo(CONFIG.physics.radius * WORLD_SCALE);
    expect(Object.keys(inst.components)).toEqual(
      expect.arrayContaining(['inventoryitem', 'inspectable', 'leader', 'hauntable', 'floater']),
    );
    expect(inst.components.fuel).toBeUndefined();
    expect(fetch.mock.calls.map(([url]) => url)).toContain(`/dst/data/anim/${CONFIG.archive}`);
    expect(inst.components.inspectable.getstatus?.()).toBeUndefined();

    // master-init-spawn: the 0 s OnInit finds no fly, spawns one facing the fruit and leads it.
    expect(flies()).toHaveLength(0);
    scheduler.advance(0.1);
    const [fly] = flies();
    expect(fly.components.follower.leader).toBe(inst);
    expect(inst.components.leader.IsFollower(fly)).toBe(true);
    expect(fly.getPosition().distanceTo(inst.getPosition())).toBeCloseTo(CONFIG.init.spawn.distance * WORLD_SCALE);

    // master-init-rebind: a second fruit finds that fly by its tag and takes it over without spawning another.
    const other = fruit();
    scheduler.advance(0.1);
    expect(flies()).toEqual([fly]);
    expect(fly.components.follower.leader).toBe(other);
    // follower.lua SetLeader removes the fly from its old leader, whose onremovefollower is OnLoseChild: as in the
    // source, the first fruit dies when another takes its fly over.
    expect(inst.hasTag('fruitflyfruit')).toBe(false);
    expect(other.hasTag('fruitflyfruit')).toBe(true);
  } finally {
    dispose();
  }
});

it('dies with its fly: the dead clip, image, spoilage, fuel and burnable, saved and preloaded as deadchild', () => {
  const { fruit, flies, dispose } = setup();
  try {
    const inst = fruit();
    scheduler.advance(0.1);
    const [fly] = flies();
    fly.components.health!.Kill();
    // master: OnLoseChild's results.
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.dead.clip, loop: false });
    expect(inst.hasTag('fruitflyfruit')).toBe(false);
    expect(inst.hasTag(CONFIG.dead.tag)).toBe(true);
    expect(inst.components.inventoryitem.image.get()?.icon).toBe(`${CONFIG.dead.image}.tex`);
    expect(inst.components.perishable.OnSave()).toEqual({ time: CONFIG.dead.perishTime, paused: true });
    expect(inst.components.fuel?.fuelvalue).toBe(CONFIG.dead.fuel);
    expect(inst.components.burnable).toBeDefined();
    expect(inst.components.propagator).toBeDefined();
    expect(inst.components.inspectable.getstatus?.()).toBe(CONFIG.dead.status);
    // The Lua save of a dead fruit, by value.
    const returns = (name: string) =>
      recorded('master')
        .operations.filter(op => op.kind === 'return' && op.name === name)
        .map(op => (op as { args: unknown[] }).args[0]);
    expect(returns('OnSave')).toEqual([{}, { deadchild: true }]);
    expect(returns('getstatus')).toEqual([{ kind: 'nil' }, CONFIG.dead.status]);
    expect(inst.GetPersistData()).toMatchObject({ deadchild: true });
    // A second loss returns at once.
    const fuel = inst.components.fuel;
    inst.components.leader.onremovefollower?.(inst, fly);
    expect(inst.components.fuel).toBe(fuel);

    // master-load: OnPreLoad of an empty record keeps a living fruit; deadchild kills it before its OnInit.
    const living = fruit();
    living.SetPersistData({});
    expect(living.hasTag('fruitflyfruit')).toBe(true);
    const dead = fruit();
    dead.SetPersistData({ deadchild: true });
    expect(dead.hasTag('fruitflyfruit')).toBe(false);
    // master-init-dead: a dead fruit's OnInit neither finds nor spawns a fly.
    const before = flies().length;
    scheduler.advance(0.1);
    expect(fly.isRemoved || flies().length === before).toBe(true);
  } finally {
    dispose();
  }
});

it('c_spawns and c_gives, survives the inventory, then saves and reloads the dead fruit', async () => {
  const { ground, registry, inventory, save, flies, dispose } = setup();
  const second = setup();
  try {
    const spawn = (command: string) => executeDebugCommand(command, inventory, prefab => registry.spawn(prefab));
    expect((await spawn('c_spawn("fruitflyfruit")')).ok).toBe(true);
    expect((await spawn('c_give("fruitflyfruit")')).ok).toBe(true);
    const [onGround, held] = [...ground.prefabs.instances(FRUITFLYFRUIT_ID)] as FruitFlyFruitInstance[];
    expect(held.components.inventoryitem.IsHeld()).toBe(true);
    // Stack size 1: a second fruit does not merge into the held one.
    expect(onGround).not.toBe(held);
    scheduler.advance(0.1);
    // Held in the inventory, a fruit still leads; the later OnInit took the one fly over, and the first fruit died.
    const [fly] = flies();
    expect(fly.components.follower.leader).toBe(held);
    expect(onGround.hasTag('fruitflyfruit')).toBe(false);
    fly.components.health!.Kill();
    // Not ported (Lua 486-498): the held fruit stays in its slot, and its tile reads the dead image.
    expect(held.components.inventoryitem.IsHeld()).toBe(true);
    expect(held.components.inventoryitem.image.get()?.icon).toBe(`${CONFIG.dead.image}.tex`);
    onGround.setPosition(6, 0, -3);

    const json = save();
    const reloaded = deserializeSave(json, SAVE_CATALOG).world.entities[FRUITFLYFRUIT_ID]!;
    expect(reloaded).toHaveLength(1);
    expect(reloaded[0]!.transform.position).toMatchObject([6, 0, -3]);
    expect(reloaded[0]!.components).toMatchObject({
      deadchild: true,
      perishable: { time: CONFIG.dead.perishTime, paused: true },
    });
    expect(JSON.stringify(deserializeSave(json, SAVE_CATALOG).players.local)).toContain('"deadchild":true');

    // The importer's strict conversion: deadchild is true or absent.
    expect(() => deserializeSave(json.replace('"deadchild": true', '"deadchild": false'), SAVE_CATALOG)).toThrow(
      /deadchild/,
    );

    const restored = second.ground.prefabs.restore(FRUITFLYFRUIT_ID, reloaded[0]!) as FruitFlyFruitInstance;
    expect(restored).toBeInstanceOf(FruitFlyFruitInstance);
    expect(restored.getPosition()).toMatchObject({ x: 6, z: -3 });
    // OnPreLoad's OnLoseChild, then the perishable record it made room for.
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.dead.clip, loop: false });
    expect(restored.hasTag('fruitflyfruit')).toBe(false);
    expect(restored.components.perishable.OnSave()).toEqual({ time: CONFIG.dead.perishTime, paused: true });
    expect(restored.components.inventoryitem.image.get()?.icon).toBe(`${CONFIG.dead.image}.tex`);
  } finally {
    dispose();
    second.dispose();
  }
});

it('sleeps with its tile and wakes with the dead clip, image and paused perishable it had', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('window', new EventTarget());
  const position = createSignal<THREE.Vector3 | undefined>(new THREE.Vector3());
  const { playerpositions, getWatchWorldContent, tickingarea, unbind } = bindTestWorld(GetTileStateAtPoint(position));
  playerpositions.set([new THREE.Vector3()]);
  const inventory = createPickupInventory();
  // The firefliesWorld slot carries the scene's ticking area into the fixture's manager, as fireflies.test.ts does.
  const ground = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    { domElement: new EventTarget() } as THREE.WebGLRenderer,
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
    undefined,
    { getWatchWorldContent, tickingarea },
  );
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    const inst = ground.prefabs.spawn(FRUITFLYFRUIT_ID, new THREE.Vector3(30, 0, 0)) as FruitFlyFruitInstance;
    inst.SetPersistData({ deadchild: true });
    await settle();
    expect(inst.status.value).toBe('active');
    const record = inst.GetPersistData();

    position.set(new THREE.Vector3(300, 0, 0));
    playerpositions.set([new THREE.Vector3(300, 0, 0)]);
    await settle();
    expect(inst.status.value).toBe('asleep');
    scheduler.advance(60);

    position.set(new THREE.Vector3());
    playerpositions.set([new THREE.Vector3()]);
    await settle();
    expect(inst.status.value).toBe('active');
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.dead.clip, loop: false });
    expect(inst.components.inventoryitem.image.get()?.icon).toBe(`${CONFIG.dead.image}.tex`);
    // The paused perishable did not run while the tile slept.
    expect(inst.GetPersistData()).toEqual(record);
    expect(record).toMatchObject({ deadchild: true, perishable: { time: CONFIG.dead.perishTime, paused: true } });
  } finally {
    ground.displays.dispose();
    ground.prefabs.dispose();
    inventory.dispose();
    unbind();
    DisposeTileStates(position);
  }
});
