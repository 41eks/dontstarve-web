import { addComponent } from './components';
import { ArchiveSpriteAssets, type ArchiveSpriteDefinition } from '@dontstarve-web/animation/archiveSprite';
import type { ItemEntity, InventoryItemSpec, InventorySkinSpec } from '@dontstarve-web/inventory';
import { GROUND_TILE_DEFINITIONS, type GroundTileName } from './groundTiles';
import catalog from './groundItems.json' with { type: 'json' };
import type { ItemPrefabWorld } from './groundPrefab';
import type { PrefabWorldContext } from './worldContext';
import { createMemo, createRenderEffect, untrack } from '@dontstarve-web/signals';
import type { PrefabEntityDefinition } from './prefabInstance';
import { InventoryPhysics } from '../../componets/src/inventoryphysics';
import { ShouldEntitySink, SinkEntity } from './ocean_util';
import type { FloaterSize, FloaterSwapData } from '../../componets/src/floater';
import { MakeHauntableLaunch, MakeInventoryFloatable } from './standardcomponents';
import { bindFloatFx, type FloatEffectDefinition } from './float_fx';
import { TILE_SIZE } from './tile';
import definitions from './definitions.json' with { type: 'json' };
import { configureTurfEntity } from './turfs';

export interface GroundItemAssetDefinition extends ArchiveSpriteDefinition {
  readonly source: string;
  readonly name: string;
  readonly icon: string;
  readonly atlas: string;
  /** inst.inv_image_bg: the image the icon is drawn over. */
  readonly imageBackground?: { readonly icon: string; readonly atlas: string };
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
    readonly floater?: GroundItemCatalogEntry['floater'];
    readonly sinks?: boolean;
  };
}
const RECORDED_EQUIPMENT: Readonly<Record<string, RecordedEquipmentRow | undefined>> = definitions.equipment;
const CATALOG_ITEM_DEFINITIONS: Readonly<Record<string, GroundItemAssetDefinition>> = Object.fromEntries(
  Object.entries(CATALOG_ITEMS).map(([id, { groundTile, multColour, floater: catalogFloater, ...item }]) => {
    const { ground, skinArchives } = RECORDED_EQUIPMENT[id] ?? {};
    const { floater, ...art } = ground ?? { floater: catalogFloater };
    return [
      id,
      {
        ...item,
        ...(ground && skinArchives ? { ...art, skinArchives } : {}),
        ...(floater === undefined ? {} : { floater: itemFloater(id, floater) }),
        ...(groundTile === undefined ? {} : { groundTile: groundTileName(id, groundTile) }),
        ...(multColour === undefined ? {} : { multColour: rgba(id, multColour) }),
      },
    ];
  }),
);
const PREPARED_FOOD_SOURCE = 'databundles/scripts_unpacked/scripts/prefabs/preparedfoods.lua';
/**
 * preparedfoods.lua fn for spicedfoods.lua's foods: each prepared food on plate_food's plate under the spice's garnish
 * (Lua 49-66), named after both (35-37), with the spice's image over the food's (56-57, 134) and the floater of
 * spicedfoods.lua 42.
 */
const SPICED_FOOD_DEFINITIONS: Readonly<Record<string, GroundItemAssetDefinition>> = Object.fromEntries(
  Object.entries(CATALOG_ITEM_DEFINITIONS)
    .filter(([, { source }]) => source === PREPARED_FOOD_SOURCE)
    .flatMap(([basename, food]) =>
      Object.entries(catalog.spices).map(([spicename, spice]): [string, GroundItemAssetDefinition] => {
        const swap_food = food.symbolOverrides.swap_food!;
        return [
          `${basename}_${spicename}`,
          {
            ...food,
            name: spice.foodName.replace('{food}', food.name),
            icon: spice.icon,
            atlas: spice.atlas,
            imageBackground: { icon: food.icon, atlas: food.atlas },
            animationArchive: 'plate_food.zip',
            buildArchives: ['plate_food.zip', 'spices.zip', swap_food.archive],
            bank: 'plate_food',
            symbolOverrides: { swap_garnish: { archive: 'spices.zip', symbol: spicename }, swap_food },
            floater: { size: 'med', scale: [0.85, 0.7, 0.85] },
          },
        ];
      }),
    ),
);
export const GROUND_ITEM_DEFINITIONS: Readonly<Record<string, GroundItemAssetDefinition>> = {
  ...CATALOG_ITEM_DEFINITIONS,
  ...SPICED_FOOD_DEFINITIONS,
};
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
  Object.entries(GROUND_ITEM_DEFINITIONS).map(([id, { name, icon, atlas, imageBackground }]) => [
    id,
    { name, icon, atlas, ...(imageBackground && { imageBackground }) },
  ]),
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
  /** The floater and ripples of the item's own schema, in place of the ground art catalog's. */
  readonly floating?: Parameters<typeof bindItemWorld>[2];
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
 * components, inventory flight and landing, the ground art's clip, tags, symbols, layer and scale, and the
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
        // deck_of_cards.lua: AnimState:SetScale(-1, 1.4) on the art laid on the ground.
        inst.AnimState.SetScale(-1, 1.4);
      } else if (art.scale !== undefined) {
        inst.setScale(art.scale);
      }
      bindItemWorld(inst, world, parts.floating);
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
    configure: inst => MakeHauntableLaunch(inst),
  });
}

