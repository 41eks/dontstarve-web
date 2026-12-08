import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { SpriteResources } from '../../packages/display/src';
import type { EntitySaveRecord, SavedTransform } from '../../packages/prefab/src/saveRecord';
import { RABBIT_CONFIG as CONFIG } from '../../packages/prefab/src/generated/rabbit.schema';
import { RabbitInstance } from '../../packages/prefab/src/rabbit';
import { createSignal } from '../../packages/signals/src';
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
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };
const home = { name: 'home', x: 4, y: 0, z: -5 };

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
    { cameraHeading: createSignal(0), isWalkable: () => true },
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  return {
    area,
    fetch,
    inventory,
    registry,
    world,
    worldContent,
    async command(text: string, save?: () => void) {
      return executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save);
    },
    rabbit(id?: string) {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(CONFIG.prefab).next().value;
      if (!(inst instanceof RabbitInstance)) {
        throw new Error('Expected rabbit in the shared manager');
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const saved = (id: string): EntitySaveRecord => ({
  id,
  transform,
  components: {
    perishable: { time: CONFIG.perishTime, paused: true },
    health: { health: 20, maxhealth: CONFIG.health },
    knownlocations: { locations: [home] },
  },
});

it('loads a saved rabbit idle in the season build, and only rebuilds it when the woken rabbit sees winter', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    context.worldContent.season.set({ season: 'winter', progress: 0 });
    await context.registry.restoreAll({ [CONFIG.prefab]: [saved('saved:rabbit')] });
    const rabbit = context.rabbit('saved:rabbit');
    const sprite = () => rabbit.sprite.sprite.value;
    expect(rabbit.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(rabbit.components.health.currenthealth).toBe(20);
    expect(rabbit.components.knownlocations.GetLocation('home')).toMatchObject({ x: home.x, y: home.y, z: home.z });
    expect(rabbit.components.perishable.GetPercent()).toBe(1);
    expect(rabbit.stategraph.stateName).toBe('idle');
    expect(sprite().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    // OnEntityWake in winter turns it white at once.
    expect(sprite().source).toMatchObject({ bank: CONFIG.bank, buildArchive: CONFIG.winterBuild });
    expect(rabbit.sounds).toBe(CONFIG.winterSounds);
    await vi.waitFor(() => expect(rabbit.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archive,
          buildArchives: expect.arrayContaining([CONFIG.build, CONFIG.winterBuild]),
          bank: CONFIG.bank,
        }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([`/dst/data/anim/${CONFIG.archive}`, `/dst/data/anim/${CONFIG.winterBuild}`]),
    );

    // Asleep, OnSleep stopped watching iswinter: the season's end leaves the white build until it wakes.
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(rabbit.status.value).toBe('asleep'));
    context.worldContent.season.set({ season: 'spring', progress: 0 });
    context.world.scheduler.advance(1);
    expect(sprite().source).toMatchObject({ buildArchive: CONFIG.winterBuild });
    await context.area.visit(position);
    await vi.waitFor(() => expect(rabbit.status.value).toBe('active'));
    expect(sprite().source).toMatchObject({ bank: CONFIG.bank, buildArchive: CONFIG.build });
    expect(rabbit.sounds).toBe(CONFIG.sounds);
    expect(sprite().clip.name).toBe(CONFIG.clips.idle.name);
    expect(rabbit.components.health.currenthealth).toBe(20);

    // Awake, OnIsWinter waits math.random() * .5 before BecomeWinterRabbit.
    context.worldContent.season.set({ season: 'winter', progress: 0 });
    expect(sprite().source).toMatchObject({ buildArchive: CONFIG.build });
    context.world.scheduler.advance(0.5);
    expect(sprite().source).toMatchObject({ buildArchive: CONFIG.winterBuild });
  } finally {
    context.dispose();
  }
});

it('round-trips a spawned rabbit and a held one through c_save, perishing only while held', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    expect((await context.command('c_spawn("rabbit"); c_give("rabbit")')).ok).toBe(true);
    const rabbit = context.rabbit();
    expect(rabbit.position.toArray()).toEqual(position.toArray());
    expect(rabbit.stategraph.stateName).toBe('idle');
    rabbit.components.health.DoDelta(-5);
    const held = context.inventory.getEntity(inventorySlotAddress(0));
    expect(held).toBeInstanceOf(RabbitInstance);
    if (!(held instanceof RabbitInstance)) {
      throw new Error('Expected a held rabbit from c_give');
    }
    // MakeSmallPerishableCreature: the ground rabbit is paused, the held one starves.
    expect(rabbit.components.perishable.timer.value.status).toBe('paused');
    expect(held.components.perishable.timer.value.status).toBe('perishing');
    held.components.perishable.SetPercent(0.75);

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
    const restoredRabbit = restored.rabbit(rabbit.entityId);
    expect(restoredRabbit.position.toArray()).toEqual(position.toArray());
    expect(restoredRabbit.components.health.currenthealth).toBe(CONFIG.health - 5);
    expect(restoredRabbit.stategraph.stateName).toBe('idle');
    expect(restoredRabbit.sprite.sprite.value.clip.name).toBe(CONFIG.clips.idle.name);
    const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
    expect(restoredHeld).toBeInstanceOf(RabbitInstance);
    expect(restoredHeld?.id).toBe(held.id);
    expect(restoredHeld?.components.perishable.GetPercent()).toBeCloseTo(0.75, 2);
    expect(restoredHeld?.components.perishable.timer.value.status).toBe('perishing');
    expect(restoredRabbit.components.perishable.timer.value.status).toBe('paused');
  } finally {
    restored.dispose();
    context.dispose();
  }
});
