import type { LuaFn } from './luaFn';
import type { Vector3 } from 'three';
import { createSignal, readonlySignal } from '../../signals/src';

export interface TraderInst {
  hasTag(tag: string): boolean;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  readonly components?: {
    readonly inventoryitem?: { readonly owner?: unknown };
    readonly health?: { IsDead(): boolean };
    readonly sleeper?: { IsAsleep(): boolean };
    readonly inventory?: {
      CanAcceptCount?(item: TradeItem): number;
      GiveItem(item: TradeItem, source?: Vector3): boolean;
    };
  };
  readonly sg?: { hasStateTag(tag: string): boolean };
  PushEvent?(name: string, data: unknown): void;
}

export interface TradeItem {
  readonly prefab: string;
  readonly components?: {
    itemmimic?: object;
    readonly inventoryitem?: { readonly owner?: unknown };
    readonly stackable?: { readonly stacksize: number };
    edible?: import('./edible').Edible;
    fertilizer?: import('./fertilizer').Fertilizer;
    bathbomb?: import('./bathbomb').BathBomb;
    repairer?: import('./repairer').Repairer;
    shaver?: import('./shaver').Shaver;
    fuel?: import('./fuel').Fuel;
    tradable?: import('./tradable').Tradable;
  };
  readonly isRemoved?: boolean;
  GetIsWet?(): boolean;
  hasTag(tag: string): boolean;
}

/** abletoaccepttest returns Lua's `false, reason` as `{ ok: false, reason }`. */
export type TradeAcceptance = { ok: true } | { ok: false; reason?: string };

export type TraderAbleToAcceptTestFn<Inst, Item, Giver> = LuaFn<
  [inst: Inst, item: Item, giver: Giver | undefined, count: number | undefined],
  TradeAcceptance
>;
export type TraderAcceptTestFn<Inst, Item, Giver> = LuaFn<
  [inst: Inst, item: Item, giver: Giver | undefined, count: number | undefined],
  boolean
>;
export type TraderOnAcceptFn<Inst, Item, Giver> = LuaFn<
  [inst: Inst, giver: Giver | undefined, item: Item, count: number]
>;
export type TraderOnRefuseFn<Inst, Item, Giver> = LuaFn<[inst: Inst, giver: Giver | undefined, item: Item]>;

interface TraderTags {
  readonly inst: TraderInst;
  readonly isEnabled: boolean;
  readonly acceptnontradable: boolean;
}

interface TradeAction {
  readonly action: string;
  readonly target?: object;
}

interface TradeActor {
  getBufferedAction?(): TradeAction | null | undefined;
  readonly components?: {
    readonly playercontroller?: {
      readonly bufferedAction?: TradeAction;
      GetRemoteInteraction?(): readonly [string | undefined, object | undefined];
    };
  };
}

/** The player's inventory owns both splitting a stack and detaching the last item. */
interface TradeSource<Item> {
  getPosition(): Vector3;
  readonly components: {
    readonly inventory: { RemoveItem(item: Item, count: number): Removable<Item> | null };
  };
}

type Removable<Item> = Item & { remove(): boolean };

type Take<Item> = (deleteItem: boolean) => boolean | Item;
type Gift<Item, Giver> =
  | [giver: (Giver & TradeSource<Item>) | undefined, item: Item, count?: number]
  | [item: Item, take: Take<Item>, giver?: Giver];

function usesTake<Item, Giver>(args: Gift<Item, Giver>): args is [Item, Take<Item>, Giver?] {
  return typeof args[1] === 'function';
}

// Without an inventory, only an already detached whole item can change hands.
function unownedGift<Item extends TradeItem>(item: Item, count: number): Removable<Item> | undefined {
  if (
    item.isRemoved ||
    item.components?.inventoryitem?.owner != null ||
    (item.components?.stackable?.stacksize ?? 1) !== count
  ) {
    return undefined;
  }
  return isRemovable(item) ? item : undefined;
}

function isRemovable<Item extends TradeItem>(item: Item): item is Removable<Item> {
  return 'remove' in item && typeof item.remove === 'function';
}

