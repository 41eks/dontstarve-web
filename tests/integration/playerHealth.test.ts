import { inventoryItemWorld } from '../fixtures/itemWorldFixture';
import { mockSpawnPrefab } from '../fixtures/mockSpawnPrefab';
import { advancePlayer } from '../fixtures/playerVisual';
import { testPlayer } from '../fixtures/testPlayer';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health } from '../../packages/componets/src/health';
import { wilson } from '../../packages/prefab/src/wilson';
import { createPlayerPrefab, playerEnts, registerPlayer } from '../fixtures/playerVisual';
import { createEmptyEntity, PrefabInstance, prefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SpriteState } from '../../packages/display/src';
import { PhysicsWorld } from '../../packages/componets/src/physicsWorld';
import { MakeCharacterPhysics, MakeObstaclePhysics } from '../../packages/prefab/src/standardcomponents';
import { OnMakePlayerGhost } from '../../packages/prefab/src/player_common_extensions';
import type { ResurrectionStatueInstance } from '../../packages/prefab/src/resurrectionstatue';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { managedBuildings } from '../fixtures/managedBuildings';
import { SKELETON_PLAYER_ID, SkeletonInstance } from '../../packages/prefab/src/skeleton';
import { inventoryUse } from '../fixtures/inventoryUseFixture';
import { PlayerActionPicker } from '../../packages/stategraphs/src/playeractionpicker';
import { PointerRaycaster } from '../../packages/stategraphs/src/pointerRaycaster';
import type { WorldContext } from '../../packages/prefab/src/worldContext';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { playerPersistData, serializeSave } from '../../src/save/serialize';
import { deserializeSave } from '../../src/save/deserialize';
import { SAVE_CATALOG } from '../../src/save/catalog';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };

