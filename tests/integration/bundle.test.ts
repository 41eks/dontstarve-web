import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { SpriteResources } from '../../packages/display/src';
import { ItemEntity, inventorySlotAddress } from '../../packages/inventory/src';
import {
  BUNDLE_CONFIG as CONFIG,
  BUNDLE_CONTAINER_ID,
  BUNDLEWRAP_CONFIG as WRAP_CONFIG,
  BundleInstance,
  BundleWrapInstance,
  bundleContainerId,
  bundleContainerPrefab,
} from '../../packages/prefab/src/bundle';
import { addComponent, removeComponent } from '../../packages/prefab/src/components';
import { prefabInstance } from '../../packages/prefab/src/prefabInstance';
import { storagePanelDefinition } from '../../packages/prefab/src/containers';
import { hasPlayerInventory } from '../../packages/prefab/src/player_common';
import { STRINGS } from '../../packages/componets/src/stringutil';
import { Talker } from '../../packages/componets/src/talker';
import { performWrapBundleAction } from '../../packages/stategraphs/src/bundle';
import { bindPlayerBundler } from '../../src/playerBundler';
import type { SaveDocument } from '../../src/save/types';
import type { HeldEntityRecord, SavedTransform } from '../../packages/prefab/src/saveRecord';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { createBufferedAction } from '../../packages/stategraphs/src';
import { collectInventoryActions, collectSceneActions } from '../../packages/stategraphs/src/componentactions';
import snapshot from '../../tools/profile/snapshots/bundle.json' with { type: 'json' };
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
/** Two stacks of what the source save's bundle holds. */
const wrapped: HeldEntityRecord[] = [
  { id: 'saved:juice', prefab: 'bananajuice', components: { stackable: { stack: 10 } } },
  { id: 'saved:twigs', prefab: 'twigs', components: { stackable: { stack: 3 } } },
];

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
  const fx = { spawn: vi.fn() };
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
    fx,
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
    fx,
    inventory,
    registry,
    scheduler,
    world,
    async command(text: string, save?: () => void) {
      return executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save);
    },
    get<T extends ItemEntity>(prefab: string, type: new (...args: never[]) => T, id?: string): T {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(prefab).next().value;
      if (!(inst instanceof type)) {
        throw new Error(`Expected a ${prefab} in the shared manager`);
      }
      return inst;
    },
    /** The ground items of `prefab` in the shared manager. */
    ground(prefab: string): ItemEntity[] {
      return [...world.prefabs.instances(prefab)].filter(
        (inst): inst is ItemEntity => inst instanceof ItemEntity && !inst.isRemoved,
      );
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

it('loads a saved skinned bundle with its wrapped items, size art, image and tags, and keeps them across tile sleep', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    await context.registry.restoreAll({
      [CONFIG.prefab]: [
        {
          id: 'saved:bundle',
          transform,
          skinname: 'bundle_kitchen',
          components: { unwrappable: { items: wrapped, origin: '03741E1B78B29575' } },
        },
      ],
    });
    const bundle = context.get(CONFIG.prefab, BundleInstance, 'saved:bundle');
    const sprite = () => bundle.sprite.sprite.value;
    // OnLoad's onwrappedfn(inst, 2): the medium size, its clip and the skin's medium image.
    expect(bundle.suffix).toBe('_medium');
    expect(sprite().clip).toMatchObject({ name: CONFIG.clips.idle_medium.name, loop: false });
    expect(sprite().skinId).toBe('bundle_kitchen');
    expect(bundle.components.inventoryitem.image.value).toMatchObject({ icon: 'bundle_kitchen_medium.tex' });
    expect(CONFIG.tags.every(tag => bundle.hasTag(tag))).toBe(true);
    expect(bundle.components.unwrappable.peekcontainer).toBe(CONFIG.peekContainer);
    expect(bundle.components.burnable?.burntime).toBe(CONFIG.burnable.burnTime);
    const flashpoint = bundle.components.propagator!.flashpoint;
    expect(flashpoint).toBeGreaterThanOrEqual(CONFIG.propagator.flashpoint.low);
    expect(flashpoint).toBeLessThanOrEqual(CONFIG.propagator.flashpoint.low + CONFIG.propagator.flashpoint.span);
    expect(bundle.components.hauntable).toBeDefined();
    expect(bundle.GetPersistData().unwrappable).toEqual({ items: wrapped, origin: '03741E1B78B29575' });
    // Opened with a right click on the ground, or from its slot.
    expect(collectSceneActions(bundle, testPlayer(), true)).toContain('UNWRAP');
    expect(collectSceneActions(bundle, testPlayer(), false)).not.toContain('UNWRAP');
    expect(collectInventoryActions(bundle, testPlayer(), false)).toContain('UNWRAP');
    await vi.waitFor(() => expect(bundle.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([expect.objectContaining({ animationArchive: CONFIG.archive, bank: CONFIG.bank })]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([`/dst/data/anim/${CONFIG.archive}`, `/dst/data/anim/${CONFIG.skins.bundle_kitchen}`]),
    );

    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(bundle.status.value).toBe('asleep'));
    await context.area.visit(position);
    await vi.waitFor(() => expect(bundle.status.value).toBe('active'));
    expect(sprite().clip).toMatchObject({ name: CONFIG.clips.idle_medium.name, loop: false });
    expect(bundle.components.unwrappable.itemdata).toEqual(wrapped);
  } finally {
    context.dispose();
  }
});

