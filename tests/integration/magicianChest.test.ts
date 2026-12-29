import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Builder } from '../../packages/componets/src/builder';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { dstUnitsToWorld } from '../../packages/animation/src/units';
import type { ReadonlySignal } from '../../packages/signals/src';
import { prefabDisplay } from '../../packages/display/src';
import { chesterPrefabs, getShadowContainer, SHADOW_CONTAINER_ID } from '../../packages/prefab/src/chester';
import { MAGICIAN_CHEST_CONFIG as CONFIG } from '../../packages/prefab/src/generated/magician_chest.schema';
import { MagicianChestInstance } from '../../packages/prefab/src/magician_chest';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import * as sound from '../../packages/prefab/src/sound';
import type { WorldContext } from '../../packages/prefab/src/worldContext';
import { createMemo, createSignal } from '../../packages/signals/src';
import { collectSceneActions } from '../../packages/stategraphs/src/componentactions';
import { performRummageAction } from '../../packages/stategraphs/src/rummage';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { managedBuildings } from '../fixtures/managedBuildings';
import { testInventoryStore, testItem, testRestoreItem } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const ID = CONFIG.prefab;
const POS = new Vector3(8, 0, -12);
const TRANSFORM = { position: POS.toArray(), rotationY: 0 };
const SKIN = 'magician_chest_shadow_resurrected';

