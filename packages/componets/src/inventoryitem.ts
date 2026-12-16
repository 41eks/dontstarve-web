import type { LuaFn } from './luaFn';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { LootLaunch } from './inventoryphysics';
import type { MiniMapEntity } from './minimapentity';
import {
  createMemo,
  createSignal,
  peekWorldContent,
  WorldContentKey,
  type Memo,
  type ReadonlySignal,
} from '../../signals/src';
import type { ComponentUpdates } from './componentUpdates';

export interface ItemPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
export interface InventoryActor {
  hasTag(tag: string): boolean;
  addTag?(tag: string): void;
  removeTag?(tag: string): void;
  getPosition(): import('three').Vector3;
  PushEvent(name: string, data: unknown): void;
}
/** Who picks the inst up: what OnPickup reads of it. */
export interface PickupGuy extends InventoryActor {
  /** The picker's own components: OnPickup burns its health with a smoldering item. */
  readonly components?: {
    readonly inventory?: unknown;
    readonly health?: { DoFireDamage(amount: number, doer?: undefined, instant?: boolean): void };
  };
}
/**
 * inventoryitem.owner: the entity holding the inst, whose child it is (owner:AddChild) — the player, a container's inst
 * such as a chest or a worn backpack, or a creature.
 */
export interface ItemHolder {
  /** owner.prefab, which an onputininventoryfn reads (gunpowder.lua OnPutInInv: a mole). */
  readonly prefab?: string;
  hasTag(tag: string): boolean;
  getPosition(): import('three').Vector3;
  PushEvent(name: string, data?: unknown): void;
  /** EntityScript:AddChild / RemoveChild: what the holder holds is its child. */
  AddChild(child: object): void;
  RemoveChild(child: object): void;
  /** The holder's own components; a holder that is itself an item (a backpack) has an inventoryitem. */
  readonly components?: object;
}

/** owner.components.inventoryitem, of a holder that is itself an item. */
function holderItem(owner: ItemHolder): { GetGrandOwner(): ItemHolder | null } | undefined {
  const item = owner.components && 'inventoryitem' in owner.components ? owner.components.inventoryitem : undefined;
  return item instanceof InventoryItem ? item : undefined;
}

export interface InventoryItemInstance {
  hasTag(tag: string): boolean;
  PushEvent(name: string, data: unknown): void;
  readonly transform: { readonly position: ReadonlyVector3; setPosition(x: number, y: number, z: number): void };
  readonly MiniMapEntity?: MiniMapEntity;
  readonly isRemoved?: boolean;
  /** The other components of the inst this one calls; `inventoryphysics` is inst.Physics in flight. */
  readonly components?: {
    readonly inventoryitem?: unknown;
    readonly inventoryphysics?: { readonly flying: boolean; Launch(launch: LootLaunch): void };
    readonly burnable?: { IsSmoldering(): boolean; StopSmoldering(): void };
    readonly propagator?: { Delay(time: number): void };
  };
  /** EntityScript:RemoveFromScene / ReturnToScene, for an inst that has a scene. */
  RemoveFromScene?(): void;
  ReturnToScene?(): void;
  /** The inst's sprite json: its skin, and the clip a prefab may derive its inventory image from. */
  readonly sprite: { readonly sprite: ReadonlySignal<InventoryItemSprite> };
  /** inst.inlimbo. */
  readonly inlimbo?: boolean;
  ListenForEvent?(event: string, fn: () => void): () => void;
  DoTaskInTime?(time: number, fn: () => void): unknown;
  /** inventoryitemmoisture:MakeMoistureAtLeast, for an inst with moisture. */
  MakeMoistureAtLeast?(min: number): void;
  /** inventoryitemmoisture:InheritMoisture, for an inst with moisture. */
  InheritMoisture?(moisture: number, iswet: boolean): void;
  setWet?(wet: boolean): boolean;
}

/**
 * The world inventoryitem's landing reaches: StartUpdatingComponent for the landing poll, and ocean_util.lua's
 * ShouldEntitySink and SinkEntity.
 */
export interface InventoryItemLandingWorld<Inst> {
  readonly componentUpdates: ComponentUpdates;
  ShouldEntitySink(inst: Inst, sinks: boolean): boolean;
  SinkEntity(inst: Inst): void;
}

export type InventoryItemOnPickupFn<Inst> = LuaFn<
  [inst: Inst, pickupguy: InventoryActor, src_pos?: ItemPosition],
  boolean | void
>;
export type InventoryItemOnPutInInventoryFn<Inst> = LuaFn<[inst: Inst, owner: ItemHolder]>;
/** inventoryitem.lua ondropfn(inst). */
export type InventoryItemOnDroppedFn<Inst> = LuaFn<[inst: Inst]>;

export interface InventoryImage {
  readonly icon: string;
  readonly atlas: string;
}
/** The prefab's or its skin's name and default inventory image. */
export interface InventoryAppearance extends InventoryImage {
  readonly name: string;
}
export interface InventoryItemSprite {
  readonly skinId?: string;
  readonly clip: { readonly name: string };
}

/** tuning.lua:3015 SMOTHER_DAMAGE. */
const SMOTHER_DAMAGE = 3;

// Not ported (Lua 1-39): the property setters that copy each field to replica.inventoryitem. There is one simulation and
// no replica; the UI derives the inst's tile from the signals below.

// /** Lua 1-3. */
// function onatlasname(self: unknown, atlasname: unknown): void {
//   void [self, atlasname];
//   // Lua 2: self.inst.replica.inventoryitem:SetAtlas(atlasname)
//   TODO<void>(2);
// }

// /** Lua 5-7. */
// function onimagename(self: unknown, imagename: unknown): void {
//   void [self, imagename];
//   // Lua 6: self.inst.replica.inventoryitem:SetImage(imagename)
//   TODO<void>(6);
// }

