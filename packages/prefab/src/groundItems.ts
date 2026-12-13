import { addComponent } from './components';
import { ArchiveSpriteAssets, type ArchiveSpriteDefinition } from '@dontstarve-web/animation/archiveSprite';
import type { ItemEntity, InventoryItemSpec, InventorySkinSpec } from '@dontstarve-web/inventory';
import { GROUND_TILE_DEFINITIONS, type GroundTileName } from './groundTiles';
import catalog from './groundItems.json' with { type: 'json' };
import type { ItemPrefabWorld } from './groundPrefab';
import type { PrefabWorldContext } from './worldContext';
import { createMemo, createRenderEffect, untrack, type ReadonlySignal } from '@dontstarve-web/signals';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import type { PrefabEntityDefinition } from './prefabInstance';
import { InventoryPhysics, type LootLaunch } from '../../componets/src/inventoryphysics';
import { ShouldEntitySink, SinkEntity } from './ocean_util';
import type { FloaterSize, FloaterSwapData } from '../../componets/src/floater';
import { MakeHauntableLaunch, MakeInventoryFloatable } from './standardcomponents';
import { HAUNT_COOLDOWN_SMALL, HAUNT_TINY } from '../../componets/src/hauntable';
import { bindFloatFx, type FloatEffectDefinition } from './float_fx';
import { TILE_SIZE } from './tile';
import definitions from './definitions.json' with { type: 'json' };
import { configureTurfEntity } from './turfs';

export interface GroundItemAssetDefinition extends ArchiveSpriteDefinition {
  readonly source: string;
  readonly name: string;
  readonly icon: string;
  readonly atlas: string;
  /** The prefab constructor's pickupsound, or tiledefs.lua's value for turf items. */
  readonly pickupSound?: string;
  /** tiledefs.lua's terrain key, independent of the inventory and ground art. */
  readonly groundTile?: GroundTileName;
  /** The source item has the molebait tag and a bait component. */
  readonly moleBait?: boolean;
  /** edible.hungervalue of an ELEMENTAL food. */
  readonly elementalFoodHunger?: number;
  /** inventoryitem:SetSinks(true): the item sinks in the ocean. */
  readonly sinks?: boolean;
  /** MakeInventoryFloatable's arguments; an item without one has no floater. */
  readonly floater?: ItemFloater;
  readonly tags?: readonly string[];
  readonly scale?: number;
  readonly ground?: boolean;
  readonly symbolOverrides: Readonly<Record<string, { archive: string; symbol: string }>>;
  readonly skinArchives: Readonly<Record<string, string>>;
}

/** standardcomponents.lua MakeInventoryFloatable(inst, size, offset, scale, swap_bank, float_index, swap_data). */
export interface ItemFloater {
  readonly size: FloaterSize;
  readonly verticalOffset?: number;
  readonly scale?: number | readonly [number, number, number];
  /** swap_bank: floating, the item is drawn as floating_item's frame `floatIndex` with `symbol` of `build` on swap_spear. */
  readonly bankSwap?: { readonly floatIndex: number; readonly build: string; readonly symbol: string };
}

/**
 * A catalog entry as JSON types it: the tile name is a plain string and the colour a plain array until they are
 * checked against tiledefs and the four channels, and the floater's size and scale until they are checked too.
 */
type GroundItemCatalogEntry = Omit<GroundItemAssetDefinition, 'groundTile' | 'multColour' | 'floater'> & {
  readonly groundTile?: string;
  readonly multColour?: readonly number[];
  readonly floater?: Omit<ItemFloater, 'size' | 'scale'> & {
    readonly size: string;
    readonly scale?: number | readonly number[];
  };
};
const FLOATER_SIZES: readonly string[] = ['small', 'med', 'large'] satisfies readonly FloaterSize[];
function itemFloater(id: string, floater: NonNullable<GroundItemCatalogEntry['floater']>): ItemFloater {
  const { size, scale } = floater;
  if (!FLOATER_SIZES.includes(size)) {
    throw new Error(`${id}: unknown floater size ${size}`);
  }
  if (typeof scale === 'object' && scale.length !== 3) {
    throw new Error(`${id}: floater scale needs three axes`);
  }
  return {
    ...floater,
    size: size as FloaterSize,
    scale: typeof scale === 'object' ? [scale[0]!, scale[1]!, scale[2]!] : scale,
  };
}
const isGroundTileName = (name: string): name is GroundTileName => Object.hasOwn(GROUND_TILE_DEFINITIONS, name);
function groundTileName(id: string, name: string): GroundTileName {
  if (!isGroundTileName(name)) {
    throw new Error(`${id}: unknown groundTile ${name}`);
  }
  return name;
}
function rgba(id: string, colour: readonly number[]): readonly [number, number, number, number] {
  if (colour.length !== 4) {
    throw new Error(`${id}: multColour needs four channels`);
  }
  const [r, g, b, a] = colour;
  return [r, g, b, a];
}
const CATALOG_ITEMS: Readonly<Record<string, GroundItemCatalogEntry>> = catalog.items;
/**
 * definitions.json's equipment rows, which `pnpm extract:lua` writes from a recorded item's schema: its skins and, as
 * `ground`, the art, idle clip, tags and floater its fn declares. Every such row replaces the catalog's ground art.
 */