it('round-trips a spawned bundle, a wrapped held bundle and a given bundlewrap stack through c_save', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    expect((await context.command('c_spawn("bundle"); c_give("bundle"); c_give("bundlewrap", 25)')).ok).toBe(true);
    const bundle = context.get(CONFIG.prefab, BundleInstance);
    expect(bundle.position.toArray()).toEqual(position.toArray());
    // fn: idle_large and bundle_large until a wrap picks a size; an empty bundle saves no unwrappable.
    expect(bundle.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips[CONFIG.idle].name });
    expect(bundle.components.inventoryitem.image.value).toMatchObject({ icon: `${CONFIG.inventoryImage}.tex` });
    expect(bundle.GetPersistData().unwrappable).toBeUndefined();
    const held = context.inventory.getEntity(inventorySlotAddress(0));
    if (!(held instanceof BundleInstance)) {
      throw new Error('Expected a held bundle');
    }
    // WrapItems of four prefab names: each is spawned for its record and removed again.
    held.components.unwrappable.WrapItems(['twigs', 'cutgrass', 'flint', 'rocks']);
    expect(held.suffix).toBe('_large');
    expect(held.components.inventoryitem.image.value).toMatchObject({ icon: 'bundle_large.tex' });
    // STACK_SIZE_MEDITEM: 25 wraps fill one stack of 20 and start another.
    const wraps = context.inventory.getEntity(inventorySlotAddress(1));
    expect(wraps?.components.stackable.stacksize).toBe(WRAP_CONFIG.stackSize);
    expect(context.inventory.getEntity(inventorySlotAddress(2))?.components.stackable.stacksize).toBe(5);
    expect(wraps?.components.fuel?.fuelvalue).toBe(WRAP_CONFIG.fuel);
    expect(wraps?.components.bundlemaker).toMatchObject({
      bundlingprefab: WRAP_CONFIG.bundlingPrefab,
      bundledprefab: WRAP_CONFIG.bundledPrefab,
    });
    expect(wraps?.pickupsound).toBe(WRAP_CONFIG.pickupSound);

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
    const restoredBundle = restored.get(CONFIG.prefab, BundleInstance, bundle.entityId);
    expect(restoredBundle.position.toArray()).toEqual(position.toArray());
    expect(restoredBundle.components.unwrappable.itemdata).toBeUndefined();
    const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
    if (!(restoredHeld instanceof BundleInstance)) {
      throw new Error('Expected the restored held bundle');
    }
    expect(restoredHeld.components.unwrappable.itemdata?.map(record => record.prefab)).toEqual([
      'twigs',
      'cutgrass',
      'flint',
      'rocks',
    ]);
    expect(restoredHeld.suffix).toBe('_large');
    expect(restoredHeld.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_large.name });
    const restoredWraps = restored.inventory.getEntity(inventorySlotAddress(1));
    expect([restoredWraps?.prefab, restoredWraps?.components.stackable.stacksize]).toEqual([
      WRAP_CONFIG.prefab,
      WRAP_CONFIG.stackSize,
    ]);

    // A bundle cannot wrap another bundle, and holds at most bundle_container's four slots.
    const bundleRecord = (items: unknown) =>
      JSON.stringify({
        ...JSON.parse(json),
        world: {
          ...JSON.parse(json).world,
          entities: { bundle: [{ id: 'bad', transform, components: { unwrappable: { items } } }] },
        },
      });
    expect(() =>
      deserializeSave(bundleRecord([{ id: 'inner', prefab: 'bundle', components: {} }]), SAVE_CATALOG),
    ).toThrow(/a bundle cannot wrap it/);
    expect(() =>
      deserializeSave(
        bundleRecord(Array.from({ length: 5 }, (_, i) => ({ id: `twig${i}`, prefab: 'twigs', components: {} }))),
        SAVE_CATALOG,
      ),
    ).toThrow(/unwrappable\.items/);
  } finally {
    restored.dispose();
    context.dispose();
  }
});