// /** Lua 9-11. */
// function onowner(self: unknown, owner: unknown): void {
//   void [self, owner];
//   // Lua 10: self.inst.replica.inventoryitem:SetOwner(owner)
//   TODO<void>(10);
// }

// /** Lua 13-15. */
// function oncanbepickedup(self: unknown, canbepickedup: unknown): void {
//   void [self, canbepickedup];
//   // Lua 14: self.inst.replica.inventoryitem:SetCanBePickedUp(canbepickedup)
//   TODO<void>(14);
// }

// /** Lua 17-19. */
// function oncangoincontainer(self: unknown, cangoincontainer: unknown): void {
//   void [self, cangoincontainer];
//   // Lua 18: self.inst.replica.inventoryitem:SetCanGoInContainer(cangoincontainer)
//   TODO<void>(18);
// }

// /** Lua 21-23. */
// function oncanonlygoinpocket(self: unknown, canonlygoinpocket: unknown): void {
//   void [self, canonlygoinpocket];
//   // Lua 22: self.inst.replica.inventoryitem:SetCanOnlyGoInPocket(canonlygoinpocket)
//   TODO<void>(22);
// }

// /** Lua 25-27. */
// function oncanonlygoinpocketorpocketcontainers(self: unknown, canonlygoinpocketorpocketcontainers: unknown): void {
//   void [self, canonlygoinpocketorpocketcontainers];
//   // Lua 26: self.inst.replica.inventoryitem:SetCanOnlyGoInPocketOrPocketContainers(canonlygoinpocketorpocketcontainers)
//   TODO<void>(26);
// }

// /** Lua 29-31. */
// function onislockedinslot(self: unknown, islockedinslot: unknown): void {
//   void [self, islockedinslot];
//   // Lua 30: self.inst.replica.inventoryitem:SetIsLockedInSlot(islockedinslot)
//   TODO<void>(30);
// }

// /** Lua 33-35. */
// function onisacidsizzling(self: unknown, isacidsizzling: unknown): void {
//   void [self, isacidsizzling];
//   // Lua 34: self.inst.replica.inventoryitem:SetIsAcidSizzling(isacidsizzling)
//   TODO<void>(34);
// }

// /** Lua 37-39. */
// function ongrabbableoverridetag(self: unknown, tag: unknown): void {
//   void [self, tag];
//   // Lua 38: self.inst.replica.inventoryitem:SetGrabbableOverrideTag(tag)
//   TODO<void>(38);
// }

// Not ported (Lua 41-46): nothing listens for the owner's stacksizechange; Stackable tells the holder's slot of the change.
// /** Lua 41-46. */
// function OnStackSizeChange(inst: unknown, data: unknown): void {
//   void [inst, data];
//   // Lua 42: local self = inst.components.inventoryitem
//   TODO<void>(42);
//   if (
//     // Lua 43: self.owner ~= nil
//     TODO<unknown>(43) !== undefined
//   ) {
//     // Lua 44: self.owner:PushEvent("stacksizechange", { item = inst, src_pos = data.src_pos, stacksize = data.stacksize, oldstacksize = data.oldstacksize })
//     TODO<void>(44);
//   }
// }

/** Lua 48-51. */
function OnEnterLimbo(self: { SetLanded(is_landed: boolean, should_poll_for_landing: boolean): void }): void {
  self.SetLanded(false, false);
}

/** Lua 53-56. */
function OnExitLimbo(self: { SetLanded(is_landed: boolean, should_poll_for_landing: boolean): void }): void {
  self.SetLanded(false, true);
}

/**
 * Lua 58-104: components/inventoryitem.lua `InventoryItem`. `Slot` is the project's: the holder's slot of the inst
 * (inventory/container:GetItemSlot), which the store holding it binds together with the owner.
 */
export class InventoryItem<Instance extends InventoryItemInstance, Owner extends ItemHolder, Slot = never> {
  // Lua 59: self.inst = inst
  readonly inst: Instance;
  // Lua 61: self.owner = nil
  private ownerValue: Owner | null = null;
  private slotValue: Slot | null = null;
  // Lua 62: self.canbepickedup = true
  canbepickedup = true;
  // Lua 63: self.canbepickedupalive = false
  canbepickedupalive = false;
  // Lua 64: self.onpickupfn = nil
  onpickupfn?: InventoryItemOnPickupFn<Instance>;
  onputininventoryfn?: InventoryItemOnPutInInventoryFn<Instance>;
  ondropfn?: InventoryItemOnDroppedFn<Instance>;
  // Not ported (Lua 65): only the profile stats of OnPickup read it. self.isnew = true
  // Lua 66: self.nobounce = false. A dropped inst is on the ground at once.
  nobounce = false;
  // Lua 67: self.cangoincontainer = true
  cangoincontainer = true;
  // Not ported (Lua 68-71): no ported container, slot or death rule reads them.
  //   self.canonlygoinpocket = false
  //   self.canonlygoinpocketorpocketcontainers = false
  //   self.islockedinslot = false
  //   self.keepondeath = false
  // Lua 72-73: self.atlasname = nil, self.imagename = nil
  private readonly imagename = createSignal<InventoryImage | undefined>(undefined);
  // Lua 74: self.trappable = true
  trappable = true;
  // Lua 75: self.sinks = false. The inst sinks in the ocean, not only off the map's passable ground.
  sinks = false;
  // Not ported (Lua 76-77): nothing ported reads them.
  //   self.droprandomdir = false
  //   self.isacidsizzling = false
  // Lua 78: self.grabbableoverridetag = nil
  grabbableoverridetag?: string;
  // Lua 80: self.pushlandedevents = true
  pushlandedevents = true;
  private is_landed = false;

