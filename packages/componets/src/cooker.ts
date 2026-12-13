import type { LuaFn } from './luaFn';

/** The entity whose SoundEmitter plays the cook sound: the cooker, or whoever holds a held cooker. */
export interface CookerSoundInst {
  readonly SoundEmitter?: { PlaySound(path: string): void };
}

/** What components/cooker.lua reads from its inst: tags, an emptied fuel, and the holder of a held cooker. */
export interface CookerInst extends CookerSoundInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  hasTag(tag: string): boolean;
  readonly components: {
    readonly fueled?: { IsEmpty(): boolean };
    readonly inventoryitem?: { GetGrandOwner(): object | null };
  };
}

/** The cooked item: its cookable makes the product, and it is removed once cooked. */
export interface CookerItem<Cooker = unknown, Chef = unknown, Product = unknown> {
  readonly components: {
    readonly cookable?: { Cook(cooker: Cooker, chef: Chef): Product };
    readonly burnable?: { IsBurning(): boolean };
    readonly projectile?: { IsThrown(): boolean };
  };
  /** EntityScript:Remove. */
  remove(): unknown;
}

/** The chef: an expert chef may cook on a dangerous cooker. */
export interface CookerChef {
  hasTag(tag: string): boolean;
}

const COOK_SOUND = 'dontstarve/wilson/cook';

/**
 * components/cooker.lua, from `pnpm extract:lua --scaffold components/cooker.lua`: a fire or furnace an item's cookable
 * cooks on. CookItem makes the product and removes the item; the caller (actions.lua's COOK) places or gives the
 * product. ProfileStatsAdd is not ported.
 */
export class Cooker<
  Inst extends CookerInst = CookerInst,
  Chef extends CookerChef | undefined = CookerChef | undefined,
  Product = unknown,
  Item extends CookerItem<Inst, Chef, Product> = CookerItem<Inst, Chef, Product>,
> {
  readonly inst: Inst;
  /** cooker.oncookitem(item, newitem), before the cook sound. */
  oncookitem?: LuaFn<[item: Item, newitem: Product]>;
  /** cooker.oncookfn(inst, newitem, chef), after the cook sound. */
  oncookfn?: LuaFn<[inst: Inst, newitem: Product, chef: Chef]>;

  constructor(inst: Inst) {
    this.inst = inst;
    // V2C: recommended to explicitly add the tag to the prefab's pristine state as well.
    inst.addTag('cooker');
  }

  OnRemoveFromEntity(): void {
    this.inst.removeTag('cooker');
  }

  /** Held and canbepickedup are not checked: plenty of code puts such items in an inventory. */
  CanCook(item: Item | undefined, chef: Chef): item is Item {
    if (item === undefined || item.components.cookable === undefined) {
      return false;
    }
    if (this.inst.components.fueled?.IsEmpty()) {
      return false;
    }
    if (item.components.burnable?.IsBurning() || item.components.projectile?.IsThrown()) {
      return false;
    }
    // chef:HasTag is only read on a dangerous cooker, where Lua requires a chef.
    return !this.inst.hasTag('dangerouscooker') || chef!.hasTag('expertchef');
  }

  CookItem(item: Item | undefined, chef: Chef): Product | undefined {
    if (!this.CanCook(item, chef)) {
      return undefined;
    }
    const newitem = item.components.cookable!.Cook(this.inst, chef);
    this.oncookitem?.(item, newitem);

    const sound_inst: CookerSoundInst = this.inst.components.inventoryitem?.GetGrandOwner() ?? this.inst;
    sound_inst.SoundEmitter?.PlaySound(COOK_SOUND);

    this.oncookfn?.(this.inst, newitem, chef);

    item.remove();
    return newitem;
  }
}
