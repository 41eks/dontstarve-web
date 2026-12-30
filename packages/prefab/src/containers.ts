import definitions from './definitions.json' with { type: 'json' };
import { restoreWorldItem } from './worldContext';
import {
  type ItemEntity,
  PreparedFoodSlot,
  StorageSlot,
  type ItemSlot,
  type InventoryStack,
} from '@dontstarve-web/inventory';
import { Container } from '../../componets/src/container';
import { IsCookingIngredient } from '../../componets/src/cooking';
import { isOceanFishItem } from '../../componets/src/oceanfishdef';
import { isBookCabinetItem } from './books';
import { isCookableItem, isSaltBoxItem } from './cookableItems';
import itemCatalog from './groundItems.json' with { type: 'json' };
import { PrefabInstance } from './prefabInstance';
import { addComponent, removeComponent } from './components';

export type BuildingContainer = Container<InventoryStack, ItemEntity, ItemSlot>;

/** AddComponent("container") on a storage building, with containers.lua's widget setup for its prefab. */
export function createBuildingContainer(prefab: StorageBuildingId, inst: PrefabInstance): BuildingContainer {
  const definition = buildingContainerDefinition(prefab);
  const createSlot = () =>
    definition.singleItems
      ? new PreparedFoodSlot((_spec, itemId) => singleItemTest(prefab, itemId))
      : new StorageSlot(storageItemTest(prefab));
  const container = addComponent(
    inst,
    'container',
    Container<InventoryStack, ItemEntity, ItemSlot>,
    createSlot,
    record => restoreWorldItem(inst, record),
  );
  container.type = definition.type;
  const storageTest = storageItemTest(prefab);
  container.itemtestfn = (_container, item) =>
    definition.singleItems
      ? singleItemTest(prefab, item.prefab)
      : (storageTest?.(undefined as never, item.prefab, item) ?? true);
  container.SetNumSlots(definition.slotCount);
  return container;
}

/** containers.lua params[prefab].itemtestfn of a building whose slots hold one item each. */
function singleItemTest(prefab: StorageBuildingId, itemId: string | undefined): boolean {
  if (prefab === 'cookpot') {
    return itemId !== undefined && IsCookingIngredient(itemId);
  }
  // params.mushroom_light.itemtestfn and mushroom_light2's: burning up removes the container with its slots.
  if (prefab === 'mushroom_light' || prefab === 'mushroom_light2') {
    return itemId !== undefined && isLightBatteryItem(itemId);
  }
  // params.ocean_trawler.itemtestfn: item:HasAnyTag("cookable", "oceanfish").
  if (prefab === 'ocean_trawler') {
    return itemId !== undefined && (isCookableItem(itemId) || isOceanFishItem(itemId));
  }
  return true;
}

/** containers.lua params[prefab].itemtestfn of a building whose slots hold stacks; undefined takes everything. */
function storageItemTest(prefab: StorageBuildingId): ConstructorParameters<typeof StorageSlot>[0] {
  switch (prefab) {
    case 'bookstation':
      // Its itemtestfn: item:HasTag("bookcabinet_item").
      return (_spec, itemId) => itemId !== undefined && isBookCabinetItem(itemId);
    case 'dragonflyfurnace':
      // Its itemtestfn: not item:HasTag("irreplaceable").
      return (_spec, itemId) => itemId === undefined || !isIrreplaceable(itemId);
    case 'icebox':
      return (_spec, _itemId, item) => item !== undefined && isIceBoxItem(item);
    case 'saltbox':
      return (_spec, itemId) => itemId !== undefined && isSaltBoxItem(itemId);
    default:
      return undefined;
  }
}

/** containers.lua 1019-1041: params.icebox.itemtestfn. */
function isIceBoxItem(item: ItemEntity): boolean {
  // Lua 1020-1022
  if (item.hasTag('icebox_valid') || item.hasTag('inventoryitemtemperature')) {
    return true;
  }
  // Lua 1024-1027
  if (!item.hasTag('fresh') && !item.hasTag('stale') && !item.hasTag('spoiled')) {
    return false;
  }
  // Lua 1029-1031
  if (item.hasTag('smallcreature')) {
    return false;
  }
  // Lua 1033-1040: edible_<FOODTYPE>, the tags edible.lua gives the item
  return [...item.tags.value].some(tag => tag.startsWith('edible_'));
}

/** The item prefabs whose catalog entry declares the "irreplaceable" tag. */
const IRREPLACEABLE_ITEMS: ReadonlySet<string> = new Set(
  Object.entries({ ...itemCatalog.items, ...itemCatalog.staticItems })
    .filter(([, item]) => 'tags' in item && (item.tags as readonly string[]).includes('irreplaceable'))
    .map(([id]) => id),
);
export const isIrreplaceable = (itemId: string) => IRREPLACEABLE_ITEMS.has(itemId);

/**
 * The ported items with the `lightbattery` tag: lightbulb.lua, wormlight.lua and lightflier.lua. containers.lua also lets
 * both mushroom lights take a `lightcontainer` (alterguardianhatshard) and mushroom_light2 a `spore`, neither of them
 * ported.
 */
export const LIGHT_BATTERY_ITEMS = ['lightbulb', 'wormlight', 'wormlight_lesser', 'lightflier'] as const;
export const isLightBatteryItem = (itemId: string) => LIGHT_BATTERY_ITEMS.some(id => id === itemId);

/** RemoveComponent("container") for a building, together with the slots registered in the world's inventory. */
export function releaseBuildingContainer(inst: PrefabInstance): void {
  const container: BuildingContainer | undefined = inst.components.container;
  if (!container) {
    return;
  }
  inst.worldServices?.unregisterContainer?.(`world:${inst.prefab}:${String(inst.entityId)}`, container);
  removeComponent(inst, 'container');
}