/** Lua 1-13. */
function onenabled(self: TraderTags, enabled: boolean): void {
  if (
    // Lua 2: enabled
    enabled
  ) {
    // Lua 3: self.inst:AddTag("trader")
    self.inst.addTag('trader');
    if (
      // Lua 4: self.acceptnontradable
      self.acceptnontradable
    ) {
      // Lua 5: self.inst:AddTag("alltrader")
      self.inst.addTag('alltrader');
    }
  } else {
    // Lua 8: self.inst:RemoveTag("trader")
    self.inst.removeTag('trader');
    if (
      // Lua 9: self.acceptnontradable
      self.acceptnontradable
    ) {
      // Lua 10: self.inst:RemoveTag("alltrader")
      self.inst.removeTag('alltrader');
    }
  }
}

/** Lua 15-23. */
function onacceptnontradable(self: TraderTags, acceptnontradable: boolean): void {
  if (
    // Lua 16: self.enabled
    self.isEnabled
  ) {
    if (
      // Lua 17: acceptnontradable
      acceptnontradable
    ) {
      // Lua 18: self.inst:AddTag("alltrader")
      self.inst.addTag('alltrader');
    } else {
      // Lua 20: self.inst:RemoveTag("alltrader")
      self.inst.removeTag('alltrader');
    }
  }
}

/**
 * Lua 25-44: components/trader.lua `Trader`.
 * Property setters (Lua 41-44): `enabled` → `onenabled`, `acceptnontradable` → `onacceptnontradable`. Lua runs the setter after each assignment of the
 * property (`fn(self, value, old)`), including the constructor's first one.
 */
export class Trader<Item extends TradeItem = TradeItem, Giver = unknown, Inst extends TraderInst = TraderInst> {
  readonly inst: Inst;
  private readonly enabledState = createSignal(true);
  readonly enabled = readonlySignal(this.enabledState);
  private removed = false;
  private acceptsAll = false;
  deleteitemonaccept: boolean;
  acceptsmimics?: boolean;
  private acceptstacks?: boolean;
  private abletoaccepttest?: TraderAbleToAcceptTestFn<Inst, Item, Giver>;
  private test?: TraderAcceptTestFn<Inst, Item, Giver>;
  private onaccept?: TraderOnAcceptFn<Inst, Item, Giver>;
  private onrefuse?: TraderOnRefuseFn<Inst, Item, Giver>;

  constructor(inst: Inst) {
    // Lua 26: self.inst = inst
    this.inst = inst;
    // Lua 27: self.enabled = true
    this.setEnabled(true);
    // Lua 28: self.deleteitemonaccept = true
    this.deleteitemonaccept = true;
    // Lua 29: self.acceptnontradable = false
    this.acceptnontradable = false;
    // Lua 30: self.test = nil
    this.test = undefined;
    // Lua 31: self.abletoaccepttest = nil
    this.abletoaccepttest = undefined;
    // Lua 33: self.acceptstacks = nil
    this.acceptstacks = undefined;
  }

  get isEnabled(): boolean {
    return this.enabledState.value;
  }

  private setEnabled(enabled: boolean): void {
    this.enabledState.set(enabled);
    if (!this.removed) {
      onenabled(this, enabled);
    }
  }

  get acceptnontradable(): boolean {
    return this.acceptsAll;
  }

  set acceptnontradable(value: boolean) {
    this.acceptsAll = value;
    if (!this.removed) {
      onacceptnontradable(this, value);
    }
  }

  get acceptsNonTradable(): boolean {
    return this.acceptnontradable;
  }

  set acceptsNonTradable(value: boolean) {
    this.acceptnontradable = value;
  }

  dispose(): void {
    this.OnRemoveFromEntity();
  }

  /** Lua 46-49. */
  OnRemoveFromEntity(): void {
    this.removed = true;
    // Lua 47: self.inst:RemoveTag("trader")
    this.inst.removeTag('trader');
    // Lua 48: self.inst:RemoveTag("alltrader")
    this.inst.removeTag('alltrader');
  }