function setup() {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const unbindGrid = BindTileMapSize(8192);
  const tile = new TileTracker(() => POS).tile.value;
  const awake = createSignal(true);
  const world = bindTestWorld();
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const collapse = vi.fn();
  const dropLoot = vi.fn();
  const onInteraction = vi.fn();
  const player = new Group();
  player.position.copy(POS);
  function shadow() {
    return getShadowContainer(buildings.prefabs);
  }
  const buildings = managedBuildings(
    {
      scene: new Scene(),
      player,
      camera: new PerspectiveCamera(),
      ground: new Group(),
      renderer: { domElement: new EventTarget() },
      getWatchWorldContent: world.getWatchWorldContent,
      tickingarea: (key: ReadonlySignal<number>) => createMemo(() => key.get() === tile && awake.get()),
      fx: { collapse },
      dropLoot,
      getShadowContainer: shadow,
    } as unknown as WorldContext,
    { onInteraction },
  );
  const { prefabs, displays, placement } = buildings;
  const registry = new EntityRegistry([], prefabs, () => POS, displays);
  prefabs.register(
    chesterPrefabs({
      getWatchWorldContent: world.getWatchWorldContent,
      isWalkable: () => true,
      isPassable: () => true,
      inventory,
      spawnItem: testItem,
      restoreItem: testRestoreItem,
      getShadowContainer: shadow,
      mountFx: display => registry.mountPrefabDisplay(display),
    }),
  );
  registry.registerPrefabs(PREFAB_DEFINITIONS.chesters);
  registry.register(PREFAB_DEFINITIONS.buildings, {
    restore: (id, record) => placement.spawnFromSave(id, record),
    debugSpawn: (id, position) => placement.spawn(id, position),
    exportRecords: () => placement.exportRecords(),
    dispose: () => placement.dispose(),
  });
  return {
    awake,
    buildings,
    collapse,
    dropLoot,
    fetch,
    inventory,
    onInteraction,
    prefabs,
    registry,
    shadow,
    world,
    dispose() {
      registry.dispose();
      buildings.dispose();
      inventory.dispose();
      world.unbind();
      unbindGrid();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('restores burnt art and clears hail, then round-trips a debug spawn and the shared shadow slots', async () => {
  const context = setup();
  const burnt: EntitySaveRecord = {
    id: 'magician:burnt',
    transform: TRANSFORM,
    skinname: SKIN,
    components: { building: { burnt: true }, lunarhailbuildup: { workleft: 2, buildupcurrent: 0.4 } },
  };
  const shadow: EntitySaveRecord = {
    id: 'pocket:shadow',
    transform: { position: [0, 0, 0], rotationY: 0 },
    components: {
      container: { items: { '4': { prefab: 'bluegem', id: 'gem:magician', components: { stackable: { stack: 2 } } } } },
    },
  };
  try {
    await context.registry.restoreAll({ [ID]: [burnt], [SHADOW_CONTAINER_ID]: [shadow] });
    const [chest] = [...context.prefabs.instances(ID)].filter(inst => inst instanceof MagicianChestInstance);
    expect(chest).toBeDefined();
    const display = prefabDisplay(chest.transform.model)!;
    await display.artLoaded();
    expect(chest.sprite.sprite.value).toMatchObject({
      clip: { name: CONFIG.clips.burnt.name, loop: true },
      skinId: SKIN,
    });
    expect(chest.sprite.sprite.value.facingRotation).toBeUndefined();
    expect(display.resolveFrame().length).toBeGreaterThan(0);
    expect(chest.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'burnt']));
    expect(chest.components.burnable).toBeUndefined();
    expect(chest.components.workable?.GetWorkLeft()).toBe(CONFIG.burntWorkLeft);
    expect(chest.minimap.enabled).toBe(false);
    // magician_chest.lua OnLoad calls onburnt, whose Burnable wrapper removes lunar hail.
    expect(chest.components.lunarhailbuildup).toBeUndefined();
    expect(chest.GetPersistData().building).toEqual({ burnt: true });
    expect(
      collectSceneActions(chest, { components: { inventory: context.inventory }, hasTag: () => false }, false),
    ).not.toContain('RUMMAGE');
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining(['/dst/data/anim/magician_chest.zip', '/dst/data/anim/dynamic/magician_chest_shadow.zip']),
    );
    expect(chest.components.container_proxy?.GetMaster()).toBe(context.shadow().components.container);
    expect(context.shadow().entityId).toBe(shadow.id);
    expect([...context.prefabs.instances(SHADOW_CONTAINER_ID)]).toHaveLength(1);

    context.awake.set(false);
    await vi.waitFor(() => expect(chest.status.value).toBe('asleep'));
    context.awake.set(true);
    await vi.waitFor(() => expect(chest.status.value).toBe('active'));
    await display.artLoaded();
    expect(chest.sprite.sprite.value).toMatchObject({ clip: { name: 'burnt', loop: true }, skinId: SKIN });

    const command = (source: string, save?: () => void) =>
      executeDebugCommand(source, context.inventory, id => context.registry.spawn(id), save);
    expect((await command('c_spawn("magician_chest")')).ok).toBe(true);
    expect((await command('c_give("magician_chest")')).ok).toBe(false);
    const spawned = [...context.prefabs.instances(ID)]
      .filter(inst => inst instanceof MagicianChestInstance)
      .find(inst => inst !== chest)!;
    expect(spawned.components.container_proxy?.GetMaster()).toBe(context.shadow().components.container);
    let json = '';
    expect(
      (
        await command('c_save()', () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: context.registry.exportRecords(),
              inventory: context.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: TRANSFORM,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);

    const entities = deserializeSave(json, SAVE_CATALOG).world.entities;
    expect(entities[ID]).toHaveLength(2);
    const savedBurnt = entities[ID].find(record => record.id === burnt.id);
    expect(savedBurnt).toMatchObject({ ...burnt, components: { building: { burnt: true } } });
    expect(savedBurnt?.components.lunarhailbuildup).toBeUndefined();
    expect(entities[ID].find(record => record.id === spawned.entityId)).toMatchObject({
      transform: { position: spawned.position.toArray() },
      components: { building: {} },
    });
    expect(entities[SHADOW_CONTAINER_ID]).toHaveLength(1);
    expect(entities[SHADOW_CONTAINER_ID][0]).toMatchObject(shadow);

    const restored = setup();
    try {
      await restored.registry.restoreAll({ [ID]: entities[ID], [SHADOW_CONTAINER_ID]: entities[SHADOW_CONTAINER_ID] });
      const copies = [...restored.prefabs.instances(ID)].filter(inst => inst instanceof MagicianChestInstance);
      expect(copies.map(inst => inst.entityId)).toEqual([burnt.id, spawned.entityId]);
      for (const copy of copies) {
        expect(copy.components.container_proxy?.GetMaster()).toBe(restored.shadow().components.container);
      }
      expect(copies[1].position.toArray()).toEqual(spawned.position.toArray());
      expect(copies[1].AnimState.IsCurrentAnimation(CONFIG.clips.closed.name)).toBe(true);
      expect(restored.shadow().components.container.GetItemInSlot(4)?.components.stackable.stacksize).toBe(2);
    } finally {
      restored.dispose();
    }
  } finally {
    context.dispose();
  }
});

it('stays open until the opener is over CONTAINER_AUTOCLOSE_DISTANCE away', async () => {
  const context = setup();
  vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() });
  try {
    const chest = context.prefabs.spawnAs(MagicianChestInstance, ID, POS);
    const worker = testPlayer({ position: POS, inventory: context.inventory, tags: ['shadowmagic'] });
    const master = context.shadow().components.container;
    const walkTo = async (distance: number) => {
      worker.setPosition(POS.x + dstUnitsToWorld(distance), 0, POS.z);
      context.world.playerpositions.set([worker.getPosition().clone()]);
      await Promise.resolve();
    };
    expect(performRummageAction(chest, worker)).toBe(true);
    await walkTo(2.9);
    expect(master.IsOpenedBy(worker)).toBe(true);
    await walkTo(3.1);
    expect(master.IsOpenedBy(worker)).toBe(false);
  } finally {
    context.dispose();
  }
});

type Operation = { target: string; name: string; args: [string, boolean?] };

