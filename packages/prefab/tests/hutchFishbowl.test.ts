import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { GetTime, scheduler } from '@dontstarve-web/signals';
import { afterEach, expect, it, vi } from 'vitest';
import { FixHutch, HUTCH_FISHBOWL_ID, HutchFishbowlInstance, OnSave } from '../src/hutch_fishbowl';
import { HUTCH_FISHBOWL_CONFIG as CONFIG } from '../src/generated/hutch_fishbowl.schema';
import { hutchPrefabs, HutchInstance } from '../src/hutch';
import { WORLD_SCALE } from '../src/tile';
import snapshot from '../../../tools/profile/snapshots/hutch_fishbowl.json' with { type: 'json' };
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testItem, testRestoreItem } from '../../../tests/fixtures/testInventory';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { createSignal } from '../../signals/src';
import { DisposeTileStates, GetTileStateAtPoint } from '../../componets/src/tileManager';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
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
  // Hutch is the bowl's follower, in the same manager as the scene's.
  const world = bindTestWorld();
  ground.prefabs.register(
    hutchPrefabs({
      getWatchWorldContent: world.getWatchWorldContent,
      isWalkable: () => true,
      isPassable: () => true,
      random: () => 0.5,
      inventory,
      spawnItem: testItem,
      restoreItem: testRestoreItem,
      mountFx: () => () => {},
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
  const bowl = (position = new THREE.Vector3()) =>
    ground.prefabs.spawn(HUTCH_FISHBOWL_ID, position) as HutchFishbowlInstance;
  const hutches = () => [...ground.prefabs.instances('hutch')] as HutchInstance[];
  const dispose = () => {
    ground.displays.dispose();
    ground.prefabs.dispose();
    world.unbind();
  };
  return { ground, registry, inventory, save, bowl, hutches, fetch, dispose };
}

/** hutch_fishbowl.lua's functions, the ones a trace of the bowl compares. */
const FISHBOWL_FUNCTIONS = new Set([
  'RefreshFishBowlIcon',
  'FishAlive',
  'FishDead',
  'SpawnHutch',
  'StopRespawn',
  'RebindHutch',
  'RespawnHutch',
  'StartRespawn',
  'Onfishalivetask',
  'FixHutch',
  'OnPutInInventory',
  'OnSave',
  'OnLoad',
  'GetStatus',
]);
type Op = { kind: string; name: string; args: unknown[] };
/** A scenario's recorded Lua operations. */
function recorded(scenario: string): Op[] {
  const recording = snapshot.recordings.find(r => r.scenario.name === scenario);
  if (!recording) {
    throw new Error(`No ${scenario} recording`);
  }
  return recording.operations as Op[];
}
/** The values a scenario's OnSave and getstatus returned, in order. */
const returns = (scenario: string, name: string) =>
  recorded(scenario)
    .filter(op => op.kind === 'return' && op.name === name)
    .map(op => op.args[0]);
/** The clips a scenario's FishAlive / FishDead played and pushed after fn, as [name, loop]. */
const clips = (scenario: string) =>
  recorded(scenario)
    .filter(op => op.name === 'PlayAnimation' || op.name === 'PushAnimation')
    .slice(1)
    .map(op => [op.name, op.args[0], op.args[1] ?? false]);
/** The inventory images a scenario changed to, after fn's. */
const images = (scenario: string) =>
  recorded(scenario)
    .filter(op => op.name === 'ChangeImageName')
    .slice(1)
    .map(op => op.args[0]);

/** The bowl's own OnSave record, without the leader component's followers. */
function saved(inst: HutchFishbowlInstance) {
  const data: { respawntimeremaining?: number } = {};
  OnSave(inst, data);
  return data;
}

/** The clips and images FishAlive / FishDead play and show on `inst` from now on. */
function animationsOf(inst: HutchFishbowlInstance) {
  const played: unknown[][] = [];
  const play = inst.AnimState.PlayAnimation.bind(inst.AnimState);
  const push = inst.AnimState.PushAnimation.bind(inst.AnimState);
  vi.spyOn(inst.AnimState, 'PlayAnimation').mockImplementation((name, loop) => {
    played.push(['PlayAnimation', name, loop ?? false]);
    play(name, loop);
  });
  vi.spyOn(inst.AnimState, 'PushAnimation').mockImplementation((name, loop) => {
    played.push(['PushAnimation', name, loop ?? false]);
    push(name, loop);
  });
  const shown: string[] = [];
  const change = inst.components.inventoryitem.ChangeImageName.bind(inst.components.inventoryitem);
  vi.spyOn(inst.components.inventoryitem, 'ChangeImageName').mockImplementation((icon, atlas) => {
    shown.push(icon!.replace(/\.tex$/, ''));
    change(icon, atlas);
  });
  return { played, shown };
}

it('spawns with the bowl art, tags, components and requests, and loads a waiting respawn as master-load', () => {
  const { bowl, fetch, dispose } = setup();
  try {
    const inst = bowl(new THREE.Vector3(4, 0, 2));
    expect(inst).toBeInstanceOf(HutchFishbowlInstance);
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.initialClip, loop: true });
    expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(inst.minimap.icon).toBe(CONFIG.minimapIcon);
    expect(inst.components.inventoryitem.image.get()?.icon).toBe(`${CONFIG.fish.alive}.tex`);
    expect(inst.components.inventoryitem.sinks).toBe(true);
    expect(inst.getPhysicsRadius()).toBeCloseTo(CONFIG.physics.radius * WORLD_SCALE);
    expect(Object.keys(inst.components)).toEqual(
      expect.arrayContaining(['inventoryitem', 'inspectable', 'leader', 'hauntable']),
    );
    expect(inst.scrapbook_specialinfo).toBe(CONFIG.scrapbookSpecialInfo);
    expect(fetch.mock.calls.map(([url]) => url)).toContain(`/dst/data/anim/${CONFIG.archive}`);
    expect(inst.fixtask).toBeDefined();

    // master-load, by value: an empty record keeps the fish; a remaining respawn kills it at once (instant dead).
    const { played, shown } = animationsOf(inst);
    const saves: unknown[] = [],
      statuses: unknown[] = [];
    inst.SetPersistData({});
    saves.push(saved(inst));
    inst.SetPersistData({ respawntimeremaining: 5 });
    statuses.push(inst.components.inspectable.getstatus?.() ?? { kind: 'nil' });
    saves.push(saved(inst));
    expect(saves).toEqual(returns('master-load', 'OnSave'));
    expect(statuses).toEqual(returns('master-load', 'getstatus'));
    expect(played).toEqual(clips('master-load'));
    expect(shown).toEqual(images('master-load'));
    expect(inst.respawntime).toBe(GetTime() + 5);
  } finally {
    dispose();
  }
});

