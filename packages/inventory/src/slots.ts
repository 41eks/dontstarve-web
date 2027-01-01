import { createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';
import type { ItemEntity } from './entity';
import { STACK_SIZE_MEDITEM, STACK_SIZE_SMALLITEM, STACK_SIZES } from './stackSizes';
import type { InventoryItemSpec, InventoryStack } from './types';

export interface ItemSlot {
  readonly entity: ReadonlySignal<ItemEntity | null>;
  get(): InventoryStack | null;
  getEntity(): ItemEntity | null;
  setEntity(entity: ItemEntity | null): void;
  /** `item` is the inst that would go in, for a slot whose itemtestfn reads its tags; a slot that needs it refuses without one. */
  accepts(spec: InventoryItemSpec, itemId?: string, item?: ItemEntity): boolean;
  /** How many `itemId` one stack in this slot holds; `item` is the inst that would go in. */
  maxStack?(itemId: string, item?: ItemEntity): number;
}

const ITEM_MAX_STACKS: Readonly<Record<string, number>> = {
  ...STACK_SIZES,
  backpack: 1,
  krampus_sack: 1,
  // birds.lua gives live birds an inventoryitem but no stackable.
  crow: 1,
  robin: 1,
  robin_winter: 1,
  canary: 1,
  bernie_inactive: 1,
  farm_plow_item: 1,
  boat_item: 1, // boat.lua: no stackable.
  ocean_trawler_kit: 1, // MakeDeployableKitItem without a stack_size: no stackable.
  winona_battery_low_item: 1, // winona_battery_low.lua itemfn: no stackable.
  winona_spotlight_item: 1, // winona_spotlight.lua itemfn: no stackable.
  phonograph: 1,
  record: 1,
  torch: 1,
  lantern: 1,
  mole: 1, // mole.lua: a live animal has no stackable component.
  carrat: 1,
  rabbit: 1, // rabbit.lua: no stackable component.
  heatrock: 1, // heatrock.lua has inventoryitem but no stackable or equippable.
  nightmare_timepiece: 1, // nightmare_timepiece.lua has inventoryitem but no stackable.
  yellowstaff: 1,
  opalstaff: 1,
  greenstaff: 1,
  telestaff: 1,
  orangestaff: 1,
  icestaff: 1,
  ruins_bat: 1,
  staff_tornado: 1,
  trident: 1, // trident.lua has no stackable component.
  reskin_tool: 1,
  bugnet: 1,
  razor: 1, // razor.lua has no stackable component.
  hammer: 1,
  nightsword: 1,
  glasscutter: 1,
  multitool_axe_pickaxe: 1,
  pickaxe_lunarplant: 1,
  wateringcan: 1,
  pickaxe: 1,
  goldenpickaxe: 1,
  axe: 1,
  lucy: 1,
  goldenaxe: 1,
  moonglassaxe: 1,
  pitchfork: 1,
  goldenpitchfork: 1,
  farm_hoe: 1,
  golden_farm_hoe: 1,
  shovel: 1,
  fishingrod: 1,
  goldenshovel: 1,
  book_silviculture: 1,
  book_horticulture: 1,
  book_rain: 1,
  book_moon: 1,
  book_tentacles: 1,
  featherpencil: 20, // featherpencil.lua: TUNING.STACK_SIZE_MEDITEM.
  log: 20,
  cookingrecipecard: 1, // cookingrecipecard.lua has no stackable component.
  blueprint: 1, // blueprint.lua has no stackable component.
  sketch: 1, // sketch.lua has no stackable component.
  bathbomb: 20, // bathbomb.lua: TUNING.STACK_SIZE_MEDITEM.
  dock_kit: 20, // dock_kit.lua: TUNING.STACK_SIZE_MEDITEM.
  fence_item: 20, // fence.lua MakeInvItem: TUNING.STACK_SIZE_MEDITEM.
  pondfish: 1, // pondfish.lua has no stackable component.
  // deer_antler.lua has no stackable component.
  deer_antler1: 1,
  deer_antler2: 1,
  deer_antler3: 1,
  klaussackkey: 1,
  dug_rock_avocado_bush: 10,
  dug_berrybush: 10,
  dug_monkeytail: 10,
  dug_grass: 10, // plantables.lua: TUNING.STACK_SIZE_LARGEITEM.
  dug_sapling: 10,
  dug_sapling_moon: 10,
  dug_trap_starfish: 10, // trap_starfish.lua: TUNING.STACK_SIZE_LARGEITEM.
  // veggies.lua leaves these raw veggies at stackable's default, STACK_SIZE_MEDITEM.
  pumpkin: 20,
  eggplant: 20,
  durian: 20,
  watermelon: 20,
};

/** stackable.maxsize of the first inst that is an `itemId`; undefined when only its spec can tell. */
export function stackableMaxSize(
  itemId: string,
  ...items: readonly (ItemEntity | null | undefined)[]
): number | undefined {
  return items.find(item => item?.prefab === itemId)?.components.stackable.maxsize;
}

/** The limit before an inst exists: its prefab gives it to stackable.maxsize, which holds from then on. */
export function inventoryItemMaxStack(itemId: string): number {
  // preparedfoods.lua 140, for every food spicedfoods.lua makes of another.
  if (/_spice_(garlic|sugar|chili|salt)$/.test(itemId)) {
    return STACK_SIZE_SMALLITEM;
  }
  return ITEM_MAX_STACKS[itemId] ?? STACK_SIZE_MEDITEM;
}

export class InventorySlot implements ItemSlot {
  private readonly entityState = createSignal<ItemEntity | null>(null);
  /** The inst in this slot; UI subscribes to it. */
  readonly entity = readonlySignal(this.entityState);
  private readonly itemSpecs: Readonly<Record<string, Pick<InventoryItemSpec, 'maxStack'>>>;

  constructor(itemSpecs: Readonly<Record<string, Pick<InventoryItemSpec, 'maxStack'>>> = {}) {
    this.itemSpecs = itemSpecs;
  }

  get(): InventoryStack | null {
    return this.entityState.value?.snapshot(false) ?? null;
  }

  getEntity(): ItemEntity | null {
    return this.entityState.value;
  }
  setEntity(entity: ItemEntity | null): void {
    this.entityState.set(entity);
  }

  accepts(): boolean {
    return true;
  }

  maxStack(itemId: string, item?: ItemEntity): number {
    return (
      stackableMaxSize(itemId, this.entityState.value, item) ??
      this.itemSpecs[itemId]?.maxStack ??
      inventoryItemMaxStack(itemId)
    );
  }
}

export class StorageSlot implements ItemSlot {
  private readonly entityState = createSignal<ItemEntity | null>(null);
  /** The inst in this slot; UI subscribes to it. */
  readonly entity = readonlySignal(this.entityState);
  private readonly itemTest: (spec: InventoryItemSpec, itemId?: string, item?: ItemEntity) => boolean;

  /** `itemTest` is the widget's itemtestfn; chests accept everything that can go in a container. */
  constructor(itemTest: (spec: InventoryItemSpec, itemId?: string, item?: ItemEntity) => boolean = () => true) {
    this.itemTest = itemTest;
  }

  get(): InventoryStack | null {
    return this.entityState.value?.snapshot(false) ?? null;
  }

  getEntity(): ItemEntity | null {
    return this.entityState.value;
  }
  setEntity(entity: ItemEntity | null): void {
    this.entityState.set(entity);
  }

  accepts(spec: InventoryItemSpec, itemId?: string, item?: ItemEntity): boolean {
    return spec.canGoInContainer !== false && this.itemTest(spec, itemId, item);
  }
}

export class HandSlot implements ItemSlot {
  private readonly entityState = createSignal<ItemEntity | null>(null);
  /** The inst in this slot; UI subscribes to it. */
  readonly entity = readonlySignal(this.entityState);

  get(): InventoryStack | null {
    return this.entityState.value?.snapshot(false) ?? null;
  }

  getEntity(): ItemEntity | null {
    return this.entityState.value;
  }
  setEntity(entity: ItemEntity | null): void {
    this.entityState.set(entity);
  }

  accepts(spec: InventoryItemSpec): boolean {
    return spec.equippable === 'hand';
  }
}

export class BodySlot implements ItemSlot {
  private readonly entityState = createSignal<ItemEntity | null>(null);
  /** The inst in this slot; UI subscribes to it. */
  readonly entity = readonlySignal(this.entityState);

  get(): InventoryStack | null {
    return this.entityState.value?.snapshot(false) ?? null;
  }

  getEntity(): ItemEntity | null {
    return this.entityState.value;
  }
  setEntity(entity: ItemEntity | null): void {
    this.entityState.set(entity);
  }

  accepts(spec: InventoryItemSpec): boolean {
    return spec.equippable === 'body';
  }
}

export class HeadSlot implements ItemSlot {
  private readonly entityState = createSignal<ItemEntity | null>(null);
  /** The inst in this slot; UI subscribes to it. */
  readonly entity = readonlySignal(this.entityState);

  get(): InventoryStack | null {
    return this.entityState.value?.snapshot(false) ?? null;
  }

  getEntity(): ItemEntity | null {
    return this.entityState.value;
  }
  setEntity(entity: ItemEntity | null): void {
    this.entityState.set(entity);
  }

  accepts(spec: InventoryItemSpec): boolean {
    return spec.equippable === 'head';
  }
}