it('executes the recorded construction and container callbacks, and finishes work through the real components', async () => {
  const context = setup();
  const playSound = vi
    .spyOn(sound, 'PlaySound')
    .mockReturnValue({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() });
  const snapshot: { recordings: { scenario: { name: string }; operations: Operation[] }[] } = JSON.parse(
    await readFile(new URL('../../tools/profile/snapshots/magician_chest.json', import.meta.url), 'utf8'),
  );
  const lua = snapshot.recordings.find(({ scenario }) => scenario.name === 'master')!.operations;
  const expected = lua.filter(({ target, name }) => target === 'AnimState' && /^(Play|Push)Animation$/.test(name));
  const trace: Operation[] = [];
  try {
    const chest = context.prefabs.spawnAs(MagicianChestInstance, ID, POS);
    expect(chest.AnimState.IsCurrentAnimation(expected[0].args[0])).toBe(true);
    for (const name of ['PlayAnimation', 'PushAnimation'] as const) {
      const original = chest.AnimState[name].bind(chest.AnimState);
      vi.spyOn(chest.AnimState, name).mockImplementation((clip, loop) => {
        trace.push({ target: 'AnimState', name, args: [clip, loop] });
        original(clip, loop);
      });
    }
    const master = context.shadow().components.container;
    master.slots[3].setEntity(testItem({ itemId: 'bluegem', count: 2 }));
    const worker = testPlayer({ position: POS, inventory: context.inventory });
    const builder = new Builder(worker, { findEntities: () => [] });
    expect(builder.CanLearn(ID)).toBe(false);
    worker.addTag('shadowmagic');
    expect(builder.CanLearn(ID)).toBe(true);
    builder.dispose();
    chest.PushEvent('onbuilt', undefined);
    expect(performRummageAction(chest, worker)).toBe(true);
    expect(performRummageAction(chest, worker)).toBe(true);
    expect(performRummageAction(chest, worker)).toBe(true);
    expect(master.IsOpenedBy(worker)).toBe(true);
    expect(chest.components.workable?.WorkedBy(worker)).toBe(true);
    expect(master.IsOpenedBy(worker)).toBe(false);

    // The Lua fixture calls the registered callbacks directly. Real container_proxy.lua:134–168 also calls
    // OnClose while handling OnHit's Close(), before the hit animation. The live TS proxy does the same.
    const recordedArgs = expected.slice(1).map(({ name, args: [clip, loop] }) => ({
      target: 'AnimState',
      name,
      args: [clip, loop ?? clip === 'loop'],
    }));
    const close = recordedArgs.findIndex(({ args }) => args[0] === CONFIG.clips.close.name);
    const hit = recordedArgs.findIndex(({ args }) => args[0] === CONFIG.clips.hit.name);
    recordedArgs.splice(hit, 0, ...recordedArgs.slice(close, close + 2));
    expect(trace).toEqual(recordedArgs);
    expect(
      context.onInteraction.mock.calls.map(([change]) => [change.buildId, change.containerId, change.isOpen]),
    ).toEqual(
      [true, false, true, false].map(open => [
        SHADOW_CONTAINER_ID,
        `world:${SHADOW_CONTAINER_ID}:${context.shadow().entityId}`,
        open,
      ]),
    );
    expect(playSound.mock.calls.map(([event]) => event)).toEqual([
      CONFIG.sounds.place,
      CONFIG.sounds.open,
      CONFIG.sounds.void[0],
      CONFIG.sounds.curtain[0],
      CONFIG.sounds.close,
      CONFIG.sounds.open,
      CONFIG.sounds.void[0],
      CONFIG.sounds.curtain[0],
      CONFIG.sounds.close,
    ]);

    chest.components.burnable?.Ignite();
    expect(chest.GetPersistData().building).toEqual({ burnt: true });
    expect(chest.components.workable?.WorkedBy(worker)).toBe(true);
    expect(chest.isRemoved).toBe(true);
    expect(context.collapse).toHaveBeenCalledWith('small', POS, CONFIG.collapseMaterial);
    expect(
      context.dropLoot.mock.calls.flatMap(([items]) => items.map(({ itemId }: { itemId: string }) => itemId)),
    ).toContain('boards');
    expect(master.GetItemInSlot(4)?.components.stackable.stacksize).toBe(2);

    const burning = context.prefabs.spawnAs(MagicianChestInstance, ID, POS);
    burning.components.burnable?.Ignite();
    scheduler.advance(CONFIG.burnable.time - 1);
    expect(burning.hasTag('burnt')).toBe(false);
    scheduler.advance(1);
    expect(burning.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.burnt.name, loop: true });
    expect(burning.GetPersistData().building).toEqual({ burnt: true });
    expect(burning.components.workable?.GetWorkLeft()).toBe(CONFIG.burntWorkLeft);
  } finally {
    context.dispose();
  }
});
