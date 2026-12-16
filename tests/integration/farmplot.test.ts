import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { inventorySlotAddress, type ItemEntity } from '@dontstarve-web/inventory';
import { EventEmitter } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../packages/animation/src/transformRoot';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { FarmPlotInstance, farmPlotRegistration } from '../../packages/prefab/src/farmplot';
import { SLOW_FARMPLOT_CONFIG as CONFIG } from '../../packages/prefab/src/generated/slow_farmplot.schema';
import { PlantNormalInstance, plantNormalRegistration } from '../../packages/prefab/src/plant_normal';
import { SEEDS_GROW_TIME } from '../../packages/prefab/src/seeds';
import { PlaySound } from '../../packages/prefab/src/sound';
import { FireFxHost } from '../../packages/prefab/src/treeFire';
import type { WorldEvents } from '../../packages/prefab/src/worldContext';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { collectSceneActions, collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { registerPrefabFamily } from '../../src/scenePrefabs/registry';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea, useTestTileMap } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };

vi.mock('../../packages/prefab/src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, isPlaying: () => true })),
}));

useTestTileMap(8192);
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const PLOT = 'slow_farmplot';
const position = new THREE.Vector3(4, 0, 8);
const slow = CONFIG.plots.slow_farmplot;

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
  const inventory = createInventoryStore();
  const scheduler = new GameTimeScheduler();
  const area = createTestArea();
  const content = bindTestWorld(scheduler, area.query);
  const fire = FireFxHost.create();
  const itemWorld = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
    {},
    {},
    undefined,
    undefined,
    scheduler,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
  );
  const { prefabs } = itemWorld;
  const registry = new EntityRegistry([], prefabs, () => position);
  const items = {
    spawnItem: (state: { itemId: string; count: number }) => {
      const entity = inventory.entities.create(state);
      inventory.configureItem(entity);
      return entity;
    },
    dropItem: (entity: ItemEntity, point: ReadonlyVector3) => {
      inventory.DropItem(entity, point);
    },
  };
  registerPrefabFamily({ prefabs, registry }, plantNormalRegistration, {
    scheduler,
    fire,
    spawnPrefab: (id, point) => prefabs.spawn(id, point),
    ...items,
  });
  const worldEvents = new EventEmitter<WorldEvents>();
  registerPrefabFamily({ prefabs, registry }, farmPlotRegistration, {
    scheduler,
    fire,
    worldEvents,
    spawnPrefab: (id, point) => prefabs.spawn(id, point),
    restorePrefab: (id, record) => prefabs.restore(id, record),
    ...items,
  });
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  await area.ready;
  await area.visit(position);
  const doer = testPlayer({ inventory, position });
  return {
    inventory,
    scheduler,
    content,
    prefabs,
    registry,
    doer,
    worldEvents,
    command: (text: string) => executeDebugCommand(text, inventory, id => registry.spawn(id)),
    plot(): FarmPlotInstance {
      const [plot] = prefabs.instances(PLOT);
      if (!(plot instanceof FarmPlotInstance)) {
        throw new Error(`Missing ${PLOT}`);
      }
      return plot;
    },
    crops(): PlantNormalInstance[] {
      return [...prefabs.instances('plant_normal')].filter(crop => crop instanceof PlantNormalInstance);
    },
    held(slot: number): ItemEntity {
      return inventory.getEntity(inventorySlotAddress(slot))!;
    },
    async save(): Promise<ReturnType<typeof deserializeSave>> {
      let json = '';
      const result = await executeDebugCommand('c_save()', inventory, undefined, () => {
        json = serializeSave(
          deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
          {
            entities: registry.exportRecords(),
            inventory: inventory.exportSaved(),
            elapsedSeconds: scheduler.now,
            playerTransform: { position: position.toArray(), rotationY: 0 },
          },
          SAVE_CATALOG,
        );
      });
      expect(result.ok).toBe(true);
      return deserializeSave(json, SAVE_CATALOG);
    },
    dispose() {
      registry.dispose();
      inventory.dispose();
      itemWorld.dispose();
      fire.dispose();
      content.unbind();
      area.dispose();
      scheduler.dispose();
    },
  };
}

const act = (
  world: Awaited<ReturnType<typeof setup>>,
  action: string,
  target: FarmPlotInstance | PlantNormalInstance,
  invobject?: ItemEntity,
) => createBufferedAction(action, { doer: world.doer as never, target, invobject }).do();

