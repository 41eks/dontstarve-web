import {
  ItemEntity,
  randomDropLaunch,
  registerItemEntityClass,
  StorageSlot,
  type InventoryItemSpec,
  type InventoryStack,
  type InventoryStore,
  type ItemSlot,
} from '@dontstarve-web/inventory';
import { SpriteState } from '@dontstarve-web/display';
import { createMemo, createRenderEffect, untrack } from '@dontstarve-web/signals';
import * as THREE from 'three';
import { FindValidPositionByFan } from '../../behaviours/src/simutil';
import { BundleMaker } from '../../componets/src/bundlemaker';
import { Container } from '../../componets/src/container';
import { Fuel } from '../../componets/src/fuel';
import { Unwrappable, type UnwrapDoer, type UnwrappableWorld } from '../../componets/src/unwrappable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import {
  BUNDLE_CONFIG as CONFIG,
  type fn_L322C5 as LuaBundle,
  type onburnt as OnBurnt,
  type onextinguish as OnExtinguish,
  type onignite as OnIgnite,
  type OnUnwrapped as OnUnwrappedFn,
  type OnWrapped as OnWrappedFn,
  type UpdateInventoryImage as UpdateInventoryImageFn,
} from './generated/bundle.schema';
import {
  BUNDLEWRAP_CONFIG as WRAP_CONFIG,
  type fn as LuaWrap,
  type OnStartBundling as OnStartBundlingFn,
} from './generated/bundlewrap.schema';
import catalog from './groundItems.json' with { type: 'json' };
import { bindItemWorld, GROUND_ART_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { isIrreplaceable, type BuildingContainer } from './containers';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { HeldEntityRecord } from './saveRecord';
import type { SoundEventPath } from './sound';
import { MakeHauntableLaunchAndIgnite } from './standardcomponents';
import { WORLD_SCALE } from './tile';

export { BUNDLE_CONFIG } from './generated/bundle.schema';
export { BUNDLEWRAP_CONFIG } from './generated/bundlewrap.schema';
export const BUNDLE_ID = CONFIG.prefab;
export const BUNDLEWRAP_ID = WRAP_CONFIG.prefab;

/** containers.lua params.bundle_container: the four slots of the container a bundle wraps. */
export const BUNDLE_CONTAINER_SLOTS = 4;

/** MakeBundle("bundle", 3, ...): three sizes, no variations. */
const NUMSIZES = 3;

/** bundle.lua UpdateInventoryImage's names: every size of the bundle and of each skin, with its atlas. */
const IMAGES: Readonly<Record<string, { readonly icon: string; readonly atlas: string }>> =
  catalog.staticItems.bundle.inventoryImageVariants;

function inventoryImage(name: string): { readonly icon: string; readonly atlas: string } {
  const image = Object.hasOwn(IMAGES, `${name}.tex`) ? IMAGES[`${name}.tex`] : undefined;
  if (!image) {
    throw new Error(`Missing bundle inventory image: ${name}`);
  }
  return image;
}

/** What OnUnwrapped's SpawnPrefab reaches: the ground loot and the unwrap fx. */
export type BundleWorld = Pick<ItemPrefabWorld, 'spawnGroundItem' | 'fx'>;

/** The bundle's inst fields bundle.lua sets: inst.suffix, inst.burnt and the scrapbook / scanner names. */
export class BundleInstance extends ItemEntity {
  suffix?: string;
  burnt?: true;
  scrapbook_anim?: string;
  scrapbook_specialinfo?: typeof CONFIG.scrapbookSpecialInfo;
  SCANNABLE_RECIPENAME?: typeof CONFIG.scannableRecipeName;
  UpdateInventoryImage?: UpdateInventoryImageFn;
  /** SpawnPrefab of OnUnwrapped's loot and fx: the item world fn spawned the bundle into. */
  world!: BundleWorld;
  declare readonly components: ItemEntity['components'] & {
    unwrappable: Unwrappable<ItemEntity, ItemEntity, UnwrapDoer>;
  };
}
registerItemEntityClass(BUNDLE_ID, (...item) => new BundleInstance(...item));

/** The bundlewrap's inst fields: its scrapbook name. */
export class BundleWrapInstance extends ItemEntity {
  scrapbook_specialinfo?: typeof WRAP_CONFIG.scrapbookSpecialInfo;
  declare readonly components: ItemEntity['components'] & { bundlemaker: BundleMaker<ItemEntity>; fuel: Fuel };
}
registerItemEntityClass(BUNDLEWRAP_ID, (...item) => new BundleWrapInstance(...item));

function asBundle(inst: ItemEntity): BundleInstance {
  if (!(inst instanceof BundleInstance)) {
    throw new Error(`Expected the registered bundle item entity, got ${inst.prefab}`);
  }
  return inst;
}

/** doer.SoundEmitter of a doer that has one. */
function doerSound(doer: unknown): PrefabInstance['SoundEmitter'] {
  return doer instanceof PrefabInstance ? doer.SoundEmitter : undefined;
}

/** prefabskin.lua bundle_init_fn's AddSkinSounds: inst.skin_wrap_sound of the skins that have one. */
const SKIN_WRAP_SOUNDS: Readonly<Record<string, SoundEventPath>> = CONFIG.skinWrapSounds;
/** prefabskin.lua bundlewrap_init_fn: the skin build SetSkinData passes on. */
const WRAP_SKIN_BUILDS: Readonly<Record<string, string>> = WRAP_CONFIG.skinBuilds;

function skinWrapSound(inst: ItemEntity): SoundEventPath | undefined {
  const skin = inst.skinId;
  return skin !== undefined && Object.hasOwn(SKIN_WRAP_SOUNDS, skin) ? SKIN_WRAP_SOUNDS[skin] : undefined;
}

/** bundle.lua UpdateInventoryImage: without variations, a bundle of several sizes names its image by its suffix. */
const UpdateInventoryImage: UpdateInventoryImageFn = inst => {
  const suffix = asBundle(inst).suffix ?? '_small';
  const { icon, atlas } = inventoryImage(`${inst.skinId ?? BUNDLE_ID}${suffix}`);
  inst.components.inventoryitem.ChangeImageName(icon, atlas);
};

/** bundle.lua OnWrapped: the size of `num` items picks the clip and image; the doer hears the wrap. */
const OnWrapped: OnWrappedFn = (inst, num, doer) => {
  const bundle = asBundle(inst);
  // numsizes is 3: no "_onesize", and two or three items are medium.
  const suffix = num > 3 ? '_large' : num > 1 ? (NUMSIZES > 2 ? '_medium' : '_large') : '_small';
  bundle.suffix = suffix;
  UpdateInventoryImage(inst);
  const clip = CONFIG.clips[`idle${suffix}`].name;
  inst.AnimState.PlayAnimation(clip);
  bundle.scrapbook_anim = clip;
  doerSound(doer)?.PlaySound(skinWrapSound(inst) ?? CONFIG.wrapSound);
  // The jiggle branch is the gift's (MakeJiggle); the bundle has none.
};

/** SpawnPrefab(prefab) at pos: a ground stack of one, with its ground art. */
function SpawnLoot(world: BundleWorld, prefab: string, pos: THREE.Vector3): ItemEntity | undefined {
  const art = GROUND_ART_DEFINITIONS[prefab];
  return world.spawnGroundItem!({ ...art, icon: art.icon ?? '', itemId: prefab, count: 1 }, pos);
}

/**
 * bundle.lua OnUnwrapped: a burnt bundle leaves ash; otherwise its loot (waxpaper) takes the bundle's moisture where
 * Unwrap put the items, and bundle_unwrap plays there. The doer hears it, and the bundle is removed.
 */
const OnUnwrapped: OnUnwrappedFn = (inst, pos, doer) => {
  const { world } = asBundle(inst);
  if (asBundle(inst).burnt) {
    SpawnLoot(world, CONFIG.burntLoot, pos);
  } else {
    // setupdata.lootfn is nil for the bundle: its loot table.
    // Not ported (Lua 277): inventoryitem:GetMoisture() is not kept, only whether the item is wet: a wet bundle passes
    // a moisture that keeps the loot wet, as any moisture above MOISTURE_WET_THRESHOLD does.
    const iswet = inst.GetIsWet();
    const moisture = iswet ? 100 : 0;
    for (const v of CONFIG.loot) {
      const item = SpawnLoot(world, v, pos);
      if (item !== undefined) {
        // spawnGroundItem places the loot at pos (Physics:Teleport); tossloot is nil, so it is not dropped.
        item.components.inventoryitem.InheritMoisture(moisture, iswet);
        item.PushEvent('unwrappeditem', { bundle: inst, doer });
      }
    }
    world.fx?.spawn(CONFIG.unwrapFx, pos);
  }
  doerSound(doer)?.PlaySound(skinWrapSound(inst) ?? CONFIG.wrapSound);
  inst.remove();
};

/** bundle.lua onburnt: the bundle burns open at once, without a delay. */
const onburnt: OnBurnt = inst => {
  asBundle(inst).burnt = true;
  asBundle(inst).components.unwrappable.Unwrap(undefined, true);
};

const onignite: OnIgnite = inst => {
  asBundle(inst).components.unwrappable.canbeunwrapped = false;
};

const onextinguish: OnExtinguish = inst => {
  asBundle(inst).components.unwrappable.canbeunwrapped = true;
};

/** What Unwrap reaches through the item world: the saved items, their drop at the bundle, and the walkable ground. */
function unwrapWorld(world: ItemPrefabWorld): UnwrappableWorld<ItemEntity> {
  return {
    restoreItem: record => world.restoreItem(record),
    // Physics:Teleport(pos), then inventoryitem:OnDropped(true, .5): thrown in a random direction at half speed.
    dropAt: (item, position) =>
      world.dropItem?.(item, position, randomDropLaunch(item.hasTag('heavy'), Math.random, 0.5)),
    findWalkableOffset: (position, angle, radius, attempts) => {
      const map = world.actionMap;
      // IsAboveGroundAtPoint without allow_water; NoHoles' IsPointNearHole is not modelled.
      const found = FindValidPositionByFan(angle, radius * WORLD_SCALE, attempts, offset =>
        map
          ? map.isAboveGroundAtPoint(
              new THREE.Vector3(position.x + offset.x, position.y + offset.y, position.z + offset.z),
              false,
            )
          : true,
      );
      return found?.offset;
    },
    spawnItem: prefab => world.spawnItem({ itemId: prefab, count: 1 }),
  };
}

/**
 * bundle.lua MakeBundle("bundle", 3, nil, { "waxpaper" }, nil, bundle) fn: idle_large and the bundle_large image until
 * OnWrapped picks a size, unwrappable with its callbacks and peek container, and the item world. Inventoryitem's sinks
 * comes from the ground art, the burnable and haunt from the definition's onSpawned.
 */
function bundleFn(world: ItemPrefabWorld): ReturnType<LuaBundle> {
  if (!world.spawnGroundItem) {
    throw new Error('The bundle requires the item world ground spawner');
  }
  const inst = asBundle(world.newItem(BUNDLE_ID));
  inst.world = world;
  inst.sprite.resetPresentation({ name: CONFIG.clips[CONFIG.idle].name, held: !CONFIG.loop, billboard: true });
  inst.scrapbook_anim = CONFIG.scrapbookAnim;
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // bundle setupdata.common_postinit.
  inst.SCANNABLE_RECIPENAME = CONFIG.scannableRecipeName;
  inst.scrapbook_specialinfo = CONFIG.scrapbookSpecialInfo;
  bindItemWorld(inst, world);
  const { icon, atlas } = inventoryImage(CONFIG.inventoryImage);
  inst.components.inventoryitem.ChangeImageName(icon, atlas);
  const unwrappable = addComponent(
    inst,
    'unwrappable',
    Unwrappable<ItemEntity, ItemEntity, UnwrapDoer>,
    unwrapWorld(world),
  );
  unwrappable.SetOnWrappedFn(OnWrapped);
  unwrappable.SetOnUnwrappedFn(OnUnwrapped);
  unwrappable.SetPeekContainer(CONFIG.peekContainer);
  inst.UpdateInventoryImage = UpdateInventoryImage;
  // prefabskin.lua bundle_init_fn / bundle_clear_fn: a skin change names the image again.
  const skin = createMemo(() => inst.sprite.sprite.get().skinId);
  let skinned = false;
  const stopSkin = createRenderEffect(() => {
    const skinId = skin.get();
    if (skinId !== undefined || skinned) {
      skinned = true;
      untrack(() => UpdateInventoryImage(inst));
    }
  });
  inst.onRemove(() => {
    stopSkin();
    skin.dispose();
  });
  return inst;
}

/** The bundle in the world: its ground art and skins, MakeSmallBurnable's callbacks and MakeHauntableLaunchAndIgnite. */
export function bundlePrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return {
    fn: () => bundleFn(world),
    assets: GROUND_ART_DEFINITIONS[BUNDLE_ID],
    assetOptions: { instancedAnimations: 'all' },
    skins: CONFIG.skins,
    onSpawned(inst) {
      // SetPersistData follows fn: the wrapped items load once the item is configured.
      world.configureItem(inst);
      bindBurnableItem(inst, world, CONFIG.burnable.fxLevel);
      const burnable = asBundle(inst).components.burnable!;
      burnable.SetOnBurntFn(() => onburnt(inst));
      burnable.SetOnIgniteFn(() => onignite(inst));
      burnable.SetOnExtinguishFn(() => onextinguish(inst));
      // Lua 62: MakeHauntableLaunchAndIgnite(inst)
      MakeHauntableLaunchAndIgnite(inst, world.scheduler, CONFIG.haunt);
    },
  };
}