it('unwraps a held bundle through SGwilson dolongaction beside the player, and burns a ground one open to ash', async () => {
  const context = await setup();
  try {
    vi.stubGlobal('window', new EventTarget());
    const { instance } = await createPlayerPrefab('/dst/data/anim', new World(), {
      scheduler: new GameTimeScheduler(),
    });
    const doer = testPlayer({ entity: instance, inventory: context.inventory, position });
    expect((await context.command('c_give("bundle")')).ok).toBe(true);
    const held = context.inventory.getEntity(inventorySlotAddress(0));
    if (!(held instanceof BundleInstance)) {
      throw new Error('Expected a held bundle');
    }
    held.skinId = 'bundle_metal';
    held.components.unwrappable.WrapItems(['twigs', 'flint'], doer);
    const sound = vi.spyOn(instance.SoundEmitter, 'PlaySound');
    expect(instance.sg.pushBufferedAction(createBufferedAction('UNWRAP', { doer, invobject: held }))).toBe(true);
    expect(instance.sg.stateName).toBe('dolongaction');
    for (let i = 0; i < 90 && !held.isRemoved; i++) {
      advancePlayer(instance, 1 / 30);
    }
    expect(held.isRemoved).toBe(true);
    // The held bundle's items are dropped one unit beside its owner; the waxpaper and the fx are where they land.
    const twigs = context.ground('twigs');
    const flint = context.ground('flint');
    expect([twigs.length, flint.length]).toEqual([1, 1]);
    const waxpaper = context.ground('waxpaper');
    expect(waxpaper).toHaveLength(1);
    expect(waxpaper[0].position.distanceTo(position)).toBeLessThanOrEqual(WORLD_SCALE * 1.01);
    expect(context.fx.spawn).toHaveBeenCalledWith(CONFIG.unwrapFx, expect.any(Vector3));
    // bundle_metal's skin_wrap_sound.
    expect(sound).toHaveBeenCalledWith(CONFIG.skinWrapSounds.bundle_metal);

    // A burning bundle cannot be opened; burnt, it unwraps at once into ash and its items, without waxpaper.
    expect((await context.command('c_spawn("bundle")')).ok).toBe(true);
    const bundle = context.get(CONFIG.prefab, BundleInstance);
    bundle.components.unwrappable.WrapItems(['rocks']);
    bundle.components.burnable!.Ignite();
    expect(bundle.hasTag('unwrappable')).toBe(false);
    expect(collectSceneActions(bundle, doer, true)).not.toContain('UNWRAP');
    bundle.components.burnable!.Extinguish();
    expect(bundle.hasTag('unwrappable')).toBe(true);
    bundle.components.burnable!.Ignite();
    // The item burns on its own clock, as an item outside a world scheduler does.
    for (let t = 0; t <= CONFIG.burnable.burnTime + 1 && !bundle.isRemoved; t += 0.5) {
      context.world.componentUpdates.update(0.5);
    }
    expect(bundle.isRemoved).toBe(true);
    expect(context.ground('ash')).toHaveLength(1);
    expect(context.ground('rocks')).toHaveLength(1);
    expect(context.ground('waxpaper')).toHaveLength(1);
    doer.components.inventory.dispose();
  } finally {
    context.dispose();
  }
});

/** A snapshot operation as recorder.lua writes it. */
interface Operation {
  readonly kind: string;
  readonly name: string;
  readonly target: string;
  readonly args: readonly unknown[];
}

