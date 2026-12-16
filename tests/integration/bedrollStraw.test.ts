import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { SpriteResources } from '../../packages/display/src';
import { ItemEntity, inventorySlotAddress } from '../../packages/inventory/src';
import { BEDROLL_STRAW_CONFIG as CONFIG } from '../../packages/prefab/src/bedroll';
import type { SavedTransform } from '../../packages/prefab/src/saveRecord';
import { clockstate } from '../../packages/signals/src';
import { createBufferedAction } from '../../packages/stategraphs/src';
import { collectInventoryActions } from '../../packages/stategraphs/src/componentactions';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { advancePlayer, createPlayerPrefab } from '../fixtures/playerVisual';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };

async function setup() {
  const unbind = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const inventory = createPickupInventory();
  const scheduler = new GameTimeScheduler();
  const worldContent = bindTestWorld(scheduler, area.query);
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
    scheduler,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
    undefined,
    undefined,
    worldContent.getWatchWorldContent,
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  return {
    area,
    fetch,
    inventory,
    registry,
    world,
    async command(text: string, save?: () => void) {
      return executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save);
    },
    bedroll(id?: string) {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(CONFIG.prefab).next().value;
      if (!(inst instanceof ItemEntity)) {
        throw new Error('Expected a straw bedroll in the shared manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      world.dispose();
      inventory.dispose();
      worldContent.unbind();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  clockstate.set({ phase: 'day', timeinphase: 0 });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads a saved straw bedroll stack with its art, components and haunt, and keeps it across tile sleep', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    await context.registry.restoreAll({
      [CONFIG.prefab]: [{ id: 'saved:bedroll', transform, components: { stackable: { stack: 3 } } }],
    });
    const bedroll = context.bedroll('saved:bedroll');
    const sprite = () => bedroll.sprite.sprite.value;
    expect(sprite().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: CONFIG.loop });
    expect(bedroll.components.stackable.stacksize).toBe(3);
    expect(bedroll.components.fuel?.fuelvalue).toBe(CONFIG.fuel);
    expect(bedroll.components.burnable?.burntime).toBe(CONFIG.burnable.burnTime);
    expect(bedroll.components.sleepingbag).toMatchObject({
      health_tick: CONFIG.sleepingbag.healthTick,
      sanity_tick: CONFIG.sleepingbag.sanityTick,
    });
    expect(bedroll.components.hauntable).toBeDefined();
    expect(bedroll.onuse).toBeTypeOf('function');
    // The straw roll is used from the inventory: lying on it is its inventory action.
    expect(collectInventoryActions(bedroll, testPlayer(), false)).toContain('SLEEPIN');
    await vi.waitFor(() => expect(bedroll.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([expect.objectContaining({ animationArchive: CONFIG.archive, bank: CONFIG.bank })]),
    );
    expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);

    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(bedroll.status.value).toBe('asleep'));
    await context.area.visit(position);
    await vi.waitFor(() => expect(bedroll.status.value).toBe('active'));
    expect(sprite().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: CONFIG.loop });
    expect(bedroll.components.stackable.stacksize).toBe(3);
  } finally {
    context.dispose();
  }
});

it('round-trips a spawned and a given straw bedroll stack through c_save', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    expect((await context.command('c_spawn("bedroll_straw"); c_give("bedroll_straw", 12)')).ok).toBe(true);
    const bedroll = context.bedroll();
    expect(bedroll.position.toArray()).toEqual(position.toArray());
    bedroll.components.stackable.stacksize = 4;
    // STACK_SIZE_LARGEITEM: twelve given fill one stack of ten and start another.
    const held = context.inventory.getEntity(inventorySlotAddress(0));
    expect(held?.components.stackable.stacksize).toBe(CONFIG.stackSize);
    expect(context.inventory.getEntity(inventorySlotAddress(1))?.components.stackable.stacksize).toBe(2);

    let json = '';
    expect(
      (
        await context.command('c_save()', () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: context.registry.exportRecords(),
              inventory: context.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: transform,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const save = deserializeSave(json, SAVE_CATALOG);
    await restored.registry.restoreAll(save.world.entities);
    loadSavedInventory(restored.inventory, save, SAVE_CATALOG.recipes);
    const restoredBedroll = restored.bedroll(bedroll.entityId);
    expect(restoredBedroll.prefab).toBe(CONFIG.prefab);
    expect(restoredBedroll.position.toArray()).toEqual(position.toArray());
    expect(restoredBedroll.components.stackable.stacksize).toBe(4);
    expect(restoredBedroll.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle.name });
    const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
    expect([restoredHeld?.prefab, restoredHeld?.components.stackable.stacksize]).toEqual([
      CONFIG.prefab,
      CONFIG.stackSize,
    ]);
    expect(restoredHeld?.components.sleepingbag?.sanity_tick).toBe(CONFIG.sleepingbag.sanityTick);
  } finally {
    restored.dispose();
    context.dispose();
  }
});