it('respawns Hutch while held, starts the 480 s respawn on its death, rebinds an existing one, and saves both', () => {
  const { bowl, hutches, inventory, dispose } = setup();
  try {
    // master-respawn: held, the 1 s FixHutch finds no Hutch and StartRespawn(0) spawns one that the bowl leads.
    const inst = bowl();
    inventory.GiveItem(inst);
    expect(inst.components.inventoryitem.owner).not.toBeNull();
    const { played, shown } = animationsOf(inst);
    const trace: LuaCall[] = [];
    const stop = traceLuaCalls(call => trace.push(call));
    const statuses: unknown[] = [],
      saves: unknown[] = [];
    try {
      scheduler.advance(1);
      scheduler.advance(0.1);
      const [hutch] = hutches();
      expect(hutch).toBeInstanceOf(HutchInstance);
      expect(hutch.components.follower.leader).toBe(inst);
      expect(inst.components.leader.IsFollower(hutch)).toBe(true);
      expect(hutch.getPosition().distanceTo(inst.getPosition())).toBeCloseTo(CONFIG.spawn.distance * WORLD_SCALE, 4);
      statuses.push(inst.components.inspectable.getstatus?.() ?? { kind: 'nil' });
      saves.push(saved(inst));

      // Hutch's death starts the 480 s respawn: die, then the dead loop.
      hutch.PushEvent('death');
      statuses.push(inst.components.inspectable.getstatus?.());
      saves.push(saved(inst));
    } finally {
      stop();
    }
    expect(statuses).toEqual(returns('master-respawn', 'getstatus'));
    expect(saves).toEqual(returns('master-respawn', 'OnSave'));
    expect(played).toEqual(clips('master-respawn'));
    expect(shown).toEqual(images('master-respawn'));
    // The Lua function order of the respawn and the death, as recorded.
    // Only the bowl's functions: the real Hutch's brain and stategraph also run, which the recorder's stand-in has not.
    const names = trace
      .map(call => call.name)
      .filter(name => FISHBOWL_FUNCTIONS.has(name) && name !== 'RefreshFishBowlIcon');
    expect(names).toEqual([
      'FixHutch',
      'RebindHutch',
      'StartRespawn',
      'StopRespawn',
      'RespawnHutch',
      'StopRespawn',
      'SpawnHutch',
      'RebindHutch',
      'FishAlive',
      'GetStatus',
      'OnSave',
      'StartRespawn',
      'StopRespawn',
      'FishDead',
      'GetStatus',
      'OnSave',
    ]);
    const call = (name: string) => trace.find(c => c.name === name)!;
    expect(call('SpawnHutch').returns).toBe(hutches()[0]);
    expect(trace.filter(c => c.name === 'RebindHutch').map(c => c.returns)).toEqual([undefined, true]);

    // master-rebind: on the ground, a second bowl's FixHutch takes the existing Hutch over and saves nothing.
    const [hutch] = hutches();
    const other = bowl(new THREE.Vector3(2, 0, 0));
    scheduler.advance(1);
    expect(hutches()).toEqual([hutch]);
    expect(hutch.components.follower.leader).toBe(other);
    expect([saved(other)]).toEqual(returns('master-rebind', 'OnSave'));
  } finally {
    dispose();
  }
});