it('replays the recorded Lua wrap, unwrap and burn scenarios on the TS bundle', async () => {
  const context = await setup();
  try {
    for (const name of ['master', 'master-burn']) {
      const recording = snapshot.recordings.find(entry => entry.scenario.name === name)!;
      const operations = recording.operations as readonly Operation[];
      // After the constructor: what each step's callbacks did, in the source's order.
      const start = operations.findIndex(op => op.kind === 'write' && op.name === 'OnPreLoad') + 1;
      const expected = operations
        .slice(start)
        .flatMap((op): string[] =>
          op.kind === 'call' &&
          ['PlayAnimation', 'ChangeImageName', 'PlaySound', 'SpawnPrefab', 'Remove'].includes(op.name)
            ? [`${op.name}(${String(op.args[0] ?? '')})`]
            : op.kind === 'write' && ['canbeunwrapped', 'burnt', 'suffix'].includes(op.name)
              ? [`${op.name}=${String(op.args[0])}`]
              : [],
        );

      const doer = testPlayer({ position });
      const doerSound = vi.spyOn(doer.AddSoundEmitter(), 'PlaySound');
      expect((await context.command('c_spawn("bundle")')).ok).toBe(true);
      const bundle = [...context.world.prefabs.instances(CONFIG.prefab)].find(
        (inst): inst is BundleInstance => inst instanceof BundleInstance && !inst.isRemoved,
      )!;
      const actual: string[] = [];
      vi.spyOn(bundle.AnimState, 'PlayAnimation').mockImplementation(clip => {
        actual.push(`PlayAnimation(${clip})`);
      });
      const image = bundle.components.inventoryitem.ChangeImageName.bind(bundle.components.inventoryitem);
      vi.spyOn(bundle.components.inventoryitem, 'ChangeImageName').mockImplementation((icon, atlas) => {
        actual.push(`ChangeImageName(${icon.replace(/\.tex$/, '')})`);
        image(icon, atlas);
      });
      doerSound.mockImplementation(path => {
        actual.push(`PlaySound(${path})`);
      });
      const remove = bundle.remove.bind(bundle);
      vi.spyOn(bundle, 'remove').mockImplementation(() => {
        actual.push('Remove()');
        return remove();
      });
      const spawnGroundItem = context.world.world.spawnGroundItem!;
      vi.spyOn(context.world.world, 'spawnGroundItem').mockImplementation((definition, at, options) => {
        actual.push(`SpawnPrefab(${definition.itemId})`);
        return spawnGroundItem(definition, at, options);
      });
      context.fx.spawn.mockImplementation(prefab => {
        actual.push(`SpawnPrefab(${prefab})`);
      });
      const unwrappable = bundle.components.unwrappable;
      const burnable = bundle.components.burnable!;
      let suffix = bundle.suffix;
      let canbeunwrapped = unwrappable.canbeunwrapped;
      const writes = () => {
        if (bundle.suffix !== suffix) {
          suffix = bundle.suffix;
          actual.push(`suffix=${suffix}`);
        }
        if (unwrappable.canbeunwrapped !== canbeunwrapped) {
          canbeunwrapped = unwrappable.canbeunwrapped;
          actual.push(`canbeunwrapped=${canbeunwrapped}`);
        }
      };
      // recorder.lua writes `suffix` before UpdateInventoryImage runs: the write is noted ahead of the image.
      vi.spyOn(bundle.components.inventoryitem, 'ChangeImageName').mockImplementation((icon, atlas) => {
        writes();
        actual.push(`ChangeImageName(${icon.replace(/\.tex$/, '')})`);
        image(icon, atlas);
      });
      for (const step of recording.scenario.steps as readonly { run: readonly unknown[] }[]) {
        const [component, setter, , ...args] = step.run as [string, string, string, ...unknown[]];
        const withDoer = args.includes('doer') ? doer : undefined;
        if (setter === 'SetOnWrappedFn') {
          unwrappable.onwrappedfn!(bundle, args[0] as number, withDoer);
        } else if (setter === 'SetOnUnwrappedFn') {
          const [x, y, z] = String(args[0]).slice('point:'.length).split(',').map(Number);
          unwrappable.onunwrappedfn!(bundle, new Vector3(x, y, z).multiplyScalar(WORLD_SCALE), withDoer);
        } else if (component === 'burnable' && setter === 'SetOnIgniteFn') {
          burnable.onignite!(bundle);
        } else if (component === 'burnable' && setter === 'SetOnExtinguishFn') {
          burnable.onextinguish!(bundle);
        } else if (component === 'burnable' && setter === 'SetOnBurntFn') {
          // onburnt writes inst.burnt before it calls Unwrap(nil, true). The recording stubs the component call, and
          // the scenario's next step runs OnUnwrapped itself; the real Unwrap is driven by the burn in the test above.
          const unwrap = vi.spyOn(unwrappable, 'Unwrap').mockImplementation(() => {
            actual.push(`burnt=${String(bundle.burnt)}`);
          });
          burnable.onburnt!(bundle);
          expect(unwrap).toHaveBeenCalledWith(undefined, true);
        }
        writes();
      }
      // OnUnwrapped's waxpaper loot is a ground item here; the Lua stub has no inventoryitem, so its Physics branch is
      // not recorded either way.
      expect({ name, actual }).toEqual({ name, actual: expected });
      vi.restoreAllMocks();
    }
  } finally {
    context.dispose();
  }
});