  /** Lua 51-65. */
  IsTryingToTradeWithMe(inst: TradeActor): boolean {
    // Lua 52: local target
    let target: object | undefined;
    const controller = inst.components?.playercontroller;
    // Lua 53: local act = inst:GetBufferedAction()
    const buffered = inst.getBufferedAction ? inst.getBufferedAction() : controller?.bufferedAction;
    let act: string | undefined;
    if (
      // Lua 54: act
      buffered
    ) {
      // Lua 55: target = act.target
      target = buffered.target;
      // Lua 56: act = act.action
      act = buffered.action;
    } else if (
      // Lua 57: inst.components.playercontroller
      controller?.GetRemoteInteraction
    ) {
      // Lua 58: act, target = inst.components.playercontroller:GetRemoteInteraction()
      [act, target] = controller.GetRemoteInteraction();
    }
    // Lua 60-64: target == self.inst and a GIVE action.
    return target === this.inst && (act === 'GIVE' || act === 'GIVEALLTOPLAYER' || act === 'GIVETOPLAYER');
  }

  /** Lua 67-69. */
  IsAcceptingStacks(): boolean | undefined {
    // Lua 68: return self.acceptstacks
    return this.acceptstacks;
  }

  /** Lua 71-73. */
  Enable(): void {
    // Lua 72: self.enabled = true
    this.setEnabled(true);
  }

  /** Lua 75-77. */
  Disable(): void {
    // Lua 76: self.enabled = false
    this.setEnabled(false);
  }

  /** Lua 81-83. */
  SetAcceptTest(fn: TraderAcceptTestFn<Inst, Item, Giver> | undefined): void {
    // Lua 82: self.test = fn
    this.test = fn;
  }

  /** Lua 87-89. */
  SetAbleToAcceptTest(fn: TraderAbleToAcceptTestFn<Inst, Item, Giver> | undefined): void {
    // Lua 88: self.abletoaccepttest = fn
    this.abletoaccepttest = fn;
  }

  /** Lua 91-93. */
  SetOnAccept(fn: TraderOnAcceptFn<Inst, Item, Giver> | undefined): void {
    // Lua 92: self.onaccept = fn
    this.onaccept = fn;
  }

  /** Lua 95-97. */
  SetOnRefuse(fn: TraderOnRefuseFn<Inst, Item, Giver> | undefined): void {
    // Lua 96: self.onrefuse = fn
    this.onrefuse = fn;
  }

  /** Lua 99-101. */
  SetAcceptStacks(): void {
    // Lua 100: self.acceptstacks = true
    this.acceptstacks = true;
  }

  /** Lua 104-121. */
  AbleToAccept(item: Item | undefined, giver?: Giver, count?: number): TradeAcceptance {
    // Lua 105: local on_inventory = self.inst.components.inventoryitem ~= nil and self.inst.components.inventoryitem.owner ~= nil
    const on_inventory = this.inst.components?.inventoryitem?.owner != null;
    if (
      // Lua 107: not self.enabled or item == nil
      !this.isEnabled ||
      item === undefined
    ) {
      // Lua 108: return false
      return { ok: false };
    } else if (
      // Lua 109: not self.acceptsmimics and item.components.itemmimic
      !this.acceptsmimics &&
      item.components?.itemmimic
    ) {
      // Lua 110: return false, "ITEMMIMIC"
      return { ok: false, reason: 'ITEMMIMIC' };
    } else if (
      // Lua 111: self.abletoaccepttest ~= nil
      this.abletoaccepttest !== undefined
    ) {
      // Lua 112: return self.abletoaccepttest(self.inst, item, giver, count)
      return this.abletoaccepttest(this.inst, item, giver, count);
    } else if (
      // Lua 113: self.inst.components.health ~= nil and self.inst.components.health:IsDead()
      this.inst.components?.health !== undefined &&
      this.inst.components.health.IsDead()
    ) {
      // Lua 114: return false, "DEAD"
      return { ok: false, reason: 'DEAD' };
    } else if (
      // Lua 115: (self.inst.components.sleeper ~= nil and self.inst.components.sleeper:IsAsleep()) and not on_inventory
      this.inst.components?.sleeper !== undefined &&
      this.inst.components.sleeper.IsAsleep() &&
      !on_inventory
    ) {
      // Lua 116: return false, "SLEEPING"
      return { ok: false, reason: 'SLEEPING' };
    } else if (
      // Lua 117: self.inst.sg ~= nil and self.inst.sg:HasStateTag("busy") and not on_inventory
      this.inst.sg !== undefined &&
      this.inst.sg.hasStateTag('busy') &&
      !on_inventory
    ) {
      // Lua 118: return false, "BUSY"
      return { ok: false, reason: 'BUSY' };
    }
    // Lua 120: return true
    return { ok: true };
  }