  /** Whether inst.components.inventoryitemmoisture exists; the item entity keeps the wetness itself. */
  private moistureEnabled = true;
  /** StartUpdatingComponent was asked for; it takes effect once the landing world is bound. */
  private updating = false;
  private landingWorld?: InventoryItemLandingWorld<Instance>;
  private stopUpdating?: () => void;
  private readonly imageFromSprite = createSignal<
    ((sprite: InventoryItemSprite) => InventoryImage | undefined) | undefined
  >(undefined);
  private readonly defaultAppearance = createSignal<((skinId: string | undefined) => InventoryAppearance) | undefined>(
    undefined,
  );
  private memos?: {
    readonly skinId: Memo<string | undefined>;
    readonly appearance: Memo<InventoryAppearance | undefined>;
    readonly image: Memo<InventoryImage | undefined>;
  };

  constructor(inst: Instance) {
    this.inst = inst;
    // Lua 81: self:SetLanded(false, true)
    this.SetLanded(false, true);
    // Not ported (Lua 83): see OnStackSizeChange. self.inst:ListenForEvent("stacksizechange", OnStackSizeChange)
    // Lua 84: self.inst:ListenForEvent("enterlimbo", OnEnterLimbo)
    inst.ListenForEvent?.('enterlimbo', () => OnEnterLimbo(this));
    // Lua 85: self.inst:ListenForEvent("exitlimbo", OnExitLimbo)
    inst.ListenForEvent?.('exitlimbo', () => OnExitLimbo(this));
    // Lua 87-89: moisture starts enabled, and Waterproofer disables it when it is added.
    //   if self.inst.components.waterproofer == nil then self:EnableMoisture(true) end
  }

  // Not ported (Lua 106-112): no prefab removes its inventoryitem while the entity stays.
  // /** Lua 106-112. */
  // OnRemoveFromEntity(): void {
  //   // Lua 107: self:EnableMoisture(false)
  //   TODO<void>(107);
  //   // Lua 108: self:EnableTemperature(false)
  //   TODO<void>(108);
  //   // Lua 109: self.inst:RemoveEventCallback("stacksizechange", OnStackSizeChange)
  //   TODO<void>(109);
  //   // Lua 110: self.inst:RemoveEventCallback("enterlimbo", OnEnterLimbo)
  //   TODO<void>(110);
  //   // Lua 111: self.inst:RemoveEventCallback("exitlimbo", OnExitLimbo)
  //   TODO<void>(111);
  // }

  get owner(): Owner | null {
    return this.ownerValue;
  }
  /** The holder's slot of the inst while it is held; it goes with the owner. */
  get slot(): Slot | null {
    return this.slotValue;
  }
  get isLanded(): boolean {
    return this.is_landed;
  }

  /** The world's map and component updates, bound once with the inst's world: the constructor's landing poll starts. */
  BindLandingWorld(world: InventoryItemLandingWorld<Instance>): void {
    this.landingWorld = world;
    this.SetLanded(this.is_landed, this.updating);
  }

  /**
   * A prefab whose image is a function of its sprite json (heatrock: skin and temperature-range clip). It must
   * return constant objects, so sprite writes that keep the image do not propagate.
   */
  SetImageFromSprite(fn: ((sprite: InventoryItemSprite) => InventoryImage | undefined) | undefined): void {
    this.imageFromSprite.set(fn);
  }
  /** Injected by the inventory: the prefab's or skin's name and default image. Pass a stable function. */
  SetDefaultAppearance(fn: (skinId: string | undefined) => InventoryAppearance): void {
    this.defaultAppearance.set(fn);
  }
  private get derived() {
    if (this.memos) {
      return this.memos;
    }
    const skinId = createMemo(() => this.inst.sprite.sprite.get().skinId);
    const appearance = createMemo(() => this.defaultAppearance.get()?.(skinId.get()));
    const image = createMemo((): InventoryImage | undefined => {
      const fromSprite = this.imageFromSprite.get();
      return (fromSprite && fromSprite(this.inst.sprite.sprite.get())) ?? this.imagename.get() ?? appearance.get();
    });
    return (this.memos = { skinId, appearance, image });
  }
  /** The name for the inst's current skin; undefined until the inventory injects its appearance. */
  get appearance(): ReadonlySignal<InventoryAppearance | undefined> {
    return this.derived.appearance;
  }
  /** replica.inventoryitem:GetImage()/GetAtlas(): the sprite-derived, changed or default image. */
  get image(): ReadonlySignal<InventoryImage | undefined> {
    return this.derived.image;
  }
  /** The memos' teardown, when the entity is removed. */
  dispose(): void {
    this.StopUpdatingComponent();
    // Disposed memos keep their final value; a removed inst does not derive them again.
    this.memos?.image.dispose();
    this.memos?.appearance.dispose();
    this.memos?.skinId.dispose();
  }

  /** Lua 116-125. */
  EnableMoisture(enable: boolean): void {
    // Lua 117: enable == false
    this.moistureEnabled = enable;
    if (!enable) {
      // Lua 119: self.inst:RemoveComponent("inventoryitemmoisture")
      this.inst.setWet?.(false);
    }
  }

  IsMoistureEnabled(): boolean {
    return this.moistureEnabled;
  }

  // Not ported (Lua 127-142): readers of the moisture value, of which the item entity keeps only whether it is wet.
  // /** Lua 127-129. */
  // GetMoisture(): unknown {
  //   // Lua 128: return self.inst.components.inventoryitemmoisture ~= nil and self.inst.components.inventoryitemmoisture.moisture or 0
  //   return TODO<unknown>(128);
  // }

  // /** Lua 131-134. */
  // GetMoisturePercent(): unknown {
  //   // Lua 132: local inventoryitemmoisture = self.inst.components.inventoryitemmoisture
  //   TODO<void>(132);
  //   // Lua 133: return inventoryitemmoisture and inventoryitemmoisture.moisture / TUNING.MAX_WETNESS or 0
  //   return TODO<unknown>(133);
  // }

