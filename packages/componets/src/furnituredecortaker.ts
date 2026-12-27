import { createMemo, createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';
import type { ItemEntity } from '../../inventory/src/entity';
import type { NewEnts, PrefabInstance } from '../../prefab/src/prefabInstance';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import type { LuaFn } from './luaFn';

/** Any entity, whatever its sprite and components. */
type AnyEntity = NonNullable<ReturnType<NewEnts>>;

/** Lua's `able, reason`. */
export type AbleToAcceptDecorResult = readonly [able: boolean, reason?: string];
export type AbleToAcceptDecorTest<Inst> = LuaFn<
  [inst: Inst, item: ItemEntity, giver: AnyEntity | undefined],
  AbleToAcceptDecorResult
>;
export type OnDecorGivenFn<Inst> = LuaFn<[inst: Inst, item: ItemEntity, giver: AnyEntity | undefined]>;
/** `item` is absent when the decor was removed while on the furniture. */
export type OnDecorTakenFn<Inst> = LuaFn<[inst: Inst, item: ItemEntity | undefined]>;

/** The saved entity ID of the decor item, which Lua writes as its GUID. */
export interface FurnitureDecorTakerSave {
  readonly item_guid: string;
}

const FURNITUREDECORTAKER: readonly string[] = Object.freeze(['furnituredecortaker']);

function isItemEntity(entity: AnyEntity): entity is AnyEntity & ItemEntity {
  return 'inventoryitem' in entity.components;
}

/** Lua 9-15. A setter and not a derived tag: RemoveComponent leaves "hasfurnituredecoritem" on the entity. */
function ondecoritem(self: { readonly inst: PrefabInstance }, decoritem: ItemEntity | undefined): void {
  if (
    // Lua 10: decoritem
    decoritem
  ) {
    // Lua 11: self.inst:AddTag("hasfurnituredecoritem")
    self.inst.addTag('hasfurnituredecoritem');
  } else {
    // Lua 13: self.inst:RemoveTag("hasfurnituredecoritem")
    self.inst.removeTag('hasfurnituredecoritem');
  }
}

/** Lua 17-53: components/furnituredecortaker.lua `FurnitureDecorTaker`: the furniture a decor item is placed on. */
export class FurnitureDecorTaker<Inst extends PrefabInstance = PrefabInstance> implements DerivedTags {
  readonly inst: Inst;
  // Lua 19: self.enabled = true
  private readonly enabledState = createSignal(true);
  /** Lua 1-7 onenabled. OnRemoveFromEntity (Lua 55-57) drops the same tag, as removing the component does here. */
  readonly derivedTags: ReadonlySignal<readonly string[]> = readonlySignal(
    createMemo(() => (this.enabledState.get() ? FURNITUREDECORTAKER : NO_TAGS)),
  );
  private decorItem?: ItemEntity;
  abletoaccepttest?: AbleToAcceptDecorTest<Inst>;
  ondecorgiven?: OnDecorGivenFn<Inst>;
  ondecortaken?: OnDecorTakenFn<Inst>;

  constructor(inst: Inst) {
    // Lua 18: self.inst = inst
    this.inst = inst;
    // Lua 20: self.decor_item = nil
    this.decor_item = undefined;
  }

  get enabled(): boolean {
    return this.enabledState.value;
  }
  private set enabled(enabled: boolean) {
    this.enabledState.set(enabled);
  }

  get decor_item(): ItemEntity | undefined {
    return this.decorItem;
  }
  private set decor_item(decor_item: ItemEntity | undefined) {
    this.decorItem = decor_item;
    ondecoritem(this, decor_item);
  }

  /** Lua 26-32. */
  private readonly _on_decor_item_removed = (): void => {
    // Lua 27-28: self.ondecortaken(self.inst, nil)
    this.ondecortaken?.(this.inst, undefined);
    // Lua 30: self.decor_item = nil
    this.decor_item = undefined;
    // Lua 31: self.enabled = true
    this.enabled = true;
  };

  /** Lua 33-47. */
  private readonly _on_decor_item_picked_up = (): void => {
    if (
      // Lua 34: self.decor_item
      this.decor_item
    ) {
      // Lua 35: self.inst:RemoveEventCallback("onremove", self._on_decor_item_removed, self.decor_item)
      this.inst.RemoveEventCallback('onremove', this._on_decor_item_removed, this.decor_item);
      // Lua 36: self.inst:RemoveEventCallback("onpickup", self._on_decor_item_picked_up, self.decor_item)
      this.inst.RemoveEventCallback('onpickup', this._on_decor_item_picked_up, this.decor_item);
      // Lua 37: self.inst:RemoveEventCallback("onputininventory", self._on_decor_item_picked_up, self.decor_item)
      this.inst.RemoveEventCallback('onputininventory', this._on_decor_item_picked_up, this.decor_item);
      // Lua 38-39: self.decor_item.components.furnituredecor:TakeOffFurniture(self.inst)
      this.decor_item.components.furnituredecor?.TakeOffFurniture(this.inst);
    }
    // Lua 42-43: self.ondecortaken(self.inst, self.decor_item)
    this.ondecortaken?.(this.inst, this.decor_item);
    // Lua 45: self.decor_item = nil
    this.decor_item = undefined;
    // Lua 46: self.enabled = true
    this.enabled = true;
  };

  /** Lua 59-63. */
  SetEnabled(enabled: boolean): void {
    if (
      // Lua 60: self.enabled ~= enabled
      this.enabled !== enabled
    ) {
      // Lua 61: self.enabled = enabled
      this.enabled = enabled;
    }
  }

  /** Lua 65-73. */
  AbleToAcceptDecor(item: ItemEntity | undefined, giver?: AnyEntity): AbleToAcceptDecorResult {
    if (
      // Lua 66: not item or not self.enabled
      !item ||
      !this.enabled
    ) {
      // Lua 67: return false
      return [false];
    } else if (
      // Lua 68: self.abletoaccepttest
      this.abletoaccepttest
    ) {
      // Lua 69: return self.abletoaccepttest(self.inst, item, giver)
      return this.abletoaccepttest(this.inst, item, giver);
    } else {
      // Lua 71: return true
      return [true];
    }
  }

  /** Lua 75-100. */
  AcceptDecor(item: ItemEntity, giver?: AnyEntity): boolean {
    // Lua 76: local stackable = item.components.stackable
    const stackable = item.components.stackable;
    if (
      // Lua 77: stackable and stackable:IsStack()
      stackable.IsStack()
    ) {
      // Lua 78: item = stackable:Get()
      item = stackable.Get();
    } else {
      // Lua 80: item.components.inventoryitem:RemoveFromOwner(true)
      item.components.inventoryitem.RemoveFromOwner(true);
    }
    // Lua 83-84: self.ondecorgiven(self.inst, item, giver)
    this.ondecorgiven?.(this.inst, item, giver);
    // Lua 87: self.decor_item = item
    this.decor_item = item;
    // Lua 88: self.enabled = false
    this.enabled = false;
    // Lua 90: self.inst:ListenForEvent("onremove", self._on_decor_item_removed, item)
    this.inst.ListenForEvent('onremove', this._on_decor_item_removed, item);
    // Lua 91: self.inst:ListenForEvent("onpickup", self._on_decor_item_picked_up, item)
    this.inst.ListenForEvent('onpickup', this._on_decor_item_picked_up, item);
    // Lua 92: self.inst:ListenForEvent("onputininventory", self._on_decor_item_picked_up, item)
    this.inst.ListenForEvent('onputininventory', this._on_decor_item_picked_up, item);
    // Lua 94: local item_furnituredecor = item.components.furnituredecor
    const item_furnituredecor = item.components.furnituredecor;
    // Lua 95-96: item_furnituredecor:PutOnFurniture(self.inst)
    item_furnituredecor?.PutOnFurniture(this.inst);
    // Lua 99: return true
    return true;
  }

  /** Lua 102-121. */
  TakeItem(): ItemEntity | undefined {
    // Lua 103: local decor_item = self.decor_item
    const decor_item = this.decor_item;
    if (
      // Lua 104: decor_item
      decor_item
    ) {
      // Lua 105: self.decor_item = nil
      this.decor_item = undefined;
      // Lua 106: self.enabled = true
      this.enabled = true;
      // Lua 107: self.inst:RemoveEventCallback("onremove", self._on_decor_item_removed, decor_item)
      this.inst.RemoveEventCallback('onremove', this._on_decor_item_removed, decor_item);
      // Lua 108: self.inst:RemoveEventCallback("onpickup", self._on_decor_item_picked_up, decor_item)
      this.inst.RemoveEventCallback('onpickup', this._on_decor_item_picked_up, decor_item);
      // Lua 109: self.inst:RemoveEventCallback("onputininventory", self._on_decor_item_picked_up, decor_item)
      this.inst.RemoveEventCallback('onputininventory', this._on_decor_item_picked_up, decor_item);
      if (
        // Lua 111: decor_item.components.furnituredecor and decor_item:IsValid()
        decor_item.components.furnituredecor &&
        decor_item.isValid()
      ) {
        // Lua 112: decor_item.components.furnituredecor:TakeOffFurniture(self.inst)
        decor_item.components.furnituredecor.TakeOffFurniture(this.inst);
      }
      // Lua 115-116: self.ondecortaken(self.inst, decor_item)
      this.ondecortaken?.(this.inst, decor_item);
    }
    // Lua 120: return decor_item
    return decor_item;
  }

  /** Lua 124-131. */
  OnSave(): FurnitureDecorTakerSave | undefined {
    if (
      // Lua 125: not self.decor_item
      !this.decor_item
    ) {
      // Lua 126: return
      return undefined;
    }
    // Lua 129: local item_guid = self.decor_item.GUID
    const item_guid = this.decor_item.id;
    // Lua 130: return {item_guid = item_guid}, {item_guid}. Every entity is saved under its ID, so no reference list.
    return { item_guid };
  }

  /** Lua 133-140. */
  LoadPostPass(ents: NewEnts, data: Partial<FurnitureDecorTakerSave>): void {
    if (
      // Lua 134: data and data.item_guid
      data.item_guid !== undefined
    ) {
      // Lua 135: local decor_item_data = ents[data.item_guid]
      const decor_item = ents(data.item_guid);
      if (
        // Lua 136: decor_item_data
        decor_item &&
        isItemEntity(decor_item)
      ) {
        // Lua 137: self:AcceptDecor(decor_item_data.entity)
        this.AcceptDecor(decor_item);
      }
    }
  }

  /** Lua 143-145. */
  GetDebugString(): string {
    // Lua 144: return "Can Take: "..((self.enabled and "True") or "False")
    return `Can Take: ${this.enabled ? 'True' : 'False'}`;
  }
}