/** An inventory item outside the ground art catalog: on the ground it is a transform only, drawn and clicked as nothing. */
export function noArtItemPrefab(itemId: string, world: ItemPrefabWorld): ItemPrefabDefinition {
  return {
    fn: () => {
      const inst = world.newItem(itemId);
      bindItemWorld(inst, world);
      return inst;
    },
    onSpawned: inst => world.configureItem(inst),
  };
}

/**
 * An item whose module ports its prefab's fn: the shared art, drop and inventory parts, then what `construct` adds to
 * the inst, before its saved state loads. `configure` runs once it has loaded, as ItemPrefabParts.configure does.
 */
export function constructedItemPrefab(
  itemId: string,
  world: ItemPrefabWorld,
  construct: (inst: ItemEntity) => void,
  configure?: (inst: ItemEntity) => void,
): ItemPrefabDefinition {
  const definition = Object.hasOwn(GROUND_ART_DEFINITIONS, itemId)
    ? groundItemPrefab(itemId, world)
    : noArtItemPrefab(itemId, world);
  return {
    ...definition,
    fn: (position, sprites) => {
      const inst = definition.fn(position, sprites);
      construct(inst);
      return inst;
    },
    onSpawned: inst => {
      definition.onSpawned?.(inst);
      configure?.(inst);
    },
  };
}

const ITEM_WORLD_SERVICES = new WeakMap<ItemPrefabWorld, Readonly<Partial<PrefabWorldContext>>>();

/** TheWorld as the item prefabs' callbacks reach it: one frozen object per item world, shared by all its items. */
export function itemWorldServices(world: ItemPrefabWorld): Readonly<Partial<PrefabWorldContext>> {
  let services = ITEM_WORLD_SERVICES.get(world);
  if (!services) {
    services = Object.freeze({
      map: world.actionMap,
      topology: world.topology,
      shard: world.shard,
      physics: world.physics,
      reskinEffects: world.reskinEffects,
      fire: world.fire,
      restoreItem: record => world.restoreItem(record),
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
 * InventoryPhysics and TheWorld's services for ground items. A thrown inst lands where its flight ends,
 * and its placement and tile follow it there. Off the passable ground it sinks.
 */
export function bindItemWorld(
  inst: ItemEntity,
  world: ItemPrefabWorld,
  floatingArt?: Pick<FloaterSwapData, 'floating' | 'skinArchives'> & {
    effects?: Parameters<typeof bindFloatFx>[4];
    floater?: ItemFloater;
  },
): void {
  addComponent(inst, 'inventoryphysics', InventoryPhysics, TILE_SIZE / 4);
  inst.BindWorld(itemWorldServices(world));
  const settle = () => {
    inst.transform.tileTracker.sync();
    inst.MiniMapEntity?.tileTracker.sync();
  };
  inst.ListenForEvent('ondropped', settle);
  inst.ListenForEvent('on_landed', settle);
  // inventoryitem's landing: it polls until the body rests, then sinks off the passable ground.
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
    ShouldEntitySink,
    SinkEntity,
  });
  // RemoveFromScene takes the body out of the physics world: a flight caught mid-air ends at once.
  inst.ListenForEvent('enterlimbo', () => inst.components.inventoryphysics?.Stop());
}

/**
 * butterfly.lua / fireflies.lua / lightflier.lua OnDropped: a dropped stack lets its insects go one at a time, each
 * stackable:Get() dropped where the stack lies.
 */
export function dropStackIndividually(inst: ItemEntity): void {
  const stackable = inst.components.stackable;
  while (!inst.isRemoved && stackable.IsStack()) {
    const item = stackable.Get();
    const { x, y, z } = inst.transform.position;
    item.setPosition(x, y, z);
    item.components.inventoryitem.OnDropped();
  }
}

/** Keep the existing ground material names used by equipment and lighting. */
export class GroundItemAssets extends ArchiveSpriteAssets {
  constructor() {
    super('ground');
  }
}
