import { initializeUiImageAtlases } from './image-atlases';
import { DstChestPanelElement } from './chest-panel';
import { DstCookPotPanelElement } from './cook-pot-panel';
import { DstIceBoxPanelElement } from './ice-box-panel';
import { DstBackpackPanelElement } from './backpack-panel';
import { DstCraftingUiElement } from './crafting-ui';
import { DstDebugConsoleElement } from './debug-console';
import { DstEmoteWheelElement } from './emote-wheel';
import { DstInventoryBarElement } from './inventory-bar';
import { DstMapControlsElement } from './map-controls';
import { DstMinimapElement } from './minimap';
import { DstStatusHudElement } from './status-hud';
import { DstSavingIndicatorElement } from './saving-indicator';

export {
  INVENTORY_RECEIVE_DURATION_MS,
  INVENTORY_RECEIVE_PULSE_MS,
  type InventoryReceiveSource,
} from './slot/slot-receive-animation';

export { openLobbyScreen, type OpenLobbyScreen } from './lobby-screen';
export { openWardrobeScreen, type OpenWardrobeScreen, type WardrobeScreenHost } from './wardrobe-screen';
export { SetUIAnimRoot, UpdateUIAnims } from '@dontstarve-web/widget';
export type { GameUiEventMap } from './events';
export { CursorLabelUi, type CursorPointer } from './cursor-label';
export { SanityVignette } from './sanity-vignette';
export { DropsVignette, type DropsOwner } from './drops-vignette';
export { WereOverlay } from './were-overlay';
export { IceOver, HeatOver } from '@dontstarve-web/widget';
export { advanceAnimatedBackgrounds } from './animated-background';
export { createFollowText, type FollowText, type FollowTextOptions } from './follow-text';

export { DstChestPanelElement, type ChestCloseDetail, type OpenChestOptions } from './chest-panel';
export {
  createChestInventoryPanel,
  CHEST_SLOT_COUNT,
  COOK_POT_SLOT_COUNT,
  type ChestInventoryPanelController,
  type ChestInventoryPanelOptions,
} from './chest-inventory-panel';
export { DstCookPotPanelElement, type ContainerButtonRequestDetail } from './cook-pot-panel';
export { DstIceBoxPanelElement } from './ice-box-panel';
export { DstBackpackPanelElement } from './backpack-panel';
export { PreparedFoodSlot } from './slot/prepared-food-slot';
export { craftingUiReady, DstCraftingUiElement, type CraftRequestDetail } from './crafting-ui';
export { DstDebugConsoleElement, type DebugCommandDetail } from './debug-console';
export { DstEmoteWheelElement, type EmoteRequestDetail, type EmoteWheelToggleDetail } from './emote-wheel';
export { INVENTORY_ITEM_DISPLAY_SPECS, type InventoryItemDisplaySpec } from './inventory-items';
export {
  INVENTORY_PRODUCT_SPECS,
  INVENTORY_RECIPES,
  INVENTORY_RECIPE_SKINS,
  INVENTORY_SKIN_SPECS,
  type InventoryProductSpec,
  type InventoryRecipeDefinition,
  type InventorySkinSpec,
} from './categories/shared';
export {
  DstInventoryBarElement,
  type EquipmentKind,
  type InventoryBarItem,
  INVENTORY_SLOT_COUNT,
  PLAYER_EQUIPMENT_CONTAINER_ID,
  PLAYER_INVENTORY_CONTAINER_ID,
  equipmentSlotAddress,
  inventorySlotAddress,
} from './inventory-bar';
export { DstMapControlsElement, type CameraTurnDirection } from './map-controls';
export {
  DstMinimapElement,
  type MinimapOptions,
  type MinimapStateDetail,
  type MinimapActionRequestDetail,
  type MinimapPixels,
  type MinimapTerrain,
  type MinimapTileLayer,
  type MinimapTileLayerArt,
} from './minimap';
export type { MinimapOceanConfig, MinimapOceanTuning } from './minimap-ocean';
export { MinimapView, MINIMAP_ZOOM_DEFAULT, MINIMAP_ZOOM_MAX, MINIMAP_ZOOM_MIN } from './minimap-view';
export {
  createSlotContainer,
  type CreateSlotContainerOptions,
  type SlotContainer,
  type SlotContainerKind,
} from './slot/slot-container';
export {
  createSlot,
  sameSlotAddress,
  type CreateSlotOptions,
  type SlotAddress,
  type SlotContextMenuDetail,
  type SlotItem,
  type SlotModel,
  type SlotSelectDetail,
} from './slot/slot-model';
export { createSlotRenderer, type CreateSlotRendererOptions, type SlotRenderer } from './slot/slot-renderer';
export { bindSlotContextMenuInput, type SlotSecondaryInput, type SlotContextMenuRequest } from './slot/slot-input';
export {
  SlotTransferController,
  slotTransferController,
  type SlotDragEndResult,
  type SlotTransferRequest,
} from './slot/slot-transfer';
export { DstStatusHudElement } from './status-hud';
export { DstSavingIndicatorElement } from './saving-indicator';

export interface MountGameUiOptions {
  assetBaseUrl?: string;
  chestTarget?: ParentNode;
  craftingTarget?: ParentNode;
  overlayTarget?: ParentNode;
  /** TheWorld:HasTag("cave"), which picks UIClock's style. */
  cave?: boolean;
}