  // /** Lua 136-138. */
  // IsWet(): unknown {
  //   // Lua 137: return self.inst.components.inventoryitemmoisture ~= nil and self.inst.components.inventoryitemmoisture.iswet
  //   return TODO<unknown>(137);
  // }

  // /** Lua 140-142. */
  // IsAcidSizzling(): unknown {
  //   // Lua 141: return self.isacidsizzling
  //   return TODO<unknown>(141);
  // }

  /** Lua 144-148. */
  InheritMoisture(moisture: number, iswet: boolean): void {
    // Lua 145: self.inst.components.inventoryitemmoisture ~= nil
    if (this.moistureEnabled) {
      // Lua 146: self.inst.components.inventoryitemmoisture:InheritMoisture(moisture, iswet)
      this.inst.InheritMoisture?.(moisture, iswet);
    }
  }

  // Not ported (Lua 150-154): rain domes are not ported, and nothing calls it.
  // /** Lua 150-154. */
  // InheritWorldWetnessAtXZ(x: unknown, z: unknown): void {
  //   void [x, z];
  //   if (
  //     // Lua 151: self.inst.components.inventoryitemmoisture ~= nil and not IsUnderRainDomeAtXZ(x, z)
  //     TODO<unknown>(151) !== undefined &&
  //     !(
  //       TODO<boolean>(151)
  //     )
  //   ) {
  //     // Lua 152: self.inst.components.inventoryitemmoisture:InheritMoisture(TheWorld.state.wetness, TheWorld.state.iswet)
  //     TODO<void>(152);
  //   }
  // }

  /** Lua 156-160. */
  InheritWorldWetnessAtTarget(target: { readonly components?: { readonly rainimmunity?: unknown } }): void {
    // Lua 157: self.inst.components.inventoryitemmoisture ~= nil and target.components.rainimmunity == nil
    if (this.moistureEnabled && target.components?.rainimmunity === undefined) {
      // Lua 158: self.inst.components.inventoryitemmoisture:InheritMoisture(TheWorld.state.wetness, TheWorld.state.iswet)
      this.InheritMoisture(
        peekWorldContent(WorldContentKey.Wetness) ?? 0,
        peekWorldContent(WorldContentKey.IsWet) ?? false,
      );
    }
  }

  // Not ported (Lua 162-172): nothing calls them; they need the moisture value.
  // /** Lua 162-166. */
  // DiluteMoisture(item: unknown, count: unknown): void {
  //   void [item, count];
  //   if (
  //     // Lua 163: self.inst.components.inventoryitemmoisture ~= nil
  //     TODO<unknown>(163) !== undefined
  //   ) {
  //     // Lua 164: self.inst.components.inventoryitemmoisture:DiluteMoisture(item, count)
  //     TODO<void>(164);
  //   }
  // }

  // /** Lua 168-172. */
  // AddMoisture(delta: unknown): void {
  //   void [delta];
  //   if (
  //     // Lua 169: self.inst.components.inventoryitemmoisture ~= nil
  //     TODO<unknown>(169) !== undefined
  //   ) {
  //     // Lua 170: self.inst.components.inventoryitemmoisture:DoDelta(delta)
  //     TODO<void>(170);
  //   }
  // }

  /** Lua 174-178. */
  MakeMoistureAtLeast(min: number): void {
    // Lua 175: self.inst.components.inventoryitemmoisture ~= nil
    if (this.moistureEnabled) {
      // Lua 176: self.inst.components.inventoryitemmoisture:MakeMoistureAtLeast(min)
      this.inst.MakeMoistureAtLeast?.(min);
    }
  }

  // Not ported (Lua 180-184): nothing calls it.
  // /** Lua 180-184. */
  // DryMoisture(): void {
  //   if (
  //     // Lua 181: self.inst.components.inventoryitemmoisture ~= nil
  //     TODO<unknown>(181) !== undefined
  //   ) {
  //     // Lua 182: self.inst.components.inventoryitemmoisture:SetMoisture(0)
  //     TODO<void>(182);
  //   }
  // }

  // Not ported (Lua 187-278): inventoryitemtemperature is not ported; heatrock's own temperature component is another.
  // /** Lua 187-196. */
  // EnableTemperature(enable: unknown): void {
  //   void [enable];
  //   if (
  //     // Lua 188: enable == false
  //     TODO<boolean>(188)
  //   ) {
  //     if (
  //       // Lua 189: self.inst.components.inventoryitemtemperature ~= nil
  //       TODO<unknown>(189) !== undefined
  //     ) {
  //       // Lua 190: self.inst:RemoveComponent("inventoryitemtemperature")
  //       TODO<void>(190);
  //     }
  //   } else if (
  //     // Lua 192: self.inst.components.inventoryitemtemperature == nil
  //     TODO<unknown>(192) === undefined
  //   ) {
  //     // Lua 193: self.inst:AddComponent("inventoryitemtemperature")
  //     TODO<void>(193);
  //     // Lua 194: self.inst.components.inventoryitemtemperature:AttachReplica(self.inst.replica.inventoryitem)
  //     TODO<void>(194);
  //   }
  // }

  // /** Lua 198-200. */
  // GetTemperature(): unknown {
  //   // Lua 199: return self.inst.components.inventoryitemtemperature ~= nil and self.inst.components.inventoryitemtemperature.temperature or nil
  //   return TODO<unknown>(199);
  // }

  // /** Lua 202-204. */
  // GetTemperaturePercent(): unknown {
  //   // Lua 203: return self.inst.components.inventoryitemtemperature ~= nil and self.inst.components.inventoryitemtemperature:GetPercent() or nil
  //   return TODO<unknown>(203);
  // }