interface RecordedEquipmentRow {
  readonly skinArchives: Readonly<Record<string, string>>;
  readonly ground?: Pick<GroundItemAssetDefinition, 'animationArchive' | 'buildArchives' | 'bank' | 'animation'> & {
    readonly loop: boolean;
    readonly tags: readonly string[];
    readonly floater: NonNullable<GroundItemCatalogEntry['floater']>;
  };
}
const RECORDED_EQUIPMENT: Readonly<Record<string, RecordedEquipmentRow | undefined>> = definitions.equipment;
export const GROUND_ITEM_DEFINITIONS: Readonly<Record<string, GroundItemAssetDefinition>> = Object.fromEntries(
  Object.entries(CATALOG_ITEMS).map(([id, { groundTile, multColour, floater, ...item }]) => {
    const recorded = RECORDED_EQUIPMENT[id],
      ground = recorded?.ground;
    return [
      id,
      {
        ...item,
        ...(recorded && ground
          ? { ...ground, skinArchives: recorded.skinArchives, floater: itemFloater(id, ground.floater) }
          : floater === undefined
            ? {}
            : { floater: itemFloater(id, floater) }),
        ...(groundTile === undefined ? {} : { groundTile: groundTileName(id, groundTile) }),
        ...(multColour === undefined ? {} : { multColour: rgba(id, multColour) }),
      },
    ];
  }),
);
/** Additional art shares the ground factory without registering inventory/gameplay support. */
export type GroundArtDefinition = Omit<GroundItemAssetDefinition, 'icon' | 'atlas'> & {
  readonly icon?: string;
  readonly atlas?: string;
};
const CATALOG_STATIC_ITEMS: Readonly<
  Record<
    string,
    Omit<GroundArtDefinition, 'multColour' | 'floater'> & {
      readonly multColour?: readonly number[];
      readonly floater?: GroundItemCatalogEntry['floater'];
    }
  >
> = catalog.staticItems;
export const GROUND_ART_DEFINITIONS: Readonly<Record<string, GroundArtDefinition>> = {
  ...GROUND_ITEM_DEFINITIONS,
  ...Object.fromEntries(
    Object.entries(CATALOG_STATIC_ITEMS).map(([id, { multColour, floater, ...art }]) => [
      id,
      {
        ...art,
        ...(multColour === undefined ? {} : { multColour: rgba(id, multColour) }),
        ...(floater === undefined ? {} : { floater: itemFloater(id, floater) }),
      },
    ]),
  ),
};
export const GROUND_ART_SPAWN_IDS = Object.keys(catalog.staticItems);
export const GROUND_ART_VARIANTS: Readonly<Record<string, Readonly<Record<string, Partial<ArchiveSpriteDefinition>>>>> =
  catalog.staticVariants;
export const GROUND_ITEM_DISPLAY_SPECS = Object.fromEntries(
  Object.entries(GROUND_ITEM_DEFINITIONS).map(([id, { name, icon, atlas }]) => [id, { name, icon, atlas }]),
);
export const GROUND_ITEM_SKIN_SPECS: Readonly<Record<string, InventorySkinSpec>> = catalog.skinSpecs;
export const TURF_ITEM_IDS = Object.keys(GROUND_ITEM_DEFINITIONS).filter(
  id => GROUND_ITEM_DEFINITIONS[id].groundTile !== undefined,
);
/** turfs.lua: STACK_SIZE_MEDITEM; no equipped art or source skins. */
export const TURF_ITEM_SPECS: Readonly<Record<string, InventoryItemSpec>> = Object.fromEntries(
  TURF_ITEM_IDS.map(id => [
    id,
    { ...GROUND_ITEM_DISPLAY_SPECS[id], maxStack: 20, configureEntity: configureTurfEntity },
  ]),
);