it('eats eight red caps, dies through component events, becomes a ghost and saves the portal resurrection penalty', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  const inventory = createPickupInventory();
  const physicsWorld = new PhysicsWorld();
  const prefab = wilson('/dst/data/anim', physicsWorld, {});
  registerPlayer(prefab.model);
  await prefab.display.artLoaded();
  const { model: player, instance, physics, display } = prefab;
  player.position.set(0, 0, 0);
  const animation = instance,
    stats = instance.stats,
    health = instance.components.health!;
  const world = {
    scene: new Scene(),
    player,
    camera: new PerspectiveCamera(),
    ground: new Group(),
    renderer: { domElement: new EventTarget() },
  } as unknown as WorldContext;
  const picker = new PlayerActionPicker(new PointerRaycaster(world));
  const food = inventoryUse({ ...world, mouseActions: picker }, animation.sg, testPlayer({ model: player, inventory }));
  // The player prefab's own makeplayerghost / respawnfromghost listeners reach these world services on the inst.
  const ghost = instance.ghostMode,
    death = vi.fn(),
    hud = { Show: vi.fn(), Hide: vi.fn() };
  const skeleton = new SkeletonInstance(SKELETON_PLAYER_ID, new Vector3());
  const spawned = vi.fn((prefab: string) => (prefab === SKELETON_PLAYER_ID ? skeleton : undefined));
  mockSpawnPrefab(spawned);
  instance.components.playeractionpicker = picker;
  instance.HUD = hud;
  const stopDeath = instance.ListenForEvent('death', death);
  animation.deathHost = { dropEverything: vi.fn(), isPassableAtPoint: () => true };
  const frames = (count: number) => {
    for (let i = 0; i < count; i++) {
      advancePlayer(animation, 1 / 30);
    }
  };
  try {
    expect(instance.components.slipperyfeet).toBeDefined();
    expect(stats.health).toBe(health);
    expect(instance.components.hunger).toBe(stats.hunger);
    expect(instance.components.sanity).toBe(stats.sanity);
    expect(health).toBeInstanceOf(Health);
    inventoryItemWorld(inventory);
    inventory.add('red_cap', 8);
    const slot = inventorySlotAddress(0),
      cap = inventory.getEntity(slot)!;
    for (let eaten = 1; eaten <= 8; eaten++) {
      expect(food.use(cap)).toBe(true);
      frames(11);
      expect(health.currenthealth).toBe(Math.max(0, 150 - 20 * (eaten - 1)));
      frames(1);
      expect(health.currenthealth).toBe(Math.max(0, 150 - 20 * eaten));
      if (eaten < 8) {
        frames(40);
      }
    }
    expect(inventory.getEntity(slot)).toBeNull();
    expect(animation.sg.stateName).toBe('death');
    expect(death).toHaveBeenCalledOnce();
    expect(death.mock.calls[0][1].cause).toBe('red_cap');
    frames(100);
    expect(ghost.value).toBe(true);
    expect(instance.GetPersistData().is_ghost).toBe(true);
    expect(spawned.mock.calls.map(([prefab]) => prefab)).toEqual(['skeleton_player', 'die_fx']);
    expect(skeleton.description).toEqual({ char: instance.prefab, playername: player.name, cause: 'red_cap' });
    expect(physics.json.value?.mass).toBe(1);
    // The ghost runs through a rabbit's body, which stays where it is, and through a tree's.
    const rabbit = new PrefabInstance('rabbit', new SpriteState({ name: '', none: true }));
    MakeCharacterPhysics(rabbit, 1, 0.5);
    rabbit.setPosition(6, 0, 0);
    rabbit.bindPhysics(physicsWorld);
    const tree = new PrefabInstance('tree', new SpriteState({ name: '', none: true }));
    MakeObstaclePhysics(tree, 0.25);
    tree.setPosition(9, 0, 0);
    tree.bindPhysics(physicsWorld);
    // The binding applies a declaration in the next microtask.
    await Promise.resolve();
    const body = instance.physicsBody!;
    for (let i = 0; i < 90; i++) {
      body.velocity.set(10, 0, 0);
      physicsWorld.step(1 / 60);
    }
    expect(body.position.x).toBeGreaterThan(12);
    expect(rabbit.physicsBody!.position.x).toBeCloseTo(6);
    rabbit.remove();
    tree.remove();
    expect(instance.components.slipperyfeet).toBeUndefined();
    expect(instance.components.age!.OnSave().ispaused).toBe(true);
    expect(health.currenthealth).toBe(50);
    expect(health.IsInvincible()).toBe(true);
    expect(stats.hunger.IsPaused()).toBe(true);
    const ghostSanity = stats.sanity.current;
    stats.sanity.DoDelta(-50);
    expect(stats.sanity.current).toBe(ghostSanity);
    expect(health.DoDelta(-20)).toBe(0);
    expect(health.currenthealth).toBe(50);
    const portal = {
      prefab: 'multiplayer_portal',
      position: new Vector3(12, 0, 0),
      isValid: () => true,
      hasTag: (tag: string) => tag === 'multiplayer_portal',
      PushEvent: vi.fn(),
    };
    instance.PushEvent('respawnfromghost', { source: portal });
    expect(hud.Hide).toHaveBeenCalledOnce();
    expect(instance.controllerEnabled).toBe(false);
    scheduler.advance(3);
    expect(ghost.value).toBe(false);
    expect(instance.GetPersistData()).not.toHaveProperty('is_ghost');
    expect(player.position.x).toBe(12);
    expect(portal.PushEvent).toHaveBeenCalledWith('rez_player');
    expect(physics.json.value?.mass).toBe(75);
    expect(instance.components.slipperyfeet).toBeDefined();
    expect(instance.components.age!.OnSave().ispaused).toBeUndefined();
    expect(health.penalty).toBe(0.25);
    frames(200);
    expect(health.IsInvincible()).toBe(false);
    expect(health.canheal).toBe(true);
    expect(stats.hunger.IsPaused()).toBe(false);
    expect(stats.sanity.ignore).toBe(false);
    expect(instance.components.health).toBe(health);
    health.DoDelta(100);
    expect(health.currenthealth).toBe(112.5);
    const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
    const saved = deserializeSave(
      serializeSave(
        template,
        {
          entities: {},
          elapsedSeconds: 3,
          playerTransform: { position: [12, 0, 0], rotationY: 0 },
          inventory: inventory.exportSaved(),
          playerStats: {
            health: health.currenthealth,
            penalty: health.penalty,
            hunger: stats.hunger.current,
            sanity: stats.sanity.current,
          },
          playerData: instance.GetPersistData(),
        },
        SAVE_CATALOG,
      ),
      SAVE_CATALOG,
    );
    const restored = new Health({}, 150);
    restored.OnLoad(saved.players.local.stats!);
    expect(restored.currenthealth).toBe(112.5);
    expect(restored.GetMaxWithPenalty()).toBe(112.5);
    expect(saved.players.local.ghost).toBeFalsy();
    restored.dispose();
  } finally {
    food.dispose();
    stopDeath();
    inventory.dispose();
    instance.remove();
    display.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it('resurrects a loaded ghost from a haunted amulet, wearing that inst and returning the worn body item', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  const inventory = createPickupInventory();
  const { model: player, instance, display } = await createPlayerPrefab('/dst/data/anim', new World(), {});
  player.position.set(0, 0, 0);
  instance.components.inventory = inventory;
  const hud = { Show: vi.fn(), Hide: vi.fn() };
  instance.HUD = hud;
  // A sleeper within ten units of where the amulet raises the player.
  const pig = createEmptyEntity('pigman'),
    sleeper = { GoToSleep: vi.fn() };
  pig.instance.components.sleeper = sleeper as never;
  pig.instance.setPosition(6, 0, 0);
  // The pig is in the player's Ents, where TheSim finds it around the player.
  playerEnts(instance).track(pig.instance);
  try {
    inventory.add('amulet', 2);
    expect(inventory.EquipFromInventory(inventory.getEntity(inventorySlotAddress(0))!)).toBe(true);
    const worn = inventory.GetEquippedItem('body')!;
    // The other amulet lies on the ground, out of the inventory.
    const amulet = inventory.extract(inventorySlotAddress(1), 1, inventory.getEntity(inventorySlotAddress(1))!)!;
    expect(amulet).not.toBe(worn);
    expect(amulet.components.inventoryitem.owner).toBeNull();
    instance.SetPersistData({ health: { health: 50, maxhealth: instance.stats.health.maxhealth }, is_ghost: true });
    expect(instance.OnNewSpawn).toBeUndefined();
    expect(instance.starting_inventory).toBeUndefined();
    expect(instance.ghostMode.value).toBe(true);
    expect(instance.hasTag('playerghost')).toBe(true);
    expect(instance.sprite.sprite.value.shadow).toEqual({ width: 1.3, height: 0.6, enabled: false });
    // The amulet inst itself is the source, back on the ground.
    amulet.ReturnToScene();
    amulet.setPosition(4, 0, 0);
    const source = amulet;
    vi.spyOn(source, 'PushEvent');
    instance.PushEvent('respawnfromghost', { source });
    // The graph runs on the same clock as the rez delay: stop on the frame it enters amulet_rebirth.
    for (let frame = 0; frame < 90 && instance.sg.stateName !== 'amulet_rebirth'; frame++) {
      scheduler.advance(1 / 30);
    }
    // DoActualRez wore that amulet inst, returning the worn one; amulet_rebirth consumed it on entering.
    expect(inventory.FindItem(item => item === worn)).toBe(worn);
    expect(source.PushEvent).toHaveBeenCalledWith('activateresurrection', player);
    expect(source.PushEvent).not.toHaveBeenCalledWith('rez_player');
    expect(instance.sg.stateName).toBe('amulet_rebirth');
    expect(instance.ghostMode.value).toBe(false);
    expect(instance.hasTag('playerghost')).toBe(false);
    expect(instance.sprite.sprite.value.shadow!.enabled).toBe(true);
    expect(instance.stats.health.penalty).toBe(0);
    // SGwilson amulet_rebirth: the worn amulet leaves the inventory and is removed, the HUD is hidden, and at
    // frame 80 the sleepers nearby go to sleep for 20 seconds.
    expect(inventory.GetEquippedItem('body')).toBeNull();
    expect(amulet.isRemoved).toBe(true);
    expect(hud.Hide).toHaveBeenCalled();
    const graph = instance.sg;
    for (let frame = 0; frame < 81; frame++) {
      advancePlayer(instance, 1 / 30);
    }
    expect(sleeper.GoToSleep).toHaveBeenCalledExactlyOnceWith(20);
    hud.Show.mockClear();
    for (let frame = 0; frame < 300 && graph.stateName === 'amulet_rebirth'; frame++) {
      advancePlayer(instance, 1 / 30);
    }
    expect(graph.stateName).toBe('idle');
    expect(hud.Show).toHaveBeenCalled();
    expect(instance.controllerEnabled).toBe(true);
  } finally {
    pig.instance.remove();
    pig.display.dispose();
    inventory.dispose();
    instance.remove();
    display.dispose();
    vi.unstubAllGlobals();
  }
});

it('resurrects an attuned ghost at its meat effigy from afar, without a health penalty', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: vi.fn(), style: {} }),
    body: { appendChild: vi.fn() },
  });
  const { model: player, instance, display } = await createPlayerPrefab('/dst/data/anim', new World(), {});
  const buildings = managedBuildings({
    scene: new Scene(),
    player,
    camera: new PerspectiveCamera(),
    ground: new Group(),
    renderer: { domElement: new EventTarget() },
  } as unknown as WorldContext);
  const fade = vi.fn();
  instance.HUD = { Show: vi.fn(), Hide: vi.fn() };
  instance.ScreenFade = fade;
  try {
    const statue = prefabInstance<ResurrectionStatueInstance>(
      buildings.spawnFromSave('resurrectionstatue', {
        id: 'statue',
        transform: { position: [30, 0, 0], rotationY: 0 },
        components: { building: {} },
      }),
    )!;
    const health = instance.components.health!;
    health.SetCurrentHealth(100);
    const attuner = instance.components.attuner!;
    const attune = createBufferedAction('ATTUNE', { doer: instance as never, target: statue });
    expect(attune.do()).toBe(true);
    expect(health.currenthealth).toBe(60);
    expect(attuner.IsAttunedTo(statue)).toBe(true);
    // SGwilson consumehealthcost goes directly to hit, on the graph's next tick.
    advancePlayer(instance, 1 / 30);
    expect(instance.sg.stateName).toBe('hit');

    OnMakePlayerGhost(instance);
    advancePlayer(instance, 1 / 30);
    for (let frame = 0; frame < 300 && instance.sg.stateName !== 'idle'; frame++) {
      advancePlayer(instance, 1 / 30);
    }
    expect(instance.sg.pushBufferedAction(createBufferedAction('REMOTERESURRECT', { doer: instance as never }))).toBe(
      true,
    );
    expect(instance.sg.stateName).toBe('remoteresurrect');
    expect(fade).toHaveBeenLastCalledWith(false, 2);
    for (let frame = 0; frame < 58; frame++) {
      advancePlayer(instance, 1 / 30);
    }
    expect(instance.ghostMode.value).toBe(true);
    expect(statue.isRemoved).toBe(false);
    for (let frame = 0; frame < 60 && instance.sg.stateName !== 'rebirth'; frame++) {
      advancePlayer(instance, 1 / 30);
    }
    expect(instance.sg.stateName).toBe('rebirth');
    expect(fade).toHaveBeenLastCalledWith(true, 1);
    expect(instance.ghostMode.value).toBe(false);
    expect(player.position.x).toBe(30);
    expect(statue.isRemoved).toBe(true);
    expect(attuner.HasAttunement('remoteresurrector')).toBe(false);
    expect(instance.remoterezsource).toBe(false);
    expect(health.penalty).toBe(0);
    expect(health.IsInvincible()).toBe(true);
    for (let frame = 0; frame < 300 && instance.sg.stateName === 'rebirth'; frame++) {
      advancePlayer(instance, 1 / 30);
    }
    expect(instance.sg.stateName).toBe('idle');
    expect(health.IsInvincible()).toBe(false);
    expect(instance.controllerEnabled).toBe(true);
  } finally {
    buildings.dispose();
    instance.remove();
    display.dispose();
    vi.unstubAllGlobals();
  }
});