  // /** Lua 206-208. */
  // GetMinTemperature(): unknown {
  //   // Lua 207: return self.inst.components.inventoryitemtemperature ~= nil and self.inst.components.inventoryitemtemperature.mintemp or 0
  //   return TODO<unknown>(207);
  // }

  // /** Lua 210-212. */
  // GetMaxTemperature(): unknown {
  //   // Lua 211: return self.inst.components.inventoryitemtemperature ~= nil and self.inst.components.inventoryitemtemperature.maxtemp or 0
  //   return TODO<unknown>(211);
  // }

  // /** Lua 214-218. */
  // SetTemperature(temp: unknown): void {
  //   void [temp];
  //   if (
  //     // Lua 215: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(215) !== undefined
  //   ) {
  //     // Lua 216: self.inst.components.inventoryitemtemperature:SetTemperature(temp)
  //     TODO<void>(216);
  //   }
  // }

  // /** Lua 220-224. */
  // SetMinTemperature(temp: unknown): void {
  //   void [temp];
  //   if (
  //     // Lua 221: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(221) !== undefined
  //   ) {
  //     // Lua 222: self.inst.components.inventoryitemtemperature:SetMinTemperature(temp)
  //     TODO<void>(222);
  //   }
  // }

  // /** Lua 226-230. */
  // SetMaxTemperature(temp: unknown): void {
  //   void [temp];
  //   if (
  //     // Lua 227: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(227) !== undefined
  //   ) {
  //     // Lua 228: self.inst.components.inventoryitemtemperature:SetMaxTemperature(temp)
  //     TODO<void>(228);
  //   }
  // }

  // /** Lua 232-236. */
  // SetSaveMinAndMaxTemperature(boolval: unknown): void {
  //   void [boolval];
  //   if (
  //     // Lua 233: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(233) !== undefined
  //   ) {
  //     // Lua 234: self.inst.components.inventoryitemtemperature.save_min_and_max_temp = boolval or nil
  //     TODO<void>(234);
  //   }
  // }

  // /** Lua 238-242. */
  // SetTemperatureModifier(name: unknown, value: unknown): void {
  //   void [name, value];
  //   if (
  //     // Lua 239: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(239) !== undefined
  //   ) {
  //     // Lua 240: self.inst.components.inventoryitemtemperature:SetModifier(name, value)
  //     TODO<void>(240);
  //   }
  // }

  // /** Lua 244-248. */
  // RemoveTemperatureModifier(name: unknown): void {
  //   void [name];
  //   if (
  //     // Lua 245: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(245) !== undefined
  //   ) {
  //     // Lua 246: self.inst.components.inventoryitemtemperature:RemoveModifier(name)
  //     TODO<void>(246);
  //   }
  // }

  // /** Lua 250-254. */
  // DiluteTemperature(item: unknown, count: unknown): void {
  //   void [item, count];
  //   if (
  //     // Lua 251: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(251) !== undefined
  //   ) {
  //     // Lua 252: self.inst.components.inventoryitemtemperature:DiluteTemperature(item, count)
  //     TODO<void>(252);
  //   }
  // }

  // /** Lua 256-260. */
  // AddTemperature(delta: unknown): void {
  //   void [delta];
  //   if (
  //     // Lua 257: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(257) !== undefined
  //   ) {
  //     // Lua 258: self.inst.components.inventoryitemtemperature:DoDelta(delta)
  //     TODO<void>(258);
  //   }
  // }

  // /** Lua 262-266. */
  // SetTemperatureMaxMoisturePenalty(moisturepenalty: unknown): void {
  //   void [moisturepenalty];
  //   if (
  //     // Lua 263: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(263) !== undefined
  //   ) {
  //     // Lua 264: self.inst.components.inventoryitemtemperature:SetMaxMoisturePenalty(moisturepenalty)
  //     TODO<void>(264);
  //   }
  // }

  // /** Lua 268-272. */
  // SetNoWetTemperaturePenalty(nopenalty: unknown): void {
  //   void [nopenalty];
  //   if (
  //     // Lua 269: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(269) !== undefined
  //   ) {
  //     // Lua 270: self.inst.components.inventoryitemtemperature:SetNoWetPenalty(nopenalty)
  //     TODO<void>(270);
  //   }
  // }

  // /** Lua 274-278. */
  // SetTemperaturePercentAtMost(percent: unknown): void {
  //   void [percent];
  //   if (
  //     // Lua 275: self.inst.components.inventoryitemtemperature ~= nil
  //     TODO<unknown>(275) !== undefined
  //   ) {
  //     // Lua 276: self.inst.components.inventoryitemtemperature:SetPercentAtMost(percent)
  //     TODO<void>(276);
  //   }
  // }

  /** SetOwner. */
  private SetOwner(owner: Owner): void {
    this.ownerValue = owner;
  }

  /** ClearOwner; the holder's slot goes with it. */
  private ClearOwner(): void {
    this.ownerValue = null;
    this.slotValue = null;
  }

  SetOnDroppedFn(fn: InventoryItemOnDroppedFn<Instance> | undefined): void {
    this.ondropfn = fn;
  }

  // Not ported: deprecated in the source, and nothing calls it.
  // /** Lua 294-296. */
  // SetOnActiveItemFn(fn: unknown): void {
  //   void [fn];
  //   // Lua 295: self.onactiveitemfn = fn
  //   TODO<void>(295);
  // }

  SetOnPickupFn(fn: InventoryItemOnPickupFn<Instance> | undefined): void {
    this.onpickupfn = fn;
  }

  SetOnPutInInventoryFn(fn: InventoryItemOnPutInInventoryFn<Instance> | undefined): void {
    this.onputininventoryfn = fn;
  }