/** An item prefab: its inst, the art its display draws, and what the prefab adds to the inst once it has loaded. */
export type ItemPrefabDefinition = PrefabEntityDefinition<ItemEntity>;

/**
 * What an item's module adds to the shared ground-item prefab. As the inventory constructs an item from its stack and
 * then configures it, the module's part runs once the inst has its saved stack and the inventory metadata's
 * components; the record it was loaded from, if any, is `inst.saveRecord`.
 */
export interface ItemPrefabParts {
  /** AnimState:SetSymbolLightOverride of the item's own symbols. */
  readonly symbolLightOverrides?: Readonly<Record<string, number>>;
  configure?(inst: ItemEntity): void;
}

/** The archive an item's ground art draws, for its variant. */
export function groundArtArchive(itemId: string, variantName?: string): ArchiveSpriteDefinition & GroundArtDefinition {
  const base = GROUND_ART_DEFINITIONS[itemId];
  const variant = variantName === undefined ? undefined : GROUND_ART_VARIANTS[itemId]?.[variantName];
  if (variantName !== undefined && !variant) {
    throw new Error(`Unknown ground variant: ${itemId}/${variantName}`);
  }
  if (!base) {
    throw new Error(`Unknown ground item: ${itemId}`);
  }
  return { ...base, ...variant } as ArchiveSpriteDefinition & GroundArtDefinition;
}

/**
 * The inst of an inventory item (or of ground art alone) as its prefab's fn makes it: the inventory metadata's
 * components, MakeInventoryPhysics, its ground art's clip, tags, symbols, layer and scale on its own sprite, and the
 * module's own fn. Its display draws the art; a held inst is in limbo and is not drawn.
 */
export function groundItemPrefab(
  itemId: string,
  world: ItemPrefabWorld,
  parts: ItemPrefabParts = {},
): ItemPrefabDefinition {
  const art = GROUND_ART_DEFINITIONS[itemId];
  const inventoryItem = world.isInventoryItem(itemId);
  const materialOptions =
    art.multColour || art.pointFiltering
      ? { multColour: art.multColour, pointFiltering: art.pointFiltering }
      : undefined;
  // Variants drawn from a bank and build of their own (blueprint's rare one), as their prefab's SetBank / SetBuild.
  const bankVariants = Object.values(GROUND_ART_VARIANTS[itemId] ?? {}).filter(variant => variant.bank !== undefined);
  // Floater:SwitchToFloatAnim draws a bank-swapping item from floating_items' floating_item bank.
  const floatingBank = GROUND_ART_DEFINITIONS[itemId]?.floater?.bankSwap ? ['floating_items.zip'] : [];
  return {
    fn: (_position, sprites) => {
      const inst = world.newItem(itemId);
      inst.pickupsound = art.pickupSound;
      inst.sprite.resetPresentation({ name: art.animation, held: !art.loop, billboard: !art.ground });
      if (bankVariants.length || floatingBank.length) {
        inst.AnimState.DeclareAnimationAssets(
          [art.animationArchive, ...bankVariants.map(variant => variant.animationArchive!), ...floatingBank],
          sprites.archives,
        );
        inst.AnimState.SetBank(art.bank);
        inst.AnimState.SetBuild(art.buildArchives[0]!);
      }
      for (const tag of art.tags ?? []) {
        inst.addTag(tag);
      }
      for (const [symbol, override] of Object.entries(art.symbolOverrides)) {
        inst.sprite.setSymbolOverride(symbol, override.archive, override.symbol);
      }
      for (const symbol of art.hiddenSymbols ?? []) {
        inst.sprite.setSymbolHidden(symbol, true);
      }
      if (art.ground) {
        inst.sprite.setGround(3);
        inst.setScale(-1, 1.4, 1);
      } else if (art.scale !== undefined) {
        inst.setScale(art.scale);
      }
      bindItemWorld(inst, world);
      return inst;
    },
    assets: parts.symbolLightOverrides ? { ...art, symbolLightOverrides: parts.symbolLightOverrides } : art,
    assetOptions: { instancedAnimations: 'all' },
    ...(Object.keys(art.skinArchives).length ? { skins: art.skinArchives } : {}),
    ...(materialOptions ? { materialOptions } : {}),
    // Ground art alone is only looked at.
    targetable: inventoryItem,
    onSpawned: inst => {
      if (inventoryItem) {
        world.configureItem(inst);
      } else {
        inst.components.inventoryitem.canbepickedup = false;
      }
      // A variant's own clip and symbols, once the saved variant is known.
      const variant = groundArtArchive(itemId, inst.variant),
        clip = variant.animation;
      if (variant.bank !== art.bank) {
        inst.AnimState.SetBank(variant.bank);
        inst.AnimState.SetBuild(variant.buildArchives[0]!);
      }
      if (clip !== art.animation) {
        if (art.loop) {
          inst.sprite.start(clip);
        } else {
          inst.sprite.holdLastFrame(clip);
        }
      }
      if (variant.symbolOverrides !== art.symbolOverrides) {
        for (const [symbol, override] of Object.entries(variant.symbolOverrides)) {
          inst.sprite.setSymbolOverride(symbol, override.archive, override.symbol);
        }
      }
      parts.configure?.(inst);
    },
  };
}