it('plants seeds in a spawned plot, fertilizes and harvests the grown crop, and round-trips a growing crop', async () => {
  const world = await setup();
  let restored: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    expect((await world.command(`c_spawn("${PLOT}"); c_give("carrot_seeds", 2); c_give("poop")`)).ok).toBe(true);
    const plot = world.plot();
    const grower = plot.components.grower!;
    expect(plot.decor.map(piece => piece.prefab)).toEqual(slow.decor.map(piece => piece.prefab));
    expect(plot.hasTag('fullfertile')).toBe(true);
    expect(plot.sprite.sprite.value.clip.name).toBe(CONFIG.clips.full.name);
    expect(plot.components.inspectable.GetStatus()).toBeUndefined();

    // USEITEM plantable on a fertile plot → PLANT; one crop per crop point, at the plot.
    const seeds = world.held(0);
    expect(seeds.components.plantable?.growtime).toBe(SEEDS_GROW_TIME);
    expect(collectUseItemActions(seeds, world.doer, plot, false)).toContain('PLANT');
    expect(act(world, 'PLANT', plot, seeds)).toBe(true);
    expect(seeds.components.stackable.stacksize).toBe(1);
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/wilson/plant_seeds', expect.anything());
    const [crop] = world.crops();
    expect(world.crops()).toHaveLength(slow.grower.croppoints.length);
    expect(crop.position.distanceTo(plot.position)).toBeCloseTo(0);
    expect(crop.persists).toBe(false);
    expect(plot.hasTag('NOCLICK')).toBe(true);
    expect(plot.hasTag('fullfertile')).toBe(false);
    expect(plot.components.inspectable.GetStatus()).toBe('GROWING');
    expect(crop.components.crop.rate).toBeCloseTo(1 / (SEEDS_GROW_TIME * slow.grower.growrate));
    expect(crop.hasTag('notreadyforharvest')).toBe(true);

    // USEITEM fertilizer on a growing crop → FERTILIZE, which adds poop's fertilizervalue of growth.
    const poop = world.held(1);
    expect(collectUseItemActions(poop, world.doer, crop, false)).toContain('FERTILIZE');
    expect(act(world, 'FERTILIZE', crop, poop)).toBe(true);
    expect(crop.components.crop.growthpercent).toBeCloseTo(300 * crop.components.crop.rate);

    // A growing crop round-trips inside the plot's grower record.
    world.scheduler.advance(60);
    const percent = crop.components.crop.growthpercent;
    const saved = await world.save();
    const [record] = saved.world.entities[PLOT];
    expect(saved.world.entities.plant_normal ?? []).toEqual([]);
    expect(record.components.grower).toMatchObject({
      cycles_left: slow.grower.max_cycles_left,
      crops: [expect.objectContaining({ prefab: 'plant_normal', x: crop.position.x, z: crop.position.z })],
    });
    expect(record.components.grower!.crops[0].components.crop).toEqual({
      prefab: 'carrot',
      percent,
      rate: crop.components.crop.rate,
      matured: false,
    });
    restored = await setup();
    await restored.registry.restoreAll(saved.world.entities);
    const [reloadedCrop] = restored.crops();
    expect(reloadedCrop.components.crop.growthpercent).toBeCloseTo(percent);
    expect(reloadedCrop.components.crop.grower).toBe(restored.plot());
    expect(restored.plot().hasTag('NOCLICK')).toBe(true);
    expect(restored.registry.exportRecords()).toEqual(saved.world.entities);

    // Day growth matures it: readyforharvest, the carrot swapped in, then SCENE crop → HARVEST.
    world.scheduler.advance(SEEDS_GROW_TIME);
    expect(crop.components.crop.matured).toBe(true);
    expect(crop.hasTag('readyforharvest')).toBe(true);
    expect(crop.sprite.sprite.value.appearance.get('archive-symbol:swap_grown')).toMatchObject({
      archive: 'carrot.zip',
      sourceSymbol: 'carrot01',
    });
    expect(collectSceneActions(crop, world.doer, false)).toContain('HARVEST');
    expect(act(world, 'HARVEST', crop)).toBe(true);
    expect(crop.isRemoved).toBe(true);
    expect(world.inventory.Has('carrot', 1)).toBe(true);
    // Emptying the plot spends a fertility cycle and makes it plantable again.
    expect(grower.cycles_left).toBe(slow.grower.max_cycles_left - 1);
    expect(plot.hasTag('NOCLICK')).toBe(false);
    expect(plot.hasTag('fertile')).toBe(true);
  } finally {
    restored?.dispose();
    world.dispose();
  }
});