it('bundles with a held bundlewrap through SGwilson: the 2x2 container, the empty refusal, the wrapped bundle and cancelling', async () => {
  const context = await setup();
  const stops: (() => void)[] = [];
  try {
    vi.stubGlobal('window', new EventTarget());
    const scheduler = new GameTimeScheduler();
    const { instance } = await createPlayerPrefab('/dst/data/anim', new World(), { scheduler });
    const doer = testPlayer({ entity: instance, inventory: context.inventory, position });
    const interactions = vi.fn();
    context.world.prefabs.register({
      [BUNDLE_CONTAINER_ID]: bundleContainerPrefab({
        inventory: context.inventory,
        spawnItem: state => {
          const item = context.inventory.entities.create(state);
          context.inventory.configureItem(item);
          return item;
        },
        restoreItem: record => {
          const item = context.inventory.entities.restore(record);
          context.inventory.configureItem(item);
          return item;
        },
        onContainerInteraction: interactions,
      }),
    });
    if (!hasPlayerInventory(instance)) {
      throw new Error('Expected the test player to hold the inventory');
    }
    const bundler = bindPlayerBundler(instance, context.world.prefabs, stop => stops.push(stop));
    const talker = addComponent(instance, 'talker', Talker, scheduler);
    const say = vi.spyOn(talker, 'Say');
    expect((await context.command('c_give("bundlewrap", 2)')).ok).toBe(true);
    expect((await context.command('c_give("twigs", 5)')).ok).toBe(true);
    const wrap = context.inventory.getEntity(inventorySlotAddress(0));
    if (!(wrap instanceof BundleWrapInstance)) {
      throw new Error('Expected a held bundlewrap');
    }
    wrap.skinId = 'bundlewrap_kitchen';
    expect(collectInventoryActions(wrap, doer, true)).toContain('BUNDLE');
    const advance = (seconds: number, until: () => boolean = () => false) => {
      for (let t = 0; t < seconds && !until(); t += 1 / 30) {
        advancePlayer(instance, 1 / 30);
      }
    };
    const startBundling = () => {
      expect(instance.sg.pushBufferedAction(createBufferedAction('BUNDLE', { doer, invobject: wrap }))).toBe(true);
      expect(instance.sg.stateName).toBe('bundle');
      // Frame 9 performs BUNDLE: bundler:StartBundling opens bundle_container and goes on to bundling.
      advance(1, () => instance.sg.stateName === 'bundling');
      expect(instance.sg.stateName).toBe('bundling');
      return bundler.bundlinginst!;
    };

    const container = startBundling();
    expect(container.prefab).toBe(BUNDLE_CONTAINER_ID);
    expect(container.persists).toBe(false);
    expect(container.parent).toBe(instance);
    expect(container.components.container.IsOpenedBy(instance)).toBe(true);
    expect(interactions).toHaveBeenLastCalledWith(
      expect.objectContaining({
        buildId: BUNDLE_CONTAINER_ID,
        isOpen: true,
        containerId: bundleContainerId(container),
      }),
    );
    // OnStartBundling takes one bundlewrap from the stack; the wrap's skin names the bundle's.
    expect(wrap.components.stackable.stacksize).toBe(1);
    expect([bundler.itemprefab, bundler.wrappedprefab, bundler.wrappedskinname]).toEqual([
      'bundlewrap',
      'bundle',
      'bundle_kitchen',
    ]);
    expect(instance.sg.currentAnimation).toBe('wrap_loop');
    expect(storagePanelDefinition(BUNDLE_CONTAINER_ID).button?.action).toBe('WRAPBUNDLE');
    // The panel's button resolves the container from the model it opened with, as performContainerAction does.
    const { model } = interactions.mock.lastCall![0];
    expect([prefabInstance(model), model.visible]).toEqual([container, true]);

    // An empty container refuses the wrap with the character's ACTIONFAIL.WRAPBUNDLE.EMPTY: the test player is Wortox.
    expect(performWrapBundleAction(container, instance)).toBe(true);
    expect(say).toHaveBeenCalledWith(STRINGS.CHARACTERS.WORTOX.ACTIONFAIL.WRAPBUNDLE.EMPTY);
    expect(instance.sg.stateName).toBe('bundling');

    // containers.lua itemtestfn: no bundle and no container in the slots.
    const slot = (index: number) => ({ containerId: bundleContainerId(container), slotKey: String(index) });
    expect(context.inventory.transfer(inventorySlotAddress(1), slot(0), 3)).toBe(true);
    expect(container.components.container.IsEmpty()).toBe(false);
    expect(performWrapBundleAction(container, instance)).toBe(true);
    expect(instance.sg.stateName).toBe('bundle_pst');
    expect(container.components.container.IsOpenedBy(instance)).toBe(false);
    // The 0.7 s timeout wraps the twigs into a bundle_kitchen given to the player, then wrap_pst returns to idle.
    advance(0.8, () => bundler.bundlinginst === undefined);
    expect(container.isRemoved).toBe(true);
    const heldItems = () =>
      Array.from({ length: 15 }, (_, i) => context.inventory.getEntity(inventorySlotAddress(i))).filter(
        (item): item is ItemEntity => item !== null,
      );
    const made = heldItems().find((item): item is BundleInstance => item instanceof BundleInstance);
    expect(made?.skinId).toBe('bundle_kitchen');
    expect(made?.components.inventoryitem.owner).toBe(instance);
    expect(made?.components.unwrappable.itemdata?.map(record => [record.prefab, record.components.stackable])).toEqual([
      ['twigs', { stack: 3 }],
    ]);
    expect(instance.sg.currentAnimation).toBe('wrap_pst');
    advance(1, () => instance.sg.hasStateTag('idle'));
    // idle goes on with what is left of the line said over the bundling.
    expect(instance.sg.stateName).toBe('talk');

    // Leaving bundling any other way stops it: the items and a bundlewrap of the same skin come back.
    const second = startBundling();
    expect(wrap.isRemoved).toBe(true);
    expect(
      context.inventory.transfer(inventorySlotAddress(1), { ...slot(1), containerId: bundleContainerId(second) }, 2),
    ).toBe(true);
    const saved = bundler.OnSave();
    instance.sg.goToState('idle');
    expect(second.isRemoved).toBe(true);
    expect(bundler.itemprefab).toBeUndefined();
    const held = heldItems();
    expect(held.find(item => item.prefab === 'bundlewrap')?.skinId).toBe('bundlewrap_kitchen');
    expect(
      held
        .filter(item => item.prefab === 'twigs')
        .map(item => item.components.stackable.stacksize)
        .sort(),
    ).toEqual([2]);

    // bundler.lua OnSave of the stopped session, through the strict player save, loads into a new bundler.
    expect(saved).toEqual({
      item: 'bundlewrap',
      wrapped: 'bundle',
      wrappedskinname: 'bundle_kitchen',
      bundling: {
        prefab: BUNDLE_CONTAINER_ID,
        data: {
          container: {
            items: { '2': expect.objectContaining({ prefab: 'twigs', components: { stackable: { stack: 2 } } }) },
          },
        },
      },
    });
    const document = structuredClone(initialWorld) as unknown as SaveDocument;
    document.players.local.bundler = saved;
    const loaded = deserializeSave(JSON.stringify(document), SAVE_CATALOG).players.local.bundler!;
    expect(loaded).toEqual(JSON.parse(JSON.stringify(saved)));
    expect(() =>
      deserializeSave(
        JSON.stringify({
          ...document,
          players: { local: { ...document.players.local, bundler: { item: 'bundlewrap', unknown: 1 } } },
        }),
        SAVE_CATALOG,
      ),
    ).toThrow(/players\.local\.bundler/);
    // A reload starts from the saved world: the twigs returned above are the ones the record holds.
    for (const item of heldItems().filter(item => item.prefab === 'twigs')) {
      context.inventory
        .extract(item.components.inventoryitem.slot!.address, item.components.stackable.stacksize, item)
        ?.remove();
    }
    removeComponent(instance, 'bundler');
    const reloaded = bindPlayerBundler(instance, context.world.prefabs, stop => stops.push(stop));
    instance.SetPersistData({ bundler: loaded });
    expect(reloaded.bundlinginst?.components.container.GetItemInSlot(2)?.prefab).toBe('twigs');
    expect(reloaded.bundlinginst?.components.container.IsOpen()).toBe(false);
    // The held session is returned when bundling next starts, as bundler:StartBundling's StopBundling does.
    reloaded.StopBundling();
    expect(reloaded.bundlinginst).toBeUndefined();
  } finally {
    stops.forEach(stop => stop());
    context.dispose();
  }
});