/** A ground item whose prefab ends with the default MakeHauntableLaunch(inst), as the healing items do. */
export function hauntLaunchItemPrefab(itemId: string, world: ItemPrefabWorld): ItemPrefabDefinition {
  return groundItemPrefab(itemId, world, {
    configure: inst =>
      MakeHauntableLaunch(inst, world.scheduler, {
        cooldown: HAUNT_COOLDOWN_SMALL,
        chance: 1,
        speed: 3,
        value: HAUNT_TINY,
      }),
  });
}

/** An inventory item outside the ground art catalog, drawn as its inventory image. */
export function iconItemPrefab(
  itemId: string,
  icon: { readonly atlas: string; readonly image: string },
  world: ItemPrefabWorld,
): ItemPrefabDefinition {
  return {
    fn: () => {
      const inst = world.newItem(itemId);
      inst.sprite.resetPresentation({ name: '', billboard: true });
      bindItemWorld(inst, world);
      return inst;
    },
    onSpawned: inst => world.configureItem(inst),
    icon,
  };
}

const ITEM_WORLD_SERVICES = new WeakMap<ItemPrefabWorld, Readonly<Partial<PrefabWorldContext>>>();

/** TheWorld as the item prefabs' callbacks reach it: one frozen object per item world, shared by all its items. */
export function itemWorldServices(world: ItemPrefabWorld): Readonly<Partial<PrefabWorldContext>> {
  let services = ITEM_WORLD_SERVICES.get(world);
  if (!services) {
    services = Object.freeze({
      scheduler: world.scheduler,
      componentUpdates: world.componentUpdates,
      map: world.actionMap,
      topology: world.topology,
      isCave: world.isCave,
      worldEvents: world.worldEvents,
      spawnPrefab: world.spawnPrefab,
      reskinEffects: world.reskinEffects,
      fx: world.fx,
      spawnItem: state => world.spawnItem(state),
      restoreItem: record => world.restoreItem(record),
      dropItem: world.dropItem,
      dropLoot: world.dropLoot,
    } satisfies Partial<PrefabWorldContext>);
    ITEM_WORLD_SERVICES.set(world, services);
  }
  return services;
}

type RecordedFloatEffect = Omit<FloatEffectDefinition, 'clip'> & {
  readonly clip: string;
  readonly clips: Readonly<Record<string, { readonly name: string }>>;
};

/** Resolve the ripples' clip names against their respective recorded banks. */
export function recordedFloatEffects(effects: readonly RecordedFloatEffect[]): readonly FloatEffectDefinition[] {
  return effects.map(({ clips, ...effect }) => ({ ...effect, clip: clips[effect.clip]!.name }));
}

/** A recorded item's floating presentation in its schema: the floating_item bank swap and the float effects. */
export interface RecordedFloating {
  readonly floating: {
    readonly bank: string;
    readonly clip: string;
    readonly symbol: string;
    readonly clips: Readonly<Record<string, { readonly name: string }>>;
    readonly effects: readonly RecordedFloatEffect[];
  };
  readonly skins: Readonly<Record<string, string>>;
}

/** The floating art bindItemWorld takes, from a recorded item's schema: each clip named from its bank's clip table. */
export function recordedFloatingArt({
  floating,
  skins,
}: RecordedFloating): NonNullable<Parameters<typeof bindItemWorld>[2]> {
  const { bank, clip, symbol, clips, effects } = floating;
  return {
    floating: { bank, clip: clips[clip].name, symbol },
    skinArchives: skins,
    effects: recordedFloatEffects(effects),
  };
}

/**
 * MakeInventoryPhysics and TheWorld's services every item's callbacks read. A thrown inst lands where its flight ends,
 * and its placement and tile follow it there; off the passable ground it sinks.
 */
