import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, EventEmitter } from '@dontstarve-web/signals';
import { cursorSlotAddress, inventorySlotAddress } from '@dontstarve-web/inventory';
import { PlayerSpawner } from '../../packages/componets/src/playerspawner';
import { CHARACTERS, type CharacterId } from '../../packages/prefab/src/characters';
import { hasPlayerInventory, OnPlayerJoined } from '../../packages/prefab/src/player_common';
import { portalPrefabs, PortalInstance, PORTAL_ID } from '../../packages/prefab/src/portal';
import type { WorldEvents } from '../../packages/prefab/src/worldContext';
import { collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { FRAMES } from '../../packages/stategraphs/src/stategraph';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { importedSave, CLUSTER_SAVE_ZIP_TIMEOUT } from '../fixtures/importedSave';
import { createInventoryStore } from '../fixtures/testInventory';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { executeDebugCommand } from '../../src/debugCommands';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { storeReroll, finishReroll, readReroll, readRerollSpawnRequest } from '../../src/save/reroll';
import { loadSavedInventory } from '../../src/save/inventoryState';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };

vi.mock('../../packages/prefab/src/sound', () => ({
  PreloadSounds: vi.fn(),
  PlaySound: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() })),
}));
const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) {
    cleanups.pop()!();
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function sessionStorageFixture() {
  const storage = new Map<string, string>();
  return {
    setItem: (k: string, v: string) => storage.set(k, v),
    getItem: (k: string) => storage.get(k) ?? null,
    removeItem: (k: string) => storage.delete(k),
    size: () => [...storage.values()].reduce((total, entry) => total + entry.length, 0),
  };
}

function setup(prefab: CharacterId = 'wilson', isCave = false) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL('../../public' + url, import.meta.url))),
  );
  const inventory = createInventoryStore();
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: () => createMemo(() => true) },
  );
  const { prefabs } = world;
  const events = new EventEmitter<WorldEvents>();
  prefabs.register(
    portalPrefabs({
      isCave,
      worldEvents: events,
      spawnPrefab: (id, position) => prefabs.spawn(id, position),
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => new Vector3(2, 0, 1), world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  registry.registerPrefabs(PREFAB_DEFINITIONS.portals);
  const playerPrefab = CHARACTERS[prefab].create('/dst/data/anim', new World(), {});
  prefabs.track(playerPrefab.instance);
  playerPrefab.instance.setPosition(0, 0, 0);
  const player = playerPrefab.instance;
  player.BindWorld({ worldEvents: events });
  player.components.inventory = inventory;
  inventory.bindActor(player);
  if (!hasPlayerInventory(player)) {
    throw new Error('Missing inventory');
  }
  const select = vi.fn();
  const spawner = new PlayerSpawner(events, select);
  cleanups.push(() => {
    spawner.dispose();
    player.remove();
    playerPrefab.display.dispose();
    registry.dispose();
    inventory.dispose();
    world.dispose();
  });
  const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
  template.players.local.prefab = prefab;
  const state = () => ({
    entities: registry.exportRecords(),
    inventory: inventory.exportSaved(),
    elapsedSeconds: scheduler.now,
    playerTransform: template.players.local.transform,
  });
  const command = (text: string, save?: () => void) =>
    executeDebugCommand(text, inventory, id => registry.spawn(id), save);
  return {
    inventory,
    player,
    template,
    registry,
    state,
    events,
    select,
    spawner,
    command,
    async offering() {
      expect((await command('c_spawn("multiplayer_portal_moonrock")')).ok).toBe(true);
      const target = prefabs.instances(PORTAL_ID).next().value;
      if (!(target instanceof PortalInstance)) {
        throw new Error('Missing portal');
      }
      expect((await command('c_give("moonrockidol")')).ok).toBe(true);
      expect(inventory.transfer(inventorySlotAddress(0), cursorSlotAddress(), 1)).toBe(true);
      const invobject = inventory.GetActiveItem()!;
      expect(collectUseItemActions(invobject, player, target, false)).toContain('GIVE');
      const offer = () =>
        player.sg.pushBufferedAction(createBufferedAction('GIVE', { target, doer: player, invobject }));
      return { target, invobject, offer };
    },
  };
}

it('channels an active idol, drops possessions, and restores only age and paid builds to the next survivor', async () => {
  const s = setup();
  const { offer, invobject, target } = await s.offering();
  expect((await s.command('c_give("twigs", 3)')).ok).toBe(true);
  s.inventory.LoadBufferedBuilds([{ recipeId: 'campfire' }]);
  expect(target.status.value).toBe('active');
  expect(target._task).toBeDefined();
  target.setPosition(92, 0, 1);
  s.player.setPosition(91, 0, 1);
  scheduler.advance(2);
  expect(invobject.components.inventoryitem.image.value?.icon).toBe('moonrockidolon.tex');
  expect(offer()).toBe(true);
  expect(s.player.sg.stateName).toBe('dochannelaction');
  scheduler.advance(7 * FRAMES);
  expect(s.player.sg.hasStateTag('busy')).toBe(false);
  scheduler.advance(2.7);
  expect(s.inventory.GetActiveItem()).toBe(invobject);
  scheduler.advance(0.1);
  expect(invobject.isRemoved).toBe(true);
  expect(target.components.moontrader.AcceptOffering(s.player, invobject)).toEqual([false]);
  expect(s.inventory.GetActiveItem()).toBeNull();
  expect(s.player.controllerEnabled).toBe(false);
  expect(s.state().entities.twigs).toHaveLength(1);
  expect(s.select).not.toHaveBeenCalled();
  scheduler.advance(14 * FRAMES);
  scheduler.advance(0);
  expect(s.select).toHaveBeenCalledTimes(1);
  const session = sessionStorageFixture();
  const request = { char: 'wortox', skin_base: 'wortox_survivor', clothing_body: 'body_buttons_blue_sky' } as const;
  storeReroll(session, s.template, s.state(), s.template.snapshot.id, request);
  const save = readReroll(session)!;
  expect(readRerollSpawnRequest(session)).toEqual(request);
  expect(save.players.local).toMatchObject({
    prefab: 'wortox',
    stats: CHARACTERS.wortox.stats,
    inventory: { items: {}, equip: {} },
    transform: { position: target.position.toArray() },
  });
  const fresh = setup(save.players.local.prefab);
  await fresh.registry.restoreAll(save.world.entities);
  fresh.player.OnNewSpawn?.(fresh.player);
  expect(fresh.player.OnNewSpawn).toBeUndefined();
  expect(fresh.player.starting_inventory).toBeUndefined();
  fresh.spawner.SpawnAtLocation(fresh.events, fresh.player, ...save.players.local.transform.position, false);
  OnPlayerJoined(fresh.player);
  expect(fresh.inventory.get(inventorySlotAddress(0))).toMatchObject({ itemId: 'wortox_soul', count: 6 });
  // Alive 2 seconds before the offering and 3 channelling it: aging pauses when the portal takes the player.
  expect(fresh.player.components.age!.GetAge()).toBeCloseTo(5);
  expect(fresh.inventory.buffered()).toEqual(['campfire']);
  expect(fresh.state().entities[PORTAL_ID][0].components.players).toBeUndefined();
  expect(fresh.player.IsVisible()).toBe(false);
  scheduler.advance(12 * FRAMES);
  expect(fresh.player.IsVisible()).toBe(true);
  expect(fresh.player.controllerEnabled).toBe(false);
  scheduler.advance(75 * FRAMES);
  expect(fresh.player.controllerEnabled).toBe(true);
  finishReroll(session);
  expect(readReroll(session)).toBeUndefined();
  expect(readRerollSpawnRequest(session)).toBeUndefined();
});

it('keeps the idol on interruption and rejects an offering that moved before timeout', async () => {
  const s = setup();
  const { offer, invobject } = await s.offering();
  offer();
  scheduler.advance(0.5);
  s.player.sg.cancelAction();
  expect(s.inventory.GetActiveItem()).toBe(invobject);
  offer();
  s.inventory.DropItem(invobject, true);
  scheduler.advance(3.1);
  expect(invobject.isRemoved).toBe(false);
  expect(s.state().entities[PORTAL_ID][0].components.players).toBeUndefined();
  expect(s.select).not.toHaveBeenCalled();
  scheduler.advance(1);
  expect(invobject.components.inventoryitem.image.value?.icon).toBe('moonrockidolon.tex');
  invobject.setPosition(90, 0, 90);
  scheduler.advance(2.1);
  expect(invobject.components.inventoryitem.image.value?.icon).toBe('moonrockidol.tex');
});

it('rejects a cave offering with NOMOON and round trips both held and ground idols through c_save', async () => {
  const s = setup('wilson', true);
  const { target, invobject } = await s.offering();
  expect(target.components.moontrader.AcceptOffering(s.player, invobject)).toEqual([false, 'NOMOON']);
  expect(s.inventory.GetActiveItem()).toBe(invobject);
  expect((await s.command('c_spawn("moonrockidol")')).ok).toBe(true);
  let json = '';
  expect(
    (
      await s.command('c_save()', () => {
        json = serializeSave(s.template, s.state(), SAVE_CATALOG);
      })
    ).ok,
  ).toBe(true);
  const saved = deserializeSave(json, SAVE_CATALOG);
  const second = setup('wilson', true);
  await second.registry.restoreAll(saved.world.entities);
  loadSavedInventory(second.inventory, saved, SAVE_CATALOG.recipes);
  expect(second.inventory.GetActiveItem()?.id).toEqual(invobject.id);
  expect(second.inventory.GetActiveItem()?.components.moonrelic).toBeDefined();
  expect(second.state().entities.moonrockidol).toEqual(s.state().entities.moonrockidol);
});

it('persists held souls without reissuing starting items and releases a transient healing soul on the ground', async () => {
  const s = setup('wortox');
  expect((await s.command('c_give("wortox_soul", 2)')).ok).toBe(true);
  expect((await s.command('c_spawn("wortox_soul")')).ok).toBe(true);
  s.player.stats.health.DoDelta(-30);
  scheduler.advance(1.1);
  expect(s.player.stats.health.currenthealth).toBe(190);
  expect(s.state().entities.wortox_soul).toHaveLength(0);
  let json = '';
  expect(
    (
      await s.command('c_save()', () => {
        json = serializeSave(s.template, s.state(), SAVE_CATALOG);
      })
    ).ok,
  ).toBe(true);
  const saved = deserializeSave(json, SAVE_CATALOG);
  expect(saved.players.local.prefab).toBe('wortox');
  const next = setup(saved.players.local.prefab);
  loadSavedInventory(next.inventory, saved, SAVE_CATALOG.recipes);
  OnPlayerJoined(next.player);
  expect(next.inventory.get(inventorySlotAddress(0))).toMatchObject({ itemId: 'wortox_soul', count: 2 });
  next.inventory.DropEverything();
  scheduler.advance(2);
  expect(next.inventory.get(inventorySlotAddress(0))).toBeNull();
});

it(
  'carries the full Master snapshot across a restart and clears interrupted transfers on ordinary joins',
  async () => {
    const save = importedSave('Master');
    const portal = save.world.entities[PORTAL_ID][0];
    portal.components.players = { local: { age: { age: 1200 }, curses: {} } };
    const session = sessionStorageFixture();
    const s = setup();
    storeReroll(
      session,
      save,
      { ...s.state(), elapsedSeconds: save.world.elapsedSeconds, entities: save.world.entities },
      save.snapshot.id,
      { char: 'wilson' },
    );
    expect(session.size()).toBeLessThan(5 * 1024 * 1024);
    const loaded = readReroll(session)!;
    expect(loaded.world.elapsedSeconds).toBe(save.world.elapsedSeconds);
    expect(loaded.world.map.tiles?.length).toBe(save.world.map.tiles?.length);
    expect(loaded.players.local.transform).toEqual(portal.transform);
    await s.registry.restoreAll({ [PORTAL_ID]: loaded.world.entities[PORTAL_ID] });
    OnPlayerJoined(s.player);
    expect(s.state().entities[PORTAL_ID][0].components.players).toBeUndefined();
    expect(s.player.components.age!.GetAge()).toBe(0);
  },
  CLUSTER_SAVE_ZIP_TIMEOUT,
);
