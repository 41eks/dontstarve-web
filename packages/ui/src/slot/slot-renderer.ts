import { createAtlasImage } from '@dontstarve-web/animation/atlasImage';
import { SlotReceiveAnimation, type InventoryReceiveSource } from './slot-receive-animation';
import { createEffect, createRenderEffect, createSignal, untrack } from '@dontstarve-web/signals';
import { AnimatedBackground } from '../animated-background';
import { bindSlotContextMenuInput, type SlotContextMenuRequest, type SlotSecondaryInput } from './slot-input';
import { sameSlotAddress, slotItemWithTile, type SlotAddress, type SlotItem, type SlotModel } from './slot-model';
import { slotTransferController, type SlotTransferRequest } from './slot-transfer';

export interface CreateSlotRendererOptions {
  slot: SlotModel;
  label: string;
  backgroundAsset: string;
  backgroundAtlas?: string;
  backgroundUrl(): string;
  selectedSlot?(): SlotAddress | null;
  /** Return true to claim the click and skip the transfer pick-up. */
  onSelect?(slot: SlotModel): boolean;
  onContextMenu?(request: SlotContextMenuRequest): void;
  onTransfer?(request: SlotTransferRequest): void;
}

export interface SlotRenderer {
  readonly button: HTMLButtonElement;
  connect(): void;
  disconnect(): void;
  refresh(): void;
  animateReceive(source: InventoryReceiveSource, amount: number): void;
  cancelReceiveAnimation(): void;
}