it('burns a planted plot and its crop into burnt decor and seeds_cooked, and saves the burnt plot', async () => {
  const world = await setup();
  let restored: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    expect((await world.command(`c_spawn("${PLOT}"); c_give("carrot_seeds")`)).ok).toBe(true);
    const plot = world.plot();
    expect(act(world, 'PLANT', plot, world.held(0))).toBe(true);
    const [crop] = world.crops();

    plot.components.burnable!.Ignite();
    world.scheduler.advance(CONFIG.burnfx.burnTime + 1);
    expect(plot.hasTag('burnt')).toBe(true);
    expect(plot.components.grower).toBeUndefined();
    // The fire spreads to the crop, which burns out first: its onburnt leaves seeds_cooked for the unripe crop and
    // RemoveCrop empties the plot, so the plot's own grower:Reset("fire") finds no crop left.
    expect(crop.isRemoved).toBe(true);
    expect(plot.hasTag('NOCLICK')).toBe(false);
    expect(plot.decor.map(piece => piece.prefab)).toEqual(slow.burntDecor.map(piece => piece.prefab));
    expect(plot.components.inspectable.GetStatus()).toBe('BURNT');

    const saved = await world.save();
    const [record] = saved.world.entities[PLOT];
    expect(record.components).toEqual({ burnt: true });
    expect(saved.world.entities.seeds_cooked).toEqual([
      expect.objectContaining({ transform: expect.objectContaining({ position: plot.position.toArray() }) }),
    ]);
    restored = await setup();
    await restored.registry.restoreAll({ [PLOT]: saved.world.entities[PLOT] });
    const reloaded = restored.plot();
    expect(reloaded.hasTag('burnt')).toBe(true);
    expect(reloaded.decor.map(piece => piece.prefab)).toEqual(slow.burntDecor.map(piece => piece.prefab));
    expect(reloaded.components.grower).toBeUndefined();
  } finally {
    restored?.dispose();
    world.dispose();
  }
});

it('spawns a fast plot, a lone plant and a dug fx, and round-trips the plot and the plant', async () => {
  const world = await setup();
  let restored: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    const fast = CONFIG.plots.fast_farmplot;
    expect(
      (await world.command('c_spawn("fast_farmplot"); c_spawn("plant_normal"); c_spawn("plant_dug_small_fx")')).ok,
    ).toBe(true);
    const [plot] = world.prefabs.instances('fast_farmplot');
    expect(plot).toBeInstanceOf(FarmPlotInstance);
    const fastPlot = plot as FarmPlotInstance;
    expect(fastPlot.components.grower!.growrate).toBe(fast.grower.growrate);
    expect(fastPlot.components.grower!.cycles_left).toBe(fast.grower.max_cycles_left);
    expect(fastPlot.decor.map(piece => piece.prefab)).toEqual(fast.decor.map(piece => piece.prefab));
    const [plant] = world.crops();
    // A plant spawned on its own persists and saves itself; it has nothing to grow.
    expect(plant.persists).toBe(true);
    expect(plant.components.crop.grower).toBeUndefined();
    const [fx] = world.prefabs.instances('plant_dug_small_fx');
    expect(fx.persists).toBe(false);
    expect(fx.hasTag('NOCLICK')).toBe(true);

    const saved = await world.save();
    expect(saved.world.entities.plant_dug_small_fx ?? []).toEqual([]);
    expect(saved.world.entities.fast_farmplot[0].components.grower).toEqual({
      crops: [],
      cycles_left: fast.grower.max_cycles_left,
    });
    // crop.lua: rate starts at 1/120.
    expect(saved.world.entities.plant_normal[0].components.crop).toEqual({ percent: 0, rate: 1 / 120, matured: false });
    restored = await setup();
    await restored.registry.restoreAll(saved.world.entities);
    expect(restored.registry.exportRecords()).toEqual(saved.world.entities);
  } finally {
    restored?.dispose();
    world.dispose();
  }
});