  SetSinks(should_sink: boolean): void {
    this.sinks = should_sink;
    // If we've already landed, check to see if the new value should make us sink.
    if (this.is_landed) {
      this.TryToSink();
    }
  }

  // Not ported (Lua 305-316): `slot` is the holder's slot, and addresses its container.
  // /** Lua 315-320. */
  // GetSlotNum(): unknown {
  //   if (
  //     // Lua 316: self.owner ~= nil
  //     TODO<unknown>(316) !== undefined
  //   ) {
  //     // Lua 317: local ct = self.owner.components.container or self.owner.components.inventory
  //     TODO<void>(317);
  //     // Lua 318: return ct ~= nil and ct:GetItemSlot(self.inst) or nil
  //     return TODO<unknown>(318);
  //   }
  //   // Lua 320: fill the fallthrough return.
  //   return TODO<unknown>(320);
  // }

  // /** Lua 322-326. */
  // GetContainer(): unknown {
  //   if (
  //     // Lua 323: self.owner
  //     TODO<boolean>(323)
  //   ) {
  //     // Lua 324: return self.owner.components.container or self.owner.components.inventory
  //     return TODO<unknown>(324);
  //   }
  //   // Lua 326: fill the fallthrough return.
  //   return TODO<unknown>(326);
  // }

  // Not ported (Lua 328-342): RemoveFromScene and ReturnToScene already drop and restart the brain. A held inst's sounds
  // play on at its holder instead of being killed.
  // /** Lua 328-336. */
  // HibernateLivingItem(): void {
  //   if (
  //     // Lua 329: self.inst.components.brain
  //     TODO<boolean>(329)
  //   ) {
  //     // Lua 330: BrainManager:Hibernate(self.inst)
  //     TODO<void>(330);
  //   }
  //   if (
  //     // Lua 333: self.inst.SoundEmitter
  //     TODO<boolean>(333)
  //   ) {
  //     // Lua 334: self.inst.SoundEmitter:KillAllSounds()
  //     TODO<void>(334);
  //   }
  // }

  // /** Lua 338-342. */
  // WakeLivingItem(): void {
  //   if (
  //     // Lua 339: self.inst.components.brain
  //     TODO<boolean>(339)
  //   ) {
  //     // Lua 340: BrainManager:Wake(self.inst)
  //     TODO<void>(340);
  //   }
  // }

  /**
   * Lua 347-350, the part of OnPutInInventory before its callbacks: the inst becomes its holder's child, in limbo, at the
   * holder's origin. A store binds all its slots this way in one commit and pushes the events of the changed ones
   * afterwards; binding again to the same holder only changes the slot.
   */
  BindHolder(owner: Owner, slot: Slot | null = null): void {
    this.slotValue = slot;
    if (this.ownerValue === owner) {
      return;
    }
    // Lua 347: self:SetOwner(owner)
    this.SetOwner(owner);
    if (this.inst.isRemoved) {
      return;
    }
    // Lua 348: owner:AddChild(self.inst)
    owner.AddChild(this.inst);
    // Lua 349: self.inst:RemoveFromScene()
    this.inst.MiniMapEntity?.SetEnabled(false);
    this.inst.RemoveFromScene?.();
    // Lua 350: self.inst.Transform:SetPosition(0,0,0)
    this.inst.transform.setPosition(0, 0, 0);
  }

  /** Lua 344-363. */
  OnPutInInventory(owner: Owner): void {
    // Lua 347-350, unless the store already bound the inst to this holder.
    this.BindHolder(owner, this.ownerValue === owner ? this.slotValue : null);
    // Not ported (Lua 352): see HibernateLivingItem. self:HibernateLivingItem()
    // Lua 353: self.onputininventoryfn
    if (this.onputininventoryfn) {
      // Lua 354: self.onputininventoryfn(self.inst, owner)
      this.onputininventoryfn(this.inst, owner);
    }
    // Lua 356: self.inst:PushEvent("onputininventory", owner)
    this.inst.PushEvent('onputininventory', owner);
    // Not ported (Lua 358-362): nothing ported listens for it.
    //   if self.inst.components.container ~= nil then
    //     for _, item in pairs(self.inst.components.container.slots) do
    //       item:PushEvent("onownerputininventory", owner)
    //     end
    //   end
  }

  /** Lua 365-372. */
  OnRemoved(): void {
    // Lua 366: self.owner
    if (this.ownerValue) {
      // Lua 367: self.owner:RemoveChild(self.inst)
      this.ownerValue.RemoveChild(this.inst);
    }
    // Lua 369: self:ClearOwner()
    this.ClearOwner();
    if (this.inst.isRemoved) {
      return;
    }
    // Lua 370: self.inst:ReturnToScene()
    this.inst.MiniMapEntity?.SetEnabled(true);
    this.inst.ReturnToScene?.();
    // Not ported (Lua 371): see WakeLivingItem. self:WakeLivingItem()
  }

  /** Lua 374-399. `randomdir` throws the inst in a random direction, `speedmult` times as fast. */
  OnDropped(randomdir?: boolean, speedmult?: number): void {
    // Lua 375: not self.inst:IsValid()
    if (this.inst.isRemoved) {
      // Lua 376: self.owner = nil
      this.ClearOwner();
      return;
    }
    // Lua 380: local x, y, z = (self.owner or self.inst).Transform:GetWorldPosition()
    const { x, y, z } = this.ownerValue?.getPosition() ?? this.inst.transform.position;
    // Lua 382: self:OnRemoved()
    this.OnRemoved();
    // Lua 383: self:DoDropPhysics(x, y, z, randomdir, speedmult)
    this.DoDropPhysics(x, y, z, randomdir, speedmult);
    // Lua 385: self.ondropfn ~= nil
    if (this.ondropfn !== undefined) {
      // Lua 386: self.ondropfn(self.inst)
      this.ondropfn(this.inst);
    }
    // Lua 388: self.inst:PushEvent("ondropped")
    this.inst.PushEvent('ondropped', undefined);
    // Not ported (Lua 390-394): nothing ported listens for it.
    //   if self.inst.components.container ~= nil then
    //     for _, item in pairs(self.inst.components.container.slots) do
    //       item:PushEvent("onownerdropped")
    //     end
    //   end
    // Lua 396-397: self.inst.components.propagator:Delay(5)
    this.inst.components?.propagator?.Delay(5);
  }