export function createSlotRenderer(options: CreateSlotRendererOptions): SlotRenderer {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'inventory-slot is-empty';
  button.dataset.containerId = options.slot.address.containerId;
  button.dataset.slotKey = options.slot.address.slotKey;
  button.dataset.emptyLabel = options.label;
  button.dataset.backgroundAsset = options.backgroundAsset;
  button.setAttribute('aria-label', options.label);
  button.setAttribute('aria-selected', 'false');
  button.innerHTML = `
    <img class="inventory-slot__background" alt="" draggable="false" />
    <canvas class="inventory-slot__freshness" aria-hidden="true" hidden></canvas>
    <canvas class="inventory-slot__wetness" aria-hidden="true" hidden></canvas>
    <span class="inventory-slot__content" aria-hidden="true"></span>
    <canvas class="inventory-slot__recharge-frame" aria-hidden="true" hidden></canvas>
    <canvas class="inventory-slot__recharge" aria-hidden="true" hidden></canvas>
    <span class="inventory-slot__count" aria-hidden="true"></span>
    <span class="inventory-slot__percent" aria-hidden="true"></span>
  `;
  if (options.backgroundAtlas) {
    const background = createAtlasImage('inventory-slot__background', options.backgroundAtlas, options.backgroundAsset);
    button.querySelector('.inventory-slot__background')!.replaceWith(background);
  }

  let stopSubscriptions: (() => void)[] | undefined;
  let stopItemValues: (() => void)[] = [];
  let freshnessMeter: AnimatedBackground | undefined;
  let wetnessMeter: AnimatedBackground | undefined;
  let rechargeFrameMeter: AnimatedBackground | undefined;
  let rechargeMeter: AnimatedBackground | undefined;
  let stopRecharge: (() => void) | undefined;
  let spoilBackground: HTMLElement | undefined;
  let unregister: (() => void) | undefined;
  let stopContextMenu: (() => void) | undefined;
  const secondaryInput = createSignal<SlotSecondaryInput | null>(null);
  let suppressNextClick = false;
  const receiveAnimation = new SlotReceiveAnimation(
    button,
    () => options.slot.item.value,
    () => {
      const item = options.slot.item.value;
      return item?.tile?.value.count ?? item?.count ?? 0;
    },
  );

  const content = button.querySelector<HTMLElement>('.inventory-slot__content')!;
  const percent = button.querySelector<HTMLElement>('.inventory-slot__percent')!;
  const freshness = button.querySelector<HTMLCanvasElement>('.inventory-slot__freshness')!;
  const wetness = button.querySelector<HTMLCanvasElement>('.inventory-slot__wetness')!;
  const rechargeFrame = button.querySelector<HTMLCanvasElement>('.inventory-slot__recharge-frame')!;
  const recharge = button.querySelector<HTMLCanvasElement>('.inventory-slot__recharge')!;
  const percentText = (value: number | undefined) =>
    value === undefined ? '' : `${value > 0 ? Math.max(1, Math.round(value * 100)) : 0}%`;

  /** A live item's tile declaration over its static fields, as it is now. */
  const shown = (item: SlotItem | null) => (item?.tile ? slotItemWithTile(item, item.tile.value) : item);
  const updateItem = (slotItem: SlotItem | null) => {
    const item = shown(slotItem);
    button.classList.toggle('is-empty', item === null);
    button.dataset.itemId = item?.id ?? '';
    button.dataset.skinId = item?.skinId ?? '';
    receiveAnimation.sync();
    slotTransferController.syncSelection(options.slot);
    if (!item) {
      content.dataset.iconKey = '';
      content.replaceChildren();
      return;
    }
    const atlasPath = item.atlas ?? 'images/inventoryimages.xml';
    const { imageBackground } = item;
    const iconKey = `${atlasPath}\n${item.icon}\n${imageBackground?.icon ?? ''}`;
    if (content.dataset.iconKey === iconKey) {
      return;
    }
    content.dataset.iconKey = iconKey;
    // widgets/itemtile.lua 152-159: imagebg, then the image.
    content.replaceChildren(
      ...(imageBackground
        ? [createAtlasImage('inventory-slot__icon', imageBackground.atlas, imageBackground.icon)]
        : []),
      createAtlasImage('inventory-slot__icon', atlasPath, item.icon),
    );
  };

  const sameAppearance = (left: SlotItem | null, right: SlotItem | null) =>
    left?.entityId === right?.entityId &&
    left?.id === right?.id &&
    left?.skinId === right?.skinId &&
    left?.name === right?.name &&
    left?.icon === right?.icon &&
    left?.atlas === right?.atlas;

  const updateQuantity = () => {
    // Receive animations own the displayed count while their items are in flight.
    receiveAnimation.sync();
    slotTransferController.syncSelection(options.slot);
  };
  const updateDurability = (value: number | undefined) => {
    // widgets/itemtile.lua:SetPercent retains 1% until exhaustion.
    percent.textContent = percentText(value);
  };
  const updateFreshness = (value: number | undefined) => {
    freshness.hidden = value === undefined;
    if (spoilBackground) {
      spoilBackground.hidden = value === undefined;
    }
    if (value === undefined) {
      return;
    }
    if (!spoilBackground) {
      spoilBackground = createAtlasImage('inventory-slot__spoil-background', 'images/hud.xml', 'inv_slot_spoiled.tex');
      button.insertBefore(spoilBackground, freshness);
    }
    freshnessMeter ??= new AnimatedBackground(
      freshness,
      `${import.meta.env.BASE_URL}dst/data/anim/spoiled_meter.zip`,
      () => {},
    );
    // widgets/itemtile.lua:SetPerishPercent deliberately excludes the final spoiled pose.
    freshnessMeter.setPercent('anim', Math.max(0, Math.min(0.99, 1 - value)));
  };
  const updateWetness = (wet: boolean) => {
    wetness.hidden = !wet;
    button.classList.toggle('is-wet', wet);
    if (!wet) {
      return;
    }
    wetnessMeter ??= new AnimatedBackground(
      wetness,
      `${import.meta.env.BASE_URL}dst/data/anim/wet_meter.zip`,
      () => {},
    );
    wetnessMeter.playOnce('idle');
  };
  /**
   * itemtile.lua SetChargePercent: the wheel turns until the item has recharged, then flashes frame_pst once. Not ported:
   * the green of rechargeable_bonus, which no ported item has.
   */
  const setChargePercent = (value: number, previous: number) => {
    const url = `${import.meta.env.BASE_URL}dst/data/anim/recharge_meter.zip`;
    if (value < 1) {
      if (!rechargeMeter) {
        rechargeFrameMeter = new AnimatedBackground(rechargeFrame, url, () => {});
        rechargeFrameMeter.SetMultColour(0, 0, 0.3, 0.54);
        rechargeFrameMeter.playOnce('frame');
        rechargeMeter = new AnimatedBackground(recharge, url, () => {});
      }
      rechargeMeter.SetMultColour(0, 0, 0.4, 0.64);
      rechargeMeter.setPercent('recharge', value);
      rechargeFrame.hidden = false;
      recharge.hidden = false;
      return;
    }
    rechargeFrame.hidden = true;
    if (previous < 1 && rechargeMeter) {
      rechargeMeter.SetMultColour(1, 1, 1, 1);
      rechargeMeter.playOnce('frame_pst', () => {
        recharge.hidden = true;
      });
    } else {
      recharge.hidden = true;
    }
  };
  const updateRecharge = (percent: SlotItem['rechargePercent']) => {
    stopRecharge?.();
    stopRecharge = undefined;
    rechargeFrame.hidden = true;
    recharge.hidden = true;
    if (percent) {
      let previous = 1;
      stopRecharge = createRenderEffect(() => {
        const value = percent.get();
        const last = previous;
        previous = value;
        untrack(() => setChargePercent(value, last));
      });
    }
  };
  const updateSelection = () => {
    const selected = sameSlotAddress(options.selectedSlot?.() ?? null, options.slot.address);
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
  };
  const updateLabel = () => {
    const item = options.slot.getItem();
    const count = item?.count ?? 0;
    const durability = percentText(item?.durabilityPercent);
    const fresh = percentText(item?.freshnessPercent);
    const wet = item?.wet ?? false;
    button.setAttribute(
      'aria-label',
      item
        ? `${item.name}，数量 ${count}${durability ? `，耐久 ${durability}` : ''}${fresh ? `，新鲜度 ${fresh}` : ''}${wet ? '，潮湿' : ''}`
        : options.label,
    );
  };
  const renderAll = () => {
    const item = shown(options.slot.item.value);
    updateItem(item);
    updateQuantity();
    updateDurability(item?.durabilityPercent);
    updateFreshness(item?.freshnessPercent);
    updateWetness(item?.wet ?? false);
    updateRecharge(item?.rechargePercent);
    updateSelection();
    updateLabel();
  };

  const bindItem = (item: SlotItem | null, previous: SlotItem | null) => {
    if (!sameAppearance(item, previous)) {
      updateItem(item);
    }
    if (item?.tile && item.tile === previous?.tile) {
      return;
    }
    stopItemValues.forEach(stop => stop());
    stopItemValues = [];
    // A live item's tile declaration is the inst's own; the UI creates no value state of its own.
    const present = (next: SlotItem | null, last: SlotItem | null) => {
      if (next?.icon !== last?.icon || next?.atlas !== last?.atlas) {
        updateItem(next);
      }
      if (next?.count !== last?.count || !last) {
        updateQuantity();
      }
      if (next?.durabilityPercent !== last?.durabilityPercent || !last) {
        updateDurability(next?.durabilityPercent);
      }
      if (next?.freshnessPercent !== last?.freshnessPercent || !last) {
        updateFreshness(next?.freshnessPercent);
      }
      if (next?.wet !== last?.wet || !last) {
        updateWetness(next?.wet ?? false);
      }
      if (next?.rechargePercent !== last?.rechargePercent || !last) {
        updateRecharge(next?.rechargePercent);
      }
    };
    const tile = item?.tile;
    if (item && tile) {
      let last: SlotItem | null = null;
      const update = () => {
        const next = slotItemWithTile(item, tile.value);
        present(next, last);
        last = next;
      };
      stopItemValues.push(
        createRenderEffect(() => {
          tile.get();
          untrack(update);
        }),
      );
    } else {
      present(item, previous?.tile ? null : previous);
    }
  };

  button.addEventListener('click', event => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    // Selection runs first so a placeable item can claim the click for placement
    // instead of being picked up for a transfer.
    if (options.onSelect?.(options.slot)) {
      return;
    }
    const result = slotTransferController.click(event, options.slot);
    if (result.request) {
      options.onTransfer?.(result.request);
    }
  });
  button.addEventListener('contextmenu', event => {
    event.preventDefault();
    secondaryInput.set({ shiftKey: event.shiftKey });
  });
  button.addEventListener('pointerdown', event => {
    slotTransferController.begin(event, options.slot);
  });
  button.addEventListener('pointermove', event => {
    slotTransferController.move(event);
  });
  button.addEventListener('pointerup', event => {
    const result = slotTransferController.end(event);
    if (result.dragged) {
      suppressNextClick = true;
    }
    if (result.request) {
      options.onTransfer?.(result.request);
    }
  });
  button.addEventListener('pointercancel', event => {
    slotTransferController.cancel(event);
  });

  return {
    button,
    connect() {
      if (stopSubscriptions) {
        return;
      }
      stopSubscriptions = [];
      const contextMenu = bindSlotContextMenuInput(secondaryInput, options.slot);
      let handledRequest = contextMenu.request.value;
      const stopRequests = createRenderEffect(() => {
        const request = contextMenu.request.get();
        if (request === handledRequest) {
          return;
        }
        handledRequest = request;
        if (request) {
          untrack(() => options.onContextMenu?.(request));
        }
      });
      stopContextMenu = () => {
        stopRequests();
        contextMenu.dispose();
      };
      unregister = slotTransferController.register(options.slot, button);
      renderAll();
      let boundItem: SlotItem | null = null;
      stopSubscriptions.push(
        createRenderEffect(() => {
          const item = options.slot.item.get();
          const previous = boundItem;
          boundItem = item;
          untrack(() => bindItem(item, previous));
        }),
      );
      stopSubscriptions.push(createEffect(updateSelection), createEffect(updateLabel));
    },
    disconnect() {
      receiveAnimation.cancel();
      stopContextMenu?.();
      stopContextMenu = undefined;
      stopSubscriptions?.forEach(stop => stop());
      stopSubscriptions = undefined;
      stopItemValues.forEach(stop => stop());
      stopItemValues = [];
      freshnessMeter?.dispose();
      freshnessMeter = undefined;
      wetnessMeter?.dispose();
      wetnessMeter = undefined;
      stopRecharge?.();
      stopRecharge = undefined;
      rechargeFrameMeter?.dispose();
      rechargeFrameMeter = undefined;
      rechargeMeter?.dispose();
      rechargeMeter = undefined;
      unregister?.();
      unregister = undefined;
    },
    animateReceive(source, amount) {
      updateItem(options.slot.item.value);
      receiveAnimation.receive(source, amount);
    },
    cancelReceiveAnimation() {
      receiveAnimation.cancel();
    },
    refresh() {
      if (!options.backgroundAtlas) {
        button.querySelector<HTMLImageElement>('.inventory-slot__background')!.src = options.backgroundUrl();
      }
      renderAll();
    },
  };
}