export interface BuildingContainerDefinition {
  /** containers.lua params[prefab].type. */
  type: string;
  slotCount: number;
  columns: number;
  singleItems: boolean;
  panelArchive?: string;
  /** containers.lua widget.animloop. */
  panelLoop?: string;
  /** Lua widget.pos relative to the proportional HUD centre, with positive Y pointing up. */
  hudPosition: { x: number; y: number };
  /** Lua widget.slotpos grid, in source UI pixels with positive Y pointing up. */
  slotGrid?: { x: number; y: number; columnSpacing: number; rowSpacing: number };
  /** widget.slotbg: every slot's background image. */
  slotBackground?: { asset: string; atlas: string };
  /** widget.buttoninfo: the panel button's action, its STRINGS.ACTIONS text and which validfn enables it. */
  button?: ContainerButtonInfo;
}

/** The actions a container widget's button performs. */
export type ContainerButtonAction = 'COOK' | 'INCINERATE' | 'WRAPBUNDLE';

/**
 * containers.lua widget.buttoninfo. validfn: `full` is the cooker's container:IsFull(), `notempty` the furnace's and the
 * bundle container's not container:IsEmpty() (the bundle container's IsReadOnlyContainer check has nothing to test: no
 * read-only container is ported).
 */
export interface ContainerButtonInfo {
  action: ContainerButtonAction;
  text: string;
  validfn: 'full' | 'notempty';
  /** buttoninfo.position.y, in source UI pixels with positive Y pointing up. */
  y: number;
}

export const STORAGE_BUILDING_IDS = [
  'treasurechest',
  'pandoraschest',
  'icebox',
  'cookpot',
  'dragonflychest',
  'saltbox',
  'mushroom_light',
  'mushroom_light2',
  'ocean_trawler',
  'bookstation',
  'dragonflyfurnace',
] as const;
export type StorageBuildingId = (typeof STORAGE_BUILDING_IDS)[number];

export function isStorageBuildingId(value: string): value is StorageBuildingId {
  return STORAGE_BUILDING_IDS.some(id => id === value);
}

export function buildingContainerDefinition(prefab: StorageBuildingId): BuildingContainerDefinition {
  const { button, ...container }: Omit<BuildingContainerDefinition, 'button'> & { button?: RawButtonInfo } =
    definitions.animatedBuildings[prefab].container;
  return button ? { ...container, button: containerButtonInfo(prefab, button) } : container;
}

const CREATURE_STORAGE_PANELS = {
  chester: {
    title: '切斯特',
    type: 'chest',
    slotCount: 9,
    columns: 3,
    singleItems: false,
    panelArchive: 'ui_chest_3x3.zip',
    hudPosition: { x: 0, y: 200 },
    slotGrid: { x: -80, y: 80, columnSpacing: 80, rowSpacing: 80 },
  },
  hutch: {
    title: '哈奇',
    type: 'chest',
    slotCount: 9,
    columns: 3,
    singleItems: false,
    panelArchive: 'ui_chest_3x3.zip',
    hudPosition: { x: 0, y: 200 },
    slotGrid: { x: -80, y: 80, columnSpacing: 80, rowSpacing: 80 },
  },
  // containers.lua params.bundle_container: slotpos (±37.5, ±36), animbank ui_bundle_2x2, pos (200, 0), and the
  // STRINGS.ACTIONS.WRAPBUNDLE button at (0, -100), enabled while the container is not empty.
  bundle_container: {
    // The container's name is a blank " "; the panel title is only its accessible name.
    title: '打包',
    type: 'cooker',
    slotCount: 4,
    columns: 2,
    singleItems: false,
    panelArchive: 'ui_bundle_2x2.zip',
    hudPosition: { x: 200, y: 0 },
    slotGrid: { x: -37.5, y: 36, columnSpacing: 75, rowSpacing: 72 },
    button: { action: 'WRAPBUNDLE', text: '打包', validfn: 'notempty', y: -100 },
  },
  shadow_container: {
    title: '暗影储物空间',
    type: 'chest',
    slotCount: 12,
    columns: 3,
    singleItems: false,
    panelArchive: 'ui_portal_shadow_3x4.zip',
    panelLoop: 'open_loop',
    hudPosition: { x: 0, y: 220 },
    slotGrid: { x: -75, y: 112.5, columnSpacing: 75, rowSpacing: 75 },
  },
} as const;

export type StoragePanelId = StorageBuildingId | keyof typeof CREATURE_STORAGE_PANELS;

export function isStoragePanelId(value: string): value is StoragePanelId {
  return Object.hasOwn(CREATURE_STORAGE_PANELS, value) || isStorageBuildingId(value);
}

export function storagePanelDefinition(prefab: StoragePanelId): BuildingContainerDefinition & { title: string } {
  if (isStorageBuildingId(prefab)) {
    return { ...buildingContainerDefinition(prefab), title: definitions.animatedBuildings[prefab].buildLabel };
  }
  const panel: BuildingContainerDefinition & { title: string } = CREATURE_STORAGE_PANELS[prefab];
  return panel;
}

interface RawButtonInfo {
  action: string;
  text: string;
  validfn: string;
  y: number;
}

function containerButtonInfo(prefab: string, { action, text, validfn, y }: RawButtonInfo): ContainerButtonInfo {
  if ((action !== 'COOK' && action !== 'INCINERATE') || (validfn !== 'full' && validfn !== 'notempty')) {
    throw new Error(`${prefab}: unsupported container button ${action} / ${validfn}`);
  }
  return { action, text, validfn, y };
}

export function buildingContainerId(prefab: StorageBuildingId, entityId: string): string {
  return `world:${prefab}:${entityId}`;
}