/** bundle.lua OnStartBundling: bundler.lua's StartBundling uses up one wrap. */
const OnStartBundling: OnStartBundlingFn = inst => {
  // stackable:Get():Remove()
  inst.components.stackable.Consume();
};

/**
 * bundle.lua MakeWrap("bundle", "bundle_container", nil, false) fn: the bundlemaker that names bundle_container and
 * bundle, and MED_FUEL. Stackable comes from the shared item spec; prefabskin.lua bundlewrap_init_fn passes the skin's
 * build to SetSkinData.
 */
function bundlewrapFn(world: ItemPrefabWorld): ReturnType<LuaWrap> {
  const inst = world.newItem(BUNDLEWRAP_ID);
  if (!(inst instanceof BundleWrapInstance)) {
    throw new Error('Expected the registered bundlewrap item entity');
  }
  inst.sprite.resetPresentation({
    name: WRAP_CONFIG.clips[WRAP_CONFIG.idle].name,
    held: !WRAP_CONFIG.loop,
    billboard: true,
  });
  inst.pickupsound = WRAP_CONFIG.pickupSound;
  inst.scrapbook_specialinfo = WRAP_CONFIG.scrapbookSpecialInfo;
  bindItemWorld(inst, world);
  const bundlemaker = addComponent(inst, 'bundlemaker', BundleMaker<ItemEntity>);
  bundlemaker.SetBundlingPrefabs(WRAP_CONFIG.bundlingPrefab, WRAP_CONFIG.bundledPrefab);
  bundlemaker.SetOnStartBundlingFn(OnStartBundling);
  // cheapfuel is false: MED_FUEL.
  addComponent(inst, 'fuel', Fuel).fuelvalue = WRAP_CONFIG.fuel;
  const skin = createMemo(() => inst.sprite.sprite.get().skinId);
  const stopSkin = createRenderEffect(() => {
    const skinId = skin.get();
    // SetSkinData(build_name, inst.skin_id): no skin ownership ID is modelled.
    untrack(() =>
      bundlemaker.SetSkinData(
        skinId !== undefined && Object.hasOwn(WRAP_SKIN_BUILDS, skinId) ? WRAP_SKIN_BUILDS[skinId] : undefined,
      ),
    );
  });
  inst.onRemove(() => {
    stopSkin();
    skin.dispose();
  });
  return inst;
}