it('sleeps the player on a held straw bedroll through SGwilson bedroll, using one off the stack on waking', async () => {
  const context = await setup();
  try {
    vi.stubGlobal('window', new EventTarget());
    expect((await context.command('c_give("bedroll_straw", 3)')).ok).toBe(true);
    const bedroll = context.inventory.getEntity(inventorySlotAddress(0));
    if (!(bedroll instanceof ItemEntity)) {
      throw new Error('Expected a held straw bedroll');
    }
    const scheduler = new GameTimeScheduler();
    const { instance } = await createPlayerPrefab('/dst/data/anim', new World(), { scheduler });
    const doer = testPlayer({ entity: instance });
    const overrides = vi.spyOn(instance.AnimState, 'OverrideSymbol');
    const sound = vi.spyOn(instance.SoundEmitter, 'PlaySound');
    const sleeper = instance.components.sleepingbaguser!;
    const frames = (count: number) => {
      for (let i = 0; i < count; i++) {
        advancePlayer(instance, 1 / 30);
      }
    };
    // The clips SGwilson starts on the AnimState, in order, each with its loop flag.
    const played = vi.spyOn(instance.AnimState, 'PlayAnimation');
    const clips = () => played.mock.calls.splice(0).map(([name, loop]) => ({ name, loop: !!loop }));
    const sleepIn = () => instance.sg.pushBufferedAction(createBufferedAction('SLEEPIN', { doer, invobject: bedroll }));

    // By day the bedroll state refuses at once and keeps the roll.
    expect(sleepIn()).toBe(true);
    frames(1);
    expect(instance.sg.stateName).not.toBe('bedroll');
    expect(bedroll.components.stackable.stacksize).toBe(3);

    clockstate.set({ phase: 'night', timeinphase: 0 });
    clips();
    expect(sleepIn()).toBe(true);
    // The SLEEPIN handler's invobject:onuse dresses the sleeper in the straw roll before it lies down.
    expect(overrides).toHaveBeenCalledWith(
      CONFIG.sleeperSymbol.symbol,
      `${CONFIG.sleeperSymbol.build}.zip`,
      CONFIG.sleeperSymbol.sourceSymbol,
    );
    expect(instance.sg.stateName).toBe('bedroll');
    expect(instance.sg.hasStateTag('busy')).toBe(true);
    expect(clips()).toEqual([{ name: 'action_uniqueitem_pre', loop: false }]);
    // TimeEvent(20 * FRAMES): the roll is spread out.
    frames(21);
    expect(sound).toHaveBeenCalledWith('dontstarve/wilson/use_bedroll');
    // animqueueover at night with the action still buffered: the action puts the bag to sleep in place.
    frames(120);
    expect(instance.sg.stateName).toBe('bedroll');
    expect(instance.sg.hasStateTag('sleeping')).toBe(true);
    expect(instance.sg.hasStateTag('busy')).toBe(false);
    expect(sleeper.bed).toBe(bedroll.components.sleepingbag);
    expect(bedroll.hasTag('hassleeper')).toBe(true);
    // PushAnimation("bedroll", false) followed the pre; the sleep loop replaces the queue once it is over.
    // (A looping clip starts again each time round.)
    expect(new Set(clips().map(clip => JSON.stringify(clip)))).toEqual(
      new Set(
        [
          { name: 'bedroll', loop: false },
          { name: 'bedroll_sleep_loop', loop: true },
        ].map(clip => JSON.stringify(clip)),
      ),
    );

    // Day wakes the bag; onwake uses up one roll of the stack and the sleeper gets up off it.
    clockstate.set({ phase: 'day', timeinphase: 0 });
    sleeper.bed?.DoWakeUp();
    frames(1);
    expect(instance.sg.stateName).toBe('wakeup');
    expect(clips()).toEqual([{ name: 'bedroll_wakeup', loop: false }]);
    expect(bedroll.components.stackable.stacksize).toBe(2);
    expect([sleeper.bed, bedroll.hasTag('hassleeper')]).toEqual([undefined, false]);
    frames(60);
    expect(instance.sg.stateName).toBe('idle');
    doer.components.inventory.dispose();
  } finally {
    context.dispose();
  }
});