  /**
   * Lua 401-430. `x`, `y`, `z` is the scene position; the throw is in DST units, as InventoryPhysics takes it, which
   * stands in for inst.Physics: its Launch is the Teleport to the raised height and SetVel.
   */
  DoDropPhysics(x: number, y: number, z: number, randomdir = false, speedmult = 1): void {
    // Lua 402: self:SetLanded(self.nobounce, true)
    this.SetLanded(this.nobounce, true);
    // Lua 421, 428: the inst's ground position; a flight keeps its own height above it.
    this.inst.transform.setPosition(x, y, z);
    // Lua 404: self.inst.Physics ~= nil
    const physics = this.inst.components?.inventoryphysics;
    if (physics) {
      // Lua 405: local heavy = self.inst:HasTag("heavy")
      const heavy = this.inst.hasTag('heavy');
      // Lua 406-407: if not self.nobounce then y = y + (heavy and .5 or 1) end
      const height = this.nobounce ? 0 : heavy ? 0.5 : 1;
      // Lua 411: randomdir
      if (randomdir) {
        // Lua 412: local speed = ((heavy and 1 or 2) + math.random()) * (speedmult or 1)
        const speed = ((heavy ? 1 : 2) + Math.random()) * speedmult;
        // Lua 413: local angle = math.random() * TWOPI
        const angle = Math.random() * Math.PI * 2;
        // Not ported (Lua 416): the .01 offset that keeps the engine's bodies apart.
        //   self.inst.Physics:Teleport(x + .01 * cos_angle, y, z - .01 * sin_angle)
        // Lua 417-419, 426: SetVel(speed * cos_angle, self.nobounce and 0 or speed * 3, -speed * sin_angle)
        physics.Launch({
          angle: -angle,
          height,
          speed: { min: speed, range: 0 },
          ySpeed: { min: this.nobounce ? 0 : speed * 3, range: 0 },
        });
      }
      // Not ported (Lua 422-424): the upward hop of an inst dropped in place.
      //   x = 0
      //   y = (self.nobounce and 0) or (heavy and 2.5) or 5
      //   z = 0
    }
  }

  /** The pickup actions' test of `canbepickedup`, `grabbableoverridetag` and spiders (componentactions.lua). */
  CanBePickedUp(doer: InventoryActor): boolean {
    if (this.grabbableoverridetag && doer.hasTag(this.grabbableoverridetag)) {
      return true;
    }
    return this.canbepickedup && (!this.inst.hasTag('spider') || doer.hasTag('spiderwhisperer'));
  }

  /** Lua 433-453. True when the inst destroyed itself and is not to be given to the picker. */
  OnPickup(pickupguy: PickupGuy, src_pos?: ItemPosition): boolean {
    // Lua 436: self:SetLanded(false, false)
    this.SetLanded(false, false);
    // Not ported (Lua 438-441): profile stats.
    //   if self.isnew and self.inst.prefab and pickupguy:HasTag("player") then
    //     ProfileStatsAdd("collect_"..self.inst.prefab)
    //     self.isnew = false
    //   end
    // Lua 443: self.inst.components.burnable and self.inst.components.burnable:IsSmoldering()
    const burnable = this.inst.components?.burnable;
    if (burnable?.IsSmoldering()) {
      // Lua 444: self.inst.components.burnable:StopSmoldering()
      burnable.StopSmoldering();
      // Lua 445: pickupguy.components.health ~= nil
      const health = pickupguy.components?.health;
      if (health) {
        // Lua 446: pickupguy.components.health:DoFireDamage(TUNING.SMOTHER_DAMAGE, nil, true)
        health.DoFireDamage(SMOTHER_DAMAGE, undefined, true);
        // Lua 447: pickupguy:PushEvent("burnt")
        pickupguy.PushEvent('burnt', undefined);
      }
    }
    // Lua 451: self.inst:PushEvent("onpickup", { owner = pickupguy })
    this.inst.PushEvent('onpickup', { owner: pickupguy });
    // Lua 452: return self.onpickupfn and self.onpickupfn(self.inst, pickupguy, src_pos)
    return this.onpickupfn?.(this.inst, pickupguy, src_pos) === true;
  }

  /** Lua 455-457. */
  IsHeld(): boolean {
    // Lua 456: return self.owner ~= nil
    return this.ownerValue !== null;
  }

  // Not ported (Lua 459-461): nothing calls it.
  // /** Lua 459-461. */
  // IsHeldBy(guy: unknown): unknown {
  //   void [guy];
  //   // Lua 460: return self.owner == guy
  //   return TODO<unknown>(460);
  // }

  /** Lua 463-466. `imagechange` is the write of the signal `image` derives from. */
  ChangeImageName(icon: string, atlas: string): void {
    const previous = this.imagename.value;
    if (previous?.icon !== icon || previous?.atlas !== atlas) {
      this.imagename.set(Object.freeze({ icon, atlas }));
    }
  }

