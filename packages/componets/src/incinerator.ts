import type { LuaFn } from './luaFn';

/** A sound path, or a function of (item, doer) that returns one, as FunctionOrValue reads it. */
type ItemSound = string | LuaFn<[item: IncineratorItem, doer: unknown], string>;

/** An item in the incinerator's container, as ShouldIncinerateItem and OnPreDestroyItemCallbackFn read it. */
export interface IncineratorItem {
  readonly prefab: string;
  hasTag(tag: string): boolean;
  /** item.incineratesound. */
  readonly incineratesound?: ItemSound;
  readonly components: {
    readonly container?: { IsEmpty(): boolean };
    readonly health?: { readonly murdersound?: ItemSound };
    readonly murderable?: { readonly murdersound?: ItemSound };
    readonly stackable?: { StackSize(): number };
    readonly combat?: object;
  };
  PushEvent?(name: string, data?: unknown): void;
}

/** The incinerating doer, which hears what it murdered. */
export interface IncineratorDoer {
  PushEvent?(name: string, data?: unknown): void;
}

/** The entity with the incinerator: its container destroys the contents, and its emitter plays their death sounds. */
export interface IncineratorInst<Item extends IncineratorItem = IncineratorItem> {
  readonly SoundEmitter?: { PlaySound(path: string): void };
  readonly components: {
    readonly container?: {
      DestroyContentsConditionally(
        filterfn: ((inst: unknown, item: Item) => boolean) | undefined,
        onpredestroyitemcallbackfn?: (inst: unknown, item: Item) => void,
      ): void;
    };
  };
}

export type ShouldIncinerateItemFn<Inst, Item> = LuaFn<[inst: Inst, item: Item], boolean>;

/** incinerator.lua. */
export class Incinerator<Inst extends IncineratorInst<Item>, Item extends IncineratorItem = IncineratorItem> {
  readonly inst: Inst;
  onincineratefn?: LuaFn<[inst: Inst], void>;
  shouldincinerateitemfn?: ShouldIncinerateItemFn<Inst, Item>;
  /** Set only while Incinerate runs, as OnPreDestroyItemCallbackFn reads it. */
  incinerate_doer?: IncineratorDoer;

  constructor(inst: Inst) {
    this.inst = inst;
  }

  SetOnIncinerateFn(fn: LuaFn<[inst: Inst], void> | undefined): void {
    this.onincineratefn = fn;
  }
  SetShouldIncinerateItemFn(fn: ShouldIncinerateItemFn<Inst, Item> | undefined): void {
    this.shouldincinerateitemfn = fn;
  }

  /**
   * Incinerator.OnPreDestroyItemCallbackFn: the incinerator plays the item's incinerate or murder sound, the item hears
   * it is incinerated, and a doer hears it murdered a living item (and killed one with combat).
   */
  private OnPreDestroyItemCallbackFn(item: Item): void {
    const doer = this.incinerate_doer;
    const { health, murderable, stackable, combat } = item.components;
    const sound = item.incineratesound ?? health?.murdersound ?? murderable?.murdersound;
    if (sound !== undefined) {
      this.inst.SoundEmitter!.PlaySound(typeof sound === 'string' ? sound : sound(item, doer));
    }
    item.PushEvent?.('onincinerated', { incinerator: this.inst, doer });
    if (doer && (health || murderable)) {
      const stackmult = stackable?.StackSize() ?? 1;
      doer.PushEvent?.('murdered', { victim: item, stackmult, incinerated: true });
      if (combat) {
        doer.PushEvent?.('killed', { victim: item, stackmult, incinerated: true });
      }
    }
  }

  Incinerate(doer?: IncineratorDoer): boolean {
    const container = this.inst.components.container;
    if (!container) {
      return false;
    }
    this.incinerate_doer = doer;
    const filter = this.shouldincinerateitemfn;
    container.DestroyContentsConditionally(filter && ((_inst, item) => filter(this.inst, item)), (_inst, item) =>
      this.OnPreDestroyItemCallbackFn(item),
    );
    this.onincineratefn?.(this.inst);
    this.incinerate_doer = undefined;
    return true;
  }

  ShouldIncinerateItem(item: Item): boolean {
    return this.shouldincinerateitemfn ? this.shouldincinerateitemfn(this.inst, item) : true;
  }
}