it('round-trips a Wortox ghost and its soul counters through the player callbacks without restarting the hop timer', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  const create = () => createPlayerPrefab('/dst/data/anim', new World(), {});
  const original = await create();
  const restored = await create();
  try {
    scheduler.advance(2);
    original.instance.wortox!.TryToPortalHop();
    original.instance.PushEvent('makeplayerghost', { loading: true });
    const data = original.instance.GetPersistData();
    expect(data).toMatchObject({ is_ghost: true, freehops: 1, soulhopcost: 0, age: { ispaused: true } });
    const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
    template.players.local.prefab = 'wortox';
    const document = deserializeSave(
      serializeSave(
        template,
        {
          entities: {},
          playerTransform: template.players.local.transform,
          inventory: { inventory: template.players.local.inventory, bufferedBuilds: [] },
          elapsedSeconds: 0,
          playerData: data,
        },
        SAVE_CATALOG,
      ),
      SAVE_CATALOG,
    );
    const saved = document.players.local;
    expect(saved.ghost).toBe(true);
    expect(saved.wortox).toEqual({ freehops: 1, soulhopcost: 0 });
    const inst = restored.instance;
    const spawn = vi.fn();
    mockSpawnPrefab(spawn);
    inst.SetPersistData(playerPersistData(saved, inst.stats.health.maxhealth));
    expect(inst.hasTag('playerghost')).toBe(true);
    expect(inst.components.age!.OnSave()).toEqual({ age: 2, ispaused: true });
    expect(spawn).not.toHaveBeenCalled();
    expect(inst.wortox!.echoTimer.value.status).toBe('stopped');
    expect(inst.wortox!.freeHops.value).toBe(1);
    inst.wortox!.TryToPortalHop();
    expect(inst.GetPersistData()).toMatchObject({ is_ghost: true, freehops: 0, soulhopcost: 0 });
    saved.wortox!.freehops = 8;
    expect(() => deserializeSave(JSON.stringify(document), SAVE_CATALOG)).toThrow('freehops');
  } finally {
    for (const { instance, display } of [original, restored]) {
      instance.remove();
      display.dispose();
    }
    vi.unstubAllGlobals();
  }
});
