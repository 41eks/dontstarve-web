import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { smallHash } from '@dontstarve-web/animation/animationAssets';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import {
  CaveBananaBurntInstance,
  CaveBananaStumpInstance,
  CaveBananaTreeInstance,
  caveBananaTreeRegistration,
  CAVE_BANANA_GROW_TIME,
} from '../../packages/prefab/src/cave_banana_tree';
import { PlaySound } from '../../packages/prefab/src/sound';
import { FireFxHost } from '../../packages/prefab/src/treeFire';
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

const position = new THREE.Vector3(4, 0, 8);
const BANANA = smallHash('banana');
const bananaHidden = (inst: CaveBananaTreeInstance | CaveBananaBurntInstance) =>
  inst.AnimState.json.value.hiddenLayers.has(BANANA);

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
  registerPrefabFamily({ prefabs, registry }, caveBananaTreeRegistration, {
    scheduler,
    fire,
    getWatchWorldContent: content.getWatchWorldContent,
    spawnGroundItem: (definition, point, options) => itemWorld.spawnGroundItem(definition, point, options),
    spawnPrefab: (id, point) => prefabs.spawn(id, point),
  });
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  await area.ready;
  await area.visit(position);
  const doer = testPlayer({ inventory, position });
  const one = <T>(prefab: string, type: abstract new (...args: never[]) => T): T => {
    const [inst] = prefabs.instances(prefab);
    if (!(inst instanceof type)) {
      throw new Error(`Missing ${prefab}`);
    }
    return inst;
  };
  return {
    scheduler,
    prefabs,
    registry,
    doer,
    /** Scene frames, letting art load in between, until `done` or a game minute passes. */
    async frames(done: () => boolean): Promise<void> {
      for (let frame = 0; frame < 1800 && !done(); frame++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        itemWorld.update(1 / 30);
      }
      expect(done()).toBe(true);
    },
    command: (text: string) => executeDebugCommand(text, inventory, id => registry.spawn(id)),
    tree: () => one('cave_banana_tree', CaveBananaTreeInstance),
    stump: () => one('cave_banana_stump', CaveBananaStumpInstance),
    burnt: () => one('cave_banana_burnt', CaveBananaBurntInstance),
    /** The ground items, by prefab, that the world would save. */
    ground(): Record<string, number> {
      return Object.fromEntries(
        Object.entries(registry.exportRecords()).map(([prefab, records]) => [prefab, records.length]),
      );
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

it('picks and regrows a spawned tree, chops it to a stump with its banana, digs the stump, and round-trips a picked tree', async () => {
  const world = await setup();
  let restored: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    expect((await world.command('c_spawn("cave_banana_tree")')).ok).toBe(true);
    const tree = world.tree();
    expect(tree.hasTag('plant')).toBe(true);
    expect(tree.hasTag('high_dolongaction')).toBe(true);
    expect(tree.minimap.icon).toBe('cave_banana_tree.png');
    expect(tree.sprite.currentAnimation).toBe('idle_loop');
    const pickable = tree.components.pickable;
    expect(pickable.canBePicked).toBe(true);

    // pickable:SetUp("cave_banana", CAVE_BANANA_GROW_TIME): onpickedfn hides the banana, onregenfn shows it again.
    expect(pickable.pick({ picker: world.doer, giveItem: () => true })).toBe(true);
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/wilson/pickup_reeds', expect.anything());
    // An undrawn sprite finishes the pick clip at once and returns to the pushed idle loop.
    expect(tree.sprite.currentAnimation).toBe('idle_loop');
    expect(bananaHidden(tree)).toBe(true);
    expect(pickable.canBePicked).toBe(false);

    // c_save keeps the picked tree's regrow task; the reloaded tree regrows on time.
    world.scheduler.advance(CAVE_BANANA_GROW_TIME / 2);
    const saved = await world.save();
    const [record] = saved.world.entities.cave_banana_tree;
    expect(record.components.pickable).toMatchObject({ picked: true });
    expect(record.components.pickable!.regrowSeconds).toBeCloseTo(CAVE_BANANA_GROW_TIME / 2);
    restored = await setup();
    await restored.registry.restoreAll({ cave_banana_tree: saved.world.entities.cave_banana_tree });
    const reloaded = restored.tree();
    expect(reloaded.components.pickable.canBePicked).toBe(false);
    restored.scheduler.advance(CAVE_BANANA_GROW_TIME / 2 + 1);
    expect(reloaded.components.pickable.canBePicked).toBe(true);

    world.scheduler.advance(CAVE_BANANA_GROW_TIME / 2 + 1);
    expect(pickable.canBePicked).toBe(true);
    expect(tree.sprite.currentAnimation).toBe('idle_loop');
    expect(bananaHidden(tree)).toBe(false);

    // workable CHOP, 3 work: tree_chop on each hit, tree_chopped on the last drops log, two twigs and the ripe banana,
    // then falls and is replaced by the stump.
    const workable = tree.components.workable;
    expect(workable.GetWorkAction()).toBe('CHOP');
    workable.WorkedBy(world.doer, 2);
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/wilson/use_axe_tree', expect.anything());
    workable.WorkedBy(world.doer, 1);
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/forest/treefall', expect.anything());
    expect(world.ground()).toMatchObject({ log: 1, twigs: 2, cave_banana: 1 });
    expect(tree.components.workable.CanBeWorked()).toBe(false);
    expect(tree.components.pickable.canInteractWith).toBe(false);
    // The fall clip's animover runs setupstump; a drawn tree waits for the display to finish it.
    await world.frames(() => tree.isRemoved);
    const stump = world.stump();
    expect(stump.position.distanceTo(tree.position)).toBeCloseTo(0);
    expect(stump.hasTag('stump')).toBe(true);
    expect(stump.nameoverride).toBe('cave_banana_tree');
    expect(stump.minimap.icon).toBe('cave_banana_tree_stump.png');

    // workable DIG, 1 work: stump_dug drops another log.
    expect(stump.components.workable.GetWorkAction()).toBe('DIG');
    stump.components.workable.WorkedBy(world.doer, 1);
    expect(stump.isRemoved).toBe(true);
    expect(world.ground()).toMatchObject({ log: 2 });
  } finally {
    restored?.dispose();
    world.dispose();
  }
});

it('burns a picked tree into a burnt tree without a banana, chops it for charcoal, and reloads a tree saved burning', async () => {
  const world = await setup();
  let restored: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    expect((await world.command('c_spawn("cave_banana_tree")')).ok).toBe(true);
    const tree = world.tree();
    expect(tree.components.pickable.pick({ picker: world.doer, giveItem: () => true })).toBe(true);

    // tree_startburn stops interaction; tree_onsave writes burnt and no_banana while it burns.
    tree.components.burnable.Ignite();
    expect(tree.components.pickable.canInteractWith).toBe(false);
    expect(tree.persists).toBe(true);
    const saved = await world.save();
    const [record] = saved.world.entities.cave_banana_tree;
    expect(record.components).toMatchObject({ burnt: true, no_banana: true });

    // MakeMediumBurnable's 20 s: tree_burnt replaces the tree with a burnt tree that remembers the missing banana.
    world.scheduler.advance(21);
    expect(tree.isRemoved).toBe(true);
    const burnt = world.burnt();
    expect(burnt.no_banana).toBe(true);
    expect(bananaHidden(burnt)).toBe(true);
    expect(burnt.nameoverride).toBe('cave_banana_tree');
    expect(burnt.minimap.icon).toBe('cave_banana_tree_burnt.png');
    const burntSave = await world.save();
    expect(burntSave.world.entities.cave_banana_burnt[0].components).toEqual({ no_banana: true });

    // workable CHOP, 1 work: burnt_chopped drops charcoal, stops saving the tree and removes it after 50 frames.
    burnt.components.workable.WorkedBy(world.doer, 1);
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/forest/treeCrumble', expect.anything());
    expect(burnt.persists).toBe(false);
    expect(world.ground()).toMatchObject({ charcoal: 1 });
    world.scheduler.advance(50 / 30);
    expect(burnt.isRemoved).toBe(true);

    // tree_onload of the tree saved while burning: it burns out at once into a burnt tree without a banana.
    restored = await setup();
    await restored.registry.restoreAll({ cave_banana_tree: saved.world.entities.cave_banana_tree });
    expect([...restored.prefabs.instances('cave_banana_tree')]).toHaveLength(0);
    expect(restored.burnt().no_banana).toBe(true);
    expect(bananaHidden(restored.burnt())).toBe(true);
  } finally {
    restored?.dispose();
    world.dispose();
  }
});