it('revives on the ground after the remaining time, reschedules on a second fix and respawns when picked up', () => {
  const { bowl, inventory, dispose } = setup();
  try {
    // master-ground: no Hutch to spawn on the ground; the dead fish revives when the remaining time ends.
    const inst = bowl();
    const { played } = animationsOf(inst);
    inst.SetPersistData({ respawntimeremaining: 5 });
    scheduler.advance(1);
    expect(inst.fishalivetask).toBeDefined();
    expect(inst.components.inspectable.getstatus?.()).toBe(CONFIG.status.waiting);
    scheduler.advance(4);
    expect(inst.fishalivetask).toBeUndefined();
    expect(played).toEqual(clips('master-ground'));
    expect([inst.components.inspectable.getstatus?.() ?? { kind: 'nil' }]).toEqual(
      returns('master-ground', 'getstatus'),
    );

    // master-pickup: a second fix on the ground cancels and replaces the revive (Lua 134-137); picking the bowl up
    // runs FixHutch held, whose StartRespawn cancels the revive through StopRespawn (Lua 85-87).
    const picked = bowl();
    picked.SetPersistData({ respawntimeremaining: 5 });
    scheduler.advance(1);
    const revive = picked.fishalivetask!;
    const cancel = vi.spyOn(revive, 'Cancel');
    FixHutch(picked);
    expect(cancel).toHaveBeenCalledTimes(1);
    const replaced = picked.fishalivetask!;
    expect(replaced).not.toBe(revive);
    const stopRevive = vi.spyOn(replaced, 'Cancel');
    inventory.GiveItem(picked);
    expect(picked.fixtask).toBeDefined();
    scheduler.advance(1);
    expect(stopRevive).toHaveBeenCalledTimes(1);
    expect(picked.fishalivetask).toBeUndefined();
    expect(picked.respawntask).toBeDefined();
    // The recorder runs its tasks without moving the clock, so the Lua save keeps all 5 s; here 2 s have passed.
    const [luaSave] = returns('master-pickup', 'OnSave') as [{ respawntimeremaining: number }];
    expect(saved(picked).respawntimeremaining).toBeCloseTo(luaSave.respawntimeremaining - 2);
  } finally {
    dispose();
  }
});