  /** Lua 125-127. */
  WantsToAccept(item: Item, giver?: Giver, count?: number): boolean {
    // Lua 126: return self.enabled and (not self.test or self.test(self.inst, item, giver, count))
    return this.isEnabled && (!this.test || this.test(this.inst, item, giver, count));
  }

  /** Lua 129-164. */
  AcceptGift(giver: Giver & TradeSource<Item>, item: Item, count?: number): boolean;
  /** archive_props.lua:889 gives a freshly spawned gem without a giver. */
  AcceptGift(giver: undefined, item: Removable<Item>, count?: number): boolean;
  /** Existing callers can supply the owner operation directly. It also handles deletion. */
  AcceptGift(item: Item, take: Take<Item>, giver?: Giver): boolean;
  AcceptGift(...args: Gift<Item, Giver>): boolean {
    const delegated = usesTake(args);
    const giver = delegated ? args[2] : args[0];
    let item = delegated ? args[0] : args[1];
    let count = delegated ? undefined : args[2];
    if (
      // Lua 130: not self:AbleToAccept(item, giver, count)
      !this.AbleToAccept(item, giver, count).ok
    ) {
      // Lua 131: return false
      return false;
    }
    if (
      // Lua 134: self:WantsToAccept(item, giver, count)
      this.WantsToAccept(item, giver, count)
    ) {
      // Lua 135: count = count or 1
      count = count ?? 1;
      // Lua 137-144: stackable:Get(count) or inventoryitem:RemoveFromOwner(true), then item:Remove().
      if (delegated) {
        const taken = args[1](this.deleteitemonaccept);
        if (!taken) {
          return false;
        }
        if (typeof taken === 'object') {
          item = taken;
        }
      } else {
        const [source, offered] = args;
        const taken = source ? source.components.inventory.RemoveItem(offered, count) : unownedGift(offered, count);
        if (!taken) {
          return false;
        }
        item = taken;
        if (this.deleteitemonaccept) {
          taken.remove();
        }
      }
      // Lua 145-148: detached items have no prevslot or prevcontainer in this inventory.
      if (!this.deleteitemonaccept && this.inst.components?.inventory) {
        const source = delegated ? undefined : args[0]?.getPosition();
        this.inst.components.inventory.GiveItem(item, source);
      }
      if (
        // Lua 151: self.onaccept ~= nil
        this.onaccept !== undefined
      ) {
        // Lua 152: self.onaccept(self.inst, giver, item, count)
        this.onaccept(this.inst, giver, item, count);
      }
      // Lua 155: self.inst:PushEvent("trade", { giver = giver, item = item })
      this.inst.PushEvent?.('trade', { giver, item });
      // Lua 157: return true
      return true;
    } else {
      if (
        // Lua 159: self.onrefuse ~= nil
        this.onrefuse !== undefined
      ) {
        // Lua 160: self.onrefuse(self.inst, giver, item)
        this.onrefuse(this.inst, giver, item);
      }
      // Lua 162: return false
      return false;
    }
  }

  /** Lua 166-168. */
  GetDebugString(): string {
    // Lua 167: return self.enabled and "true" or "false"
    return this.isEnabled ? 'true' : 'false';
  }
}