/** The wrap in the world: its ground art and skins, the burnable and its haunt. */
export function bundlewrapPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return {
    fn: () => bundlewrapFn(world),
    assets: GROUND_ART_DEFINITIONS[BUNDLEWRAP_ID],
    assetOptions: { instancedAnimations: 'all' },
    skins: WRAP_CONFIG.skins,
    onSpawned(inst) {
      world.configureItem(inst);
      bindBurnableItem(inst, world, WRAP_CONFIG.burnable.fxLevel);
      // Lua 385: MakeHauntableLaunchAndIgnite(inst)
      MakeHauntableLaunchAndIgnite(inst, world.scheduler, WRAP_CONFIG.haunt);
    },
  };
}

/** bundle.lua MakeContainer("bundle_container", "ui_bundle_2x2"): the four-slot container a wrap is filled in. */
export const BUNDLE_CONTAINER_ID = 'bundle_container';

/** The bundling container's world: its slots' item spawns and address, and the storage panel it opens. */
export interface BundleContainerWorld {
  inventory: Pick<InventoryStore, 'registerContainer' | 'unregisterContainer'>;
  spawnItem(state: InventoryStack): ItemEntity;
  restoreItem(record: HeldEntityRecord): ItemEntity;
  onContainerInteraction?(change: { buildId: string; containerId?: string; isOpen: boolean; model: THREE.Group }): void;
}