it('c_spawns and c_gives, keeps a skinned bowl in the inventory, then saves and reloads the waiting respawn', async () => {
  const { ground, registry, inventory, save, hutches, dispose } = setup();
  const second = setup();
  try {
    const spawn = (command: string) => executeDebugCommand(command, inventory, prefab => registry.spawn(prefab));
    expect((await spawn('c_spawn("hutch_fishbowl")')).ok).toBe(true);
    expect((await spawn('c_give("hutch_fishbowl")')).ok).toBe(true);
    const [onGround, held] = [...ground.prefabs.instances(HUTCH_FISHBOWL_ID)] as HutchFishbowlInstance[];
    expect(held.components.inventoryitem.IsHeld()).toBe(true);
    // Stack size 1: a second bowl does not merge into the held one.
    expect(onGround).not.toBe(held);

    // prefabskin.lua hutch_fishbowl_init_fn: the skin's image, and the skin Hutch is spawned with.
    held.skinId = 'hutch_fishbowl_fantasy';
    expect(held.components.inventoryitem.image.get()).toEqual({
      icon: 'hutch_fishbowl_fantasy.tex',
      atlas: 'images/inventoryimages2.xml',
    });
    expect(held.linked_skinname).toBe(CONFIG.skins.hutch_fishbowl_fantasy.linked);
    scheduler.advance(1.1);
    const [hutch] = hutches();
    expect(hutch.components.follower.leader).toBe(held);
    expect(hutch.skinId).toBe(CONFIG.skins.hutch_fishbowl_fantasy.linked);
    hutch.PushEvent('death');
    expect(held.components.inventoryitem.image.get()?.icon).toBe('hutch_fishbowl_fantasy_dead.tex');
    onGround.setPosition(6, 0, -3);
    onGround.SetPersistData({ respawntimeremaining: 100 });

    const json = save();
    const reloaded = deserializeSave(json, SAVE_CATALOG).world.entities[HUTCH_FISHBOWL_ID]!;
    expect(reloaded).toHaveLength(1);
    expect(reloaded[0]!.transform.position).toMatchObject([6, 0, -3]);
    expect(reloaded[0]!.components).toMatchObject({ respawntimeremaining: 100 });
    const player = JSON.stringify(deserializeSave(json, SAVE_CATALOG).players.local);
    expect(player).toContain('"respawntimeremaining":480');
    expect(player).toContain('"skinname":"hutch_fishbowl_fantasy"');

    // The importer's strict conversion: the remaining time is at most HUTCH_RESPAWN_TIME.
    expect(() =>
      deserializeSave(json.replace('"respawntimeremaining": 100', '"respawntimeremaining": 900'), SAVE_CATALOG),
    ).toThrow(/respawntimeremaining/);

    const restored = second.ground.prefabs.restore(HUTCH_FISHBOWL_ID, reloaded[0]!) as HutchFishbowlInstance;
    expect(restored).toBeInstanceOf(HutchFishbowlInstance);
    expect(restored.getPosition()).toMatchObject({ x: 6, z: -3 });
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.dead.name, loop: true });
    expect(restored.components.inventoryitem.image.get()?.icon).toBe(`${CONFIG.fish.dead}.tex`);
    expect(restored.GetPersistData()).toMatchObject({ respawntimeremaining: 100 });
  } finally {
    dispose();
    second.dispose();
  }
});

it('sleeps with its tile and wakes with the dead clip, image and remaining respawn it had', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('window', new EventTarget());
  const position = createSignal<THREE.Vector3 | undefined>(new THREE.Vector3());
  const { playerpositions, getWatchWorldContent, tickingarea, unbind } = bindTestWorld(GetTileStateAtPoint(position));
  playerpositions.set([new THREE.Vector3()]);
  const inventory = createPickupInventory();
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
  ground.world.findPrefab = () => undefined;
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    const inst = ground.prefabs.spawn(HUTCH_FISHBOWL_ID, new THREE.Vector3(30, 0, 0)) as HutchFishbowlInstance;
    inst.SetPersistData({ respawntimeremaining: 300 });
    await settle();
    expect(inst.status.value).toBe('active');

    position.set(new THREE.Vector3(300, 0, 0));
    playerpositions.set([new THREE.Vector3(300, 0, 0)]);
    await settle();
    expect(inst.status.value).toBe('asleep');
    scheduler.advance(60);

    position.set(new THREE.Vector3());
    playerpositions.set([new THREE.Vector3()]);
    await settle();
    expect(inst.status.value).toBe('active');
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.dead.name, loop: true });
    expect(inst.components.inventoryitem.image.get()?.icon).toBe(`${CONFIG.fish.dead}.tex`);
    // respawntime is game time, so the sleeping minute counts down as in the source.
    expect(inst.GetPersistData()).toMatchObject({ respawntimeremaining: 240 });
  } finally {
    ground.displays.dispose();
    ground.prefabs.dispose();
    inventory.dispose();
    unbind();
    DisposeTileStates(position);
  }
});