export interface GameUiElements {
  chestPanel: DstChestPanelElement;
  cookPotPanel: DstCookPotPanelElement;
  iceBoxPanel: DstIceBoxPanelElement;
  backpackPanel: DstBackpackPanelElement;
  crafting: DstCraftingUiElement;
  debugConsole: DstDebugConsoleElement;
  emoteWheel: DstEmoteWheelElement;
  inventoryBar: DstInventoryBarElement;
  mapControls: DstMapControlsElement;
  minimap: DstMinimapElement;
  statusHud: DstStatusHudElement;
  savingIndicator: DstSavingIndicatorElement;
}

export function defineGameUiElements(): void {
  initializeUiImageAtlases();
  if (!customElements.get('dst-saving-indicator')) {
    customElements.define('dst-saving-indicator', DstSavingIndicatorElement);
  }
  if (!customElements.get('dst-emote-wheel')) {
    customElements.define('dst-emote-wheel', DstEmoteWheelElement);
  }
  if (!customElements.get('dst-chest-panel')) {
    customElements.define('dst-chest-panel', DstChestPanelElement);
  }
  if (!customElements.get('dst-cook-pot-panel')) {
    customElements.define('dst-cook-pot-panel', DstCookPotPanelElement);
  }
  if (!customElements.get('dst-ice-box-panel')) {
    customElements.define('dst-ice-box-panel', DstIceBoxPanelElement);
  }
  if (!customElements.get('dst-backpack-panel')) {
    customElements.define('dst-backpack-panel', DstBackpackPanelElement);
  }
  if (!customElements.get('dst-crafting-ui')) {
    customElements.define('dst-crafting-ui', DstCraftingUiElement);
  }
  if (!customElements.get('dst-debug-console')) {
    customElements.define('dst-debug-console', DstDebugConsoleElement);
  }
  if (!customElements.get('dst-status-hud')) {
    customElements.define('dst-status-hud', DstStatusHudElement);
  }
  if (!customElements.get('dst-inventory-bar')) {
    customElements.define('dst-inventory-bar', DstInventoryBarElement);
  }
  if (!customElements.get('dst-map-controls')) {
    customElements.define('dst-map-controls', DstMapControlsElement);
  }
  if (!customElements.get('dst-minimap')) {
    customElements.define('dst-minimap', DstMinimapElement);
  }
}

export function mountGameUi(options: MountGameUiOptions = {}): GameUiElements {
  defineGameUiElements();

  const craftingTarget = options.craftingTarget ?? document.querySelector('#app') ?? document.body;
  const overlayTarget = options.overlayTarget ?? document.body;
  const chestTarget = options.chestTarget ?? overlayTarget;
  const chestPanel = getOrCreate('dst-chest-panel', chestTarget);
  const cookPotPanel = getOrCreate('dst-cook-pot-panel', chestTarget);
  const iceBoxPanel = getOrCreate('dst-ice-box-panel', chestTarget);
  const backpackPanel = getOrCreate('dst-backpack-panel', overlayTarget);
  const crafting = getOrCreate('dst-crafting-ui', craftingTarget);
  const debugConsole = getOrCreate('dst-debug-console', overlayTarget);
  const emoteWheel = getOrCreate('dst-emote-wheel', overlayTarget);
  const statusHud = getOrCreate('dst-status-hud', overlayTarget, hud => {
    hud.cave = options.cave ?? false;
  });
  const inventoryBar = getOrCreate('dst-inventory-bar', overlayTarget);
  const mapControls = getOrCreate('dst-map-controls', overlayTarget);
  const minimap = getOrCreate('dst-minimap', overlayTarget);
  const savingIndicator = getOrCreate('dst-saving-indicator', overlayTarget);

  if (options.assetBaseUrl) {
    for (const element of [
      chestPanel,
      cookPotPanel,
      iceBoxPanel,
      backpackPanel,
      crafting,
      debugConsole,
      emoteWheel,
      statusHud,
      inventoryBar,
      mapControls,
      minimap,
      savingIndicator,
    ]) {
      element.setAttribute('asset-base', options.assetBaseUrl);
    }
  }

  return {
    chestPanel,
    cookPotPanel,
    iceBoxPanel,
    backpackPanel,
    crafting,
    debugConsole,
    emoteWheel,
    inventoryBar,
    mapControls,
    minimap,
    statusHud,
    savingIndicator,
  };
}

/** `prepare` runs before a new element is attached, so its first render already has what it sets. */
function getOrCreate<K extends keyof HTMLElementTagNameMap>(
  tagName: K,
  target: ParentNode,
  prepare?: (element: HTMLElementTagNameMap[K]) => void,
): HTMLElementTagNameMap[K] {
  const existing = target.querySelector<HTMLElementTagNameMap[K]>(tagName);
  if (existing) {
    prepare?.(existing);
    return existing;
  }

  const element = document.createElement(tagName);
  prepare?.(element);
  target.append(element);
  return element;
}

declare global {
  interface HTMLElementTagNameMap {
    'dst-chest-panel': DstChestPanelElement;
    'dst-cook-pot-panel': DstCookPotPanelElement;
    'dst-ice-box-panel': DstIceBoxPanelElement;
    'dst-backpack-panel': DstBackpackPanelElement;
    'dst-crafting-ui': DstCraftingUiElement;
    'dst-debug-console': DstDebugConsoleElement;
    'dst-emote-wheel': DstEmoteWheelElement;
    'dst-inventory-bar': DstInventoryBarElement;
    'dst-map-controls': DstMapControlsElement;
    'dst-minimap': DstMinimapElement;
    'dst-status-hud': DstStatusHudElement;
    'dst-saving-indicator': DstSavingIndicatorElement;
  }
}