export function bindItemWorld(
  inst: ItemEntity,
  world: ItemPrefabWorld,
  floatingArt?: Pick<FloaterSwapData, 'floating' | 'skinArchives'> & {
    effects?: readonly FloatEffectDefinition[];
    floater?: ItemFloater;
  },
): void {
  addComponent(inst, 'inventoryphysics', InventoryPhysics, world.componentUpdates, TILE_SIZE / 4);
  inst.BindWorld(itemWorldServices(world));
  const settle = () => {
    inst.transform.tileTracker.sync();
    inst.MiniMapEntity?.tileTracker.sync();
  };
  inst.ListenForEvent('ondropped', settle);
  inst.ListenForEvent('on_landed', settle);
  // inventoryitem's landing: it polls until the body rests, then sinks off the passable ground.
  const map = world.map;
  // The loose static art floats as its source prefab does, too.
  const definition = GROUND_ART_DEFINITIONS[inst.prefab];
  if (definition?.sinks) {
    inst.components.inventoryitem.SetSinks(true);
  }
  const floatSettings = floatingArt?.floater ?? definition?.floater;
  if (floatSettings) {
    const { size, verticalOffset, scale, bankSwap } = floatSettings;
    const floater = MakeInventoryFloatable(
      inst,
      size,
      verticalOffset,
      scale,
      bankSwap !== undefined,
      bankSwap?.floatIndex,
      // The default anim the swap restores is the item's own ground art.
      bankSwap && {
        sym_build: bankSwap.build,
        sym_name: bankSwap.symbol,
        bank: definition.bank,
        anim: definition.animation,
        skinArchives: floatingArt?.skinArchives,
        floating: floatingArt?.floating,
      },
    );
    floater.BindWorld({
      isOceanAtPoint: point => map?.isOceanAtPoint(point) ?? false,
      SpawnSplash: position => world.fx?.spawn('splash', position),
    });
    bindFloatFx(inst, floater, world.sprites, TILE_SIZE / 4, floatingArt?.effects);
    if (floatingArt?.skinArchives) {
      const skin = createMemo(() => inst.skinId);
      const stop = createRenderEffect(() => {
        skin.get();
        const floating = floater.floating.get();
        // Reading the skin declaration also refreshes the floating symbol when the item is reskinned.
        if (floating) {
          untrack(() => floater.UpdateSwapSymbol());
        }
      });
      inst.onRemove(() => {
        stop();
        skin.dispose();
      });
    }
  }
  inst.components.inventoryitem.BindLandingWorld({
    componentUpdates: world.componentUpdates,
    ShouldEntitySink: (item, sinks) => ShouldEntitySink(item, sinks, map),
    SinkEntity,
  });
  // physics.lua LaunchAt, from whoever throws the inst.
  inst.ListenForEvent('launch', (_inst, launch) => inst.components.inventoryphysics?.Launch(launch as LootLaunch));
  // RemoveFromScene takes the body out of the physics world: a flight caught mid-air ends at once.
  inst.ListenForEvent('enterlimbo', () => inst.components.inventoryphysics?.Stop());
}

/**
 * butterfly.lua / fireflies.lua / lightflier.lua OnDropped: a dropped stack lets its insects go one at a time, each
 * stackable:Get() dropped where the stack lies.
 */
export function dropStackIndividually(inst: ItemEntity, world: Pick<ItemPrefabWorld, 'spawnItem'>): void {
  const stackable = inst.components.stackable;
  while (!inst.isRemoved && stackable.count > 1) {
    const { entityId: _id, ...state } = inst.snapshot(false);
    stackable.count--;
    const item = world.spawnItem({ ...state, count: 1 });
    const { x, y, z } = inst.transform.position;
    item.setPosition(x, y, z);
    item.components.inventoryitem.OnDropped();
  }
}

/**
 * StartUpdatingComponent / StopUpdatingComponent: `update` is visited each frame while `updating` is true, until the
 * inst is removed.
 */
export function bindComponentUpdates(
  inst: ItemEntity,
  updating: ReadonlySignal<boolean>,
  update: (dt: number) => void,
  updates: ComponentUpdates,
): void {
  let stop: (() => void) | undefined;
  const component = { OnUpdate: update };
  const follow = (on: boolean) => {
    if (on && !inst.isRemoved) {
      stop ??= updates.register(component);
    } else {
      stop?.();
      stop = undefined;
    }
  };
  const unfollow = createRenderEffect(() => follow(updating.get()));
  inst.onRemove(() => {
    unfollow();
    follow(false);
  });
}

/** Keep the existing ground material names used by equipment and lighting. */
export class GroundItemAssets extends ArchiveSpriteAssets {
  constructor() {
    super('ground');
  }
}