/** The bundling container: a transform with a container and no art. */
export class BundleContainerInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { container: BuildingContainer };
}

/**
 * containers.lua params.bundle_container.itemtestfn: not item:HasAnyTag("irreplaceable", "_container", "bundle",
 * "nobundling"). By item ID: the catalog's irreplaceable items, the items with their own container, and the bundle, whose
 * fn adds the "bundle" tag. No ported item is tagged "nobundling" (only beef_bell and winona_storage_robot are).
 */
function BundleContainerItemTest(spec: InventoryItemSpec, itemId?: string): boolean {
  return (
    itemId === undefined || !(isIrreplaceable(itemId) || spec.containerSlots !== undefined || itemId === BUNDLE_ID)
  );
}

/** The bundling container's address in the inventory, as the storage panel and item moves use it. */
export function bundleContainerId(inst: PrefabInstance): string {
  return `world:${BUNDLE_CONTAINER_ID}:${String(inst.entityId)}`;
}

/** bundle.lua MakeContainer fn: the "bundle" tag, the container's widget setup, and no persistence. */
export function bundleContainerPrefab(world: BundleContainerWorld): PrefabEntityDefinition<BundleContainerInstance> {
  const notify = (inst: PrefabInstance, isOpen: boolean) =>
    world.onContainerInteraction?.({
      buildId: BUNDLE_CONTAINER_ID,
      isOpen,
      model: inst.transform.model,
      containerId: bundleContainerId(inst),
    });
  return {
    alwaysActive: true,
    targetable: false,
    fn() {
      const inst = new BundleContainerInstance(BUNDLE_CONTAINER_ID, new SpriteState({ name: '' }));
      inst.addTag('bundle');
      // Not ported: inst.name = " " is the controller action prompt's blank name; no controller prompt is ported.
      const container = addComponent(
        inst,
        'container',
        Container<InventoryStack, ItemEntity, ItemSlot>,
        () => new StorageSlot(BundleContainerItemTest),
        world.spawnItem,
        world.restoreItem,
      );
      // WidgetSetup("bundle_container"): type "cooker" and four slots.
      container.type = 'cooker';
      container.SetNumSlots(BUNDLE_CONTAINER_SLOTS);
      container.onopenfn = () => notify(inst, true);
      container.onclosefn = () => notify(inst, false);
      inst.persists = false;
      return inst;
    },
    onSpawned(inst) {
      const container = inst.components.container;
      world.inventory.registerContainer(bundleContainerId(inst), container);
      inst.onRemove(() => {
        // Container.OnRemoveEntity = Container.Close; then the engine removes the children, the items in its slots.
        container.Close();
        container.DestroyContents();
        world.inventory.unregisterContainer(bundleContainerId(inst), container);
      });
    },
  };
}