  // Not ported (Lua 468-492): the holder's `slot` removes the inst, and ItemEntity.remove() goes through it.
  // /** Lua 468-476. */
  // RemoveFromOwner(wholestack: unknown, keepoverstacked: unknown): unknown {
  //   void [wholestack, keepoverstacked];
  //   if (
  //     // Lua 469: self.owner == nil
  //     TODO<unknown>(469) === undefined
  //   ) {
  //     // Lua 470: return
  //     return;
  //   } else if (
  //     // Lua 471: self.owner.components.inventory ~= nil
  //     TODO<unknown>(471) !== undefined
  //   ) {
  //     // Lua 472: return self.owner.components.inventory:RemoveItem(self.inst, wholestack, nil, keepoverstacked)
  //     return TODO<unknown>(472);
  //   } else if (
  //     // Lua 473: self.owner.components.container ~= nil
  //     TODO<unknown>(473) !== undefined
  //   ) {
  //     // Lua 474: return self.owner.components.container:RemoveItem(self.inst, wholestack, nil, keepoverstacked)
  //     return TODO<unknown>(474);
  //   }
  //   // Lua 476: fill the fallthrough return.
  //   return TODO<unknown>(476);
  // }

  // /** Lua 478-492. */
  // OnRemoveEntity(): void {
  //   if (
  //     // Lua 479: self.owner
  //     TODO<boolean>(479)
  //   ) {
  //     if (
  //       // Lua 480: self.owner.components.inventory
  //       TODO<boolean>(480)
  //     ) {
  //       // Lua 481: self.owner.components.inventory:RemoveItem(self.inst, true)
  //       TODO<void>(481);
  //     } else {
  //       // Lua 483: local container = self.owner.components.container
  //       TODO<void>(483);
  //       if (
  //         // Lua 484: container
  //         TODO<boolean>(484)
  //       ) {
  //         // Lua 485: container.ignoreoverstacked = true
  //         TODO<void>(485);
  //         // Lua 486: container:RemoveItem(self.inst, true)
  //         TODO<void>(486);
  //         // Lua 487: container.ignoreoverstacked = false
  //         TODO<void>(487);
  //       }
  //     }
  //   }
  //   // Lua 491: TheWorld:PushEvent("forgetinventoryitem", self.inst)
  //   TODO<void>(491);
  // }

  /** Lua 494-502. */
  GetGrandOwner(): ItemHolder | null {
    // Lua 495: self.owner
    const owner = this.ownerValue;
    if (owner) {
      // Lua 496: self.owner.components.inventoryitem
      const inventoryitem = holderItem(owner);
      if (inventoryitem) {
        // Lua 497: return self.owner.components.inventoryitem:GetGrandOwner()
        return inventoryitem.GetGrandOwner();
      } else {
        // Lua 499: return self.owner
        return owner;
      }
    }
    return null;
  }

  // Not ported (Lua 504-507): nothing calls it.
  // /** Lua 504-507. */
  // IsSheltered(): unknown {
  //   // Lua 505-506: return self:IsHeld() and
  //   //   ((self.owner.components.container) or (self.owner.components.inventory and self.owner.components.inventory:IsWaterproof()))
  //   return TODO<unknown>(505);
  // }

  /** Lua 509-532. */
  SetLanded(is_landed: boolean, should_poll_for_landing: boolean): void {
    // Lua 510: not is_landed
    if (!is_landed) {
      // Lua 511: should_poll_for_landing
      if (should_poll_for_landing) {
        // Lua 512: self.inst:StartUpdatingComponent(self)
        this.StartUpdatingComponent();
      } else {
        // Lua 514: self.inst:StopUpdatingComponent(self)
        this.StopUpdatingComponent();
      }
      // Lua 518: self.pushlandedevents and self.is_landed
      if (this.pushlandedevents && this.is_landed) {
        // Lua 519: self.inst:PushEvent("on_no_longer_landed")
        this.inst.PushEvent('on_no_longer_landed', undefined);
      }
    } else {
      // Lua 522: self.inst:StopUpdatingComponent(self)
      this.StopUpdatingComponent();
      // Lua 525: self.pushlandedevents and not self.is_landed
      if (this.pushlandedevents && !this.is_landed) {
        // Lua 526: self.inst:PushEvent("on_landed")
        this.inst.PushEvent('on_landed', undefined);
        // Lua 527: self:TryToSink()
        this.TryToSink();
      }
    }
    // Lua 531: self.is_landed = is_landed
    this.is_landed = is_landed;
  }

  /** Lua 534-539, which ocean_util.lua ShouldEntitySink tests as TryToSink does. */
  ShouldSink(): boolean {
    return this.landingWorld?.ShouldEntitySink(this.inst, this.sinks) ?? false;
  }

  /** Lua 541-545. */
  TryToSink(): void {
    const world = this.landingWorld;
    // Lua 542: ShouldEntitySink(self.inst, self.sinks)
    if (world?.ShouldEntitySink(this.inst, this.sinks)) {
      // Lua 543: self.inst:DoTaskInTime(0, SinkEntity)
      this.inst.DoTaskInTime?.(0, () => world.SinkEntity(this.inst));
    }
  }

  /** Lua 547-569. Its velocity and height tests are whether MakeInventoryPhysics' flight is over. */
  OnUpdate(_dt?: number): void {
    if (this.inst.isRemoved) {
      this.StopUpdatingComponent();
      return;
    }
    if (!this.inst.components?.inventoryphysics?.flying) {
      // Lua 557-567: self:SetLanded(true, false)
      this.SetLanded(true, false);
    }
  }

  /** inst:StartUpdatingComponent(self). */
  private StartUpdatingComponent(): void {
    this.updating = true;
    if (this.landingWorld && !this.inst.isRemoved) {
      this.stopUpdating ??= this.landingWorld.componentUpdates.register(this);
    }
  }

  /** inst:StopUpdatingComponent(self). */
  private StopUpdatingComponent(): void {
    this.updating = false;
    this.stopUpdating?.();
    this.stopUpdating = undefined;
  }
}
