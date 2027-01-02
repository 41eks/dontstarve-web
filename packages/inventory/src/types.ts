export type EquipmentKind = 'hand' | 'body' | 'head';

/**
 * widgets/itemtile.lua's view of the inst, beside its sprite json: a pure derivation of inventoryitem (name and
 * image, from the skin or the sprite), stackable, finiteuses/fueled/armor, perishable and wetness.
 */
export interface ItemTileJson {
  /** Absent until the inventory injects the prefab's default appearance. */
  readonly name?: string;
  readonly image?: { readonly icon: string; readonly atlas: string };
  readonly count: number;
  readonly durabilityPercent?: number;
  readonly freshnessPercent?: number;
  readonly wet: boolean;
  /** rechargeable's percent: a signal of its own, as it changes every frame while the item recharges. */
  readonly rechargePercent?: import('@dontstarve-web/signals').ReadonlySignal<number>;
}

export type { HandEquipment, HeadEquipment, BodyEquipment } from '@dontstarve-web/signals';

export interface SlotAddress {
  containerId: string;
  slotKey: string;
}

export interface InventoryItemSpec {
  name: string;
  maxStack: number;
  icon: string;
  atlas?: string;
  /** inst.inv_image_bg: the image a slot draws under the item's own. */
  imageBackground?: { readonly icon: string; readonly atlas: string };
  equippable?: EquipmentKind;
  canGoInContainer?: boolean;
  maxUses?: number;
  /** Smallest saved durability increment; golden tools consume fractional source uses. */
  useStep?: number;
  /** finiteuses without an onfinished (wateringcan.lua): the item is kept with no uses left. */
  keepsDepleted?: true;
  /** Prefab-owned component initialization, applied to each inventory/world inst. */
  configureEntity?: (entity: import('./entity').ItemEntity) => void;
  /** armor:InitCondition amount; bounds a saved armor condition. */
  maxArmor?: number;
  /** Full fuel duration in seconds. Missing stack fuel means a fresh item. */
  maxFuel?: number;
  /** perishable:SetPerishTime in seconds. Missing stack freshness means a fresh item. */
  perishTime?: number;
  /** perishable.onperishreplacement prefab. */
  perishReplacement?: string;
  /** container.lua on the item itself, as a backpack: how many slots its saved `container` has. */
  containerSlots?: number;
  /** temperature.lua: the item saves `temperature`, and heatrock.lua its `highTemp` / `lowTemp`. */
  savesTemperature?: true;
  /** submersible.lua on a heavy item, which keeps its repositioning flag. */
  savesSubmersible?: true;
  /** weighable.lua on the item, which saves its weight and whose catch it is. */
  savesWeight?: true;
  /** veggies.lua Oversized_OnSave's from_plant and harvested_on_day. */
  savesHarvest?: true;
  /** winona_battery_low.lua Item_OnSave: how much of its fuel is nightmare fuel and horror. */
  savesShadowFuel?: true;
  /** rechargeable.lua on the item, which saves its charge until it is full. */
  savesCharge?: true;
  /** recallmark.lua on the item, which saves the position it marked. */
  savesRecallMark?: true;
  /** possessedaxe.lua on the item, which saves the axe it turns back into. */
  savesPossessedAxe?: true;
  /** The creature state the item's prefab saves on its stack: mole.lua's `mole`, lightflier.lua's `lightflier`. */
  creatureState?: 'mole' | 'lightflier' | 'butterfly' | 'rabbit' | 'carrat' | 'canary' | 'spider' | 'bee';
  /** inventory.lua on the item: the one item it holds and how many, as the phonograph holds a record. */
  holds?: { itemId: string; slots: number };
  /** unwrappable.lua on the item: it saves the records of up to this many wrapped items, as a bundle does. */
  wrapsItems?: number;
}

export interface InventorySkinSpec {
  readonly itemId?: string;
  readonly name: string;
  readonly icon: string;
  readonly atlas: string;
}

export interface InventoryState {
  slots: readonly { address: SlotAddress; item: InventoryStack | null }[];
  bufferedBuilds: readonly { recipeId: string; skinId?: string }[];
}

export interface ItemContainerState {
  slotCount: number;
  slots: { slotKey: string; item: InventoryStack }[];
}

export interface InventoryStack {
  /** mole.lua health, home delay and carried inventory; transient stategraph states are not saved. */
  mole?: { health: number; needsHomeElapsed?: number; items: InventoryStack[] };
  lightflier?: { health: number; age: number; homeId?: string; knownHome?: [number, number, number] };
  /** temperature.lua and heatrock.lua persistence; presentation range is rebuilt on load. */
  temperature?: import('../../componets/src/temperature').TemperatureSaveData;
  highTemp?: number;
  lowTemp?: number;
  /** armor.lua OnSave: present only while damaged. */
  armor?: import('../../componets/src/armor').ArmorSaveData;
  /** Container belongs to this item, including when it is on the ground. */
  container?: ItemContainerState;
  /** Persistent inst identity; absent in old saves and detached UI projections. */
  entityId?: string;
  itemId: string;
  skinId?: string;
  /** Source-saved ground pose or symbol variant. */
  variant?: string;
  count: number;
  remainingUses?: number;
  remainingFuel?: number;
  freshnessPercent?: number;
  wet?: boolean;
  /** Loaded record: `record` means the base track; other values are record skin IDs. */
  phonographRecord?: string;
  /** inventory.lua contents, retaining the stored insts and their component state. */
  inventory?: InventoryStack[];
}

export type InventoryItems = readonly (InventoryStack | null)[];

export type InventoryMaterialSummary = Readonly<Record<string, number>>;

export interface InventorySlotDelta {
  entityId?: string;
  variant?: string;
  slot: SlotAddress;
  itemId: string;
  skinId?: string;
  delta: number;
  remainingUses?: number;
  remainingFuel?: number;
  freshnessPercent?: number;
  wet?: boolean;
  phonographRecord?: string;
}

export interface SlotRegistration<TSlot = unknown> {
  readonly address: SlotAddress;
  readonly slot: TSlot;
}

/** constants.lua CHARACTER_INGREDIENT.HEALTH: what the builder itself pays. */
export interface CharacterIngredient {
  readonly type: 'decrease_health';
  readonly amount: number;
}

export interface InventoryRecipeDefinition {
  readonly recipeId: string;
  readonly productId: string;
  readonly productCount: number;
  readonly productSkinId?: string;
  readonly ingredients: Readonly<Record<string, number>>;
  readonly buffered: boolean;
  /** Recipe's ground clearance and arrival distance in DST units. */
  readonly minSpacing?: number;
  readonly buildDistance?: number;
  /** recipes.lua builder_tag, checked by the builder who makes or places the recipe. */
  readonly builderTag?: string;
  /** recipe.lua character_ingredients, which builder.lua checks and takes. */
  readonly characterIngredients?: readonly CharacterIngredient[];
  /** Must be present in accessible slots, but are not consumed. */
  readonly requiredItems?: readonly string[];
  /** recipes.lua's level, named by its constants.lua TECH entry (NONE when absent). */
  readonly tech?: string;
}

export type InventoryListener = (changedSlots: readonly SlotAddress[]) => void;

/** Successful incoming allocations; every delta is the quantity received by that slot. */
export type InventoryReceiveListener = (received: readonly InventorySlotDelta[]) => void;
