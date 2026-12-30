import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { SMALL_FUEL } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndIgnite } from './standardcomponents';
import { configureFertilizerEntity } from './fertilizers';

/** tuning.lua SPOILED_HEALTH and SPOILED_HUNGER. */
export const SPOILED_HEALTH = -1;
export const SPOILED_HUNGER = -10;

/**
 * Lua 73-159: `local function fn`. The catalog holds spoiled_food's art; the item spec and tradable.ts add the inventory
 * components. Not ported: the deployable fertilizer and its research (Lua 94, 102, 130-131, 155), GetStatus (Lua 124),
 * smotherer (Lua 121), selfstacker (Lua 133), and the hammering of the fish (Lua 33-58, 224-261).
 */
function fn(inst: ItemEntity, common_init: (inst: ItemEntity) => void): void {
  // Lua 89-91
  inst.addTag('icebox_valid');
  inst.addTag('saltbox_valid');
  inst.addTag('show_spoiled');
  // Lua 96-100
  inst.addTag('fertilizerresearchable');
  common_init(inst);
  // Lua 105
  inst.addTag('selfstacker');
  // Lua 115-119, without the nutrients.
  configureFertilizerEntity(inst);
  // Lua 135-136
  addComponent(inst, 'fuel', Fuel).fuelvalue = SMALL_FUEL;
  // Lua 140-143
  const edible = addComponent(inst, 'edible', Edible);
  edible.SetForceSpoiledFood(true);
  edible.healthvalue = SPOILED_HEALTH;
  edible.hungervalue = SPOILED_HUNGER;
  // Lua 156
  MakeHauntableLaunchAndIgnite(inst);
}

/** Lua 161-166. Not ported (Lua 164-165, 196-212): driedsalticon, oceanfishingtackle and disappears. */
function food_init(inst: ItemEntity): void {
  // Lua 162
  inst.addTag('oceanfishing_lure');
}

/** Lua 214-222 and 237-245: fish_init and fish_small_init, whose art is not imported. */
function fish_init(inst: ItemEntity): void {
  // Lua 217, 240
  inst.addTag('spoiled_fish');
}

/** Lua 263-265. */
export function spoiledfoodPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  // Lua 137-138
  const burn = (inst: ItemEntity) => bindBurnableItem(inst, world);
  return {
    spoiled_food: constructedItemPrefab('spoiled_food', world, inst => fn(inst, food_init), burn),
    spoiled_fish: constructedItemPrefab('spoiled_fish', world, inst => fn(inst, fish_init), burn),
    spoiled_fish_small: constructedItemPrefab('spoiled_fish_small', world, inst => fn(inst, fish_init), burn),
  };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 33-52: `local function fish_onhit`. */
// export function fish_onhit(inst: PrefabInstance, worker: PrefabInstance, workleft: number, workdone: number): void {
//   void [inst, worker, workleft, workdone];
//   // Lua 34: local num_loots = math.floor(math.clamp(workdone / TUNING.SPOILED_FISH_WORK_REQUIRED, 1, TUNING.SPOILED_FISH_LOOT.WORK_MAX_SPAWNS))
//   // State: constant TUNING.SPOILED_FISH_WORK_REQUIRED = 1, TUNING.SPOILED_FISH_LOOT.WORK_MAX_SPAWNS = 10
//   let num_loots = TODO<number>(34);
//   // Lua 35: num_loots = math.min(num_loots, inst.components.stackable:StackSize())
//   // State: component call Stackable.StackSize() → Stackable.StackSize(): number (packages/componets/src/stackable.ts)
//   num_loots = Math.min(num_loots, TODO<number>(35));
//   if (
//     // Lua 37: inst.components.stackable:StackSize() > num_loots
//     // State: component call Stackable.StackSize() → Stackable.StackSize(): number (packages/componets/src/stackable.ts)
//     TODO<number>(37) > num_loots
//   ) {
//     if (
//       // Lua 41: num_loots == TUNING.SPOILED_FISH_LOOT.WORK_MAX_SPAWNS
//       // State: constant TUNING.SPOILED_FISH_LOOT.WORK_MAX_SPAWNS = 10
//       num_loots === 10
//     ) {
//       // Lua 42: LaunchAt(inst, inst, worker, TUNING.SPOILED_FISH_LOOT.LAUNCH_SPEED, TUNING.SPOILED_FISH_LOOT.LAUNCH_HEIGHT, nil, TUNING.SPOILED_FISH_LOOT.LAUNCH_ANGLE)
//       // Units: TUNING.SPOILED_FISH_LOOT.LAUNCH_SPEED is in DST units; write dstUnitsToWorld(TUNING.SPOILED_FISH_LOOT.LAUNCH_SPEED).
//       // State: function call LaunchAt(EntityScript, EntityScript, EntityScript, number, number, nil, number) [Lua (inst, launcher, target, speedmult, startheight, startradius, randomangleoffset)]
//       // State: constant TUNING.SPOILED_FISH_LOOT.LAUNCH_SPEED = -1.8, TUNING.SPOILED_FISH_LOOT.LAUNCH_HEIGHT = 0.5, TUNING.SPOILED_FISH_LOOT.LAUNCH_ANGLE = 65
//       TODO<void>(42);
//     }
//   }
//   // Lua 46: for _ = 1, num_loots
//   for (let _ = 1, last = num_loots; _ <= last; _++) {
//     void [_];
//     // Lua 47: inst.components.lootdropper:DropLoot()
//     // State: component call LootDropper.DropLoot() → LootDropper.DropLoot(pt?: ReadonlyVector3, prefabs?: string[]): void (packages/componets/src/lootdropper.ts)
//     inst.components.lootdropper!.DropLoot();
//   }
//   // Lua 50: local top_stack_item = inst.components.stackable:Get(num_loots)
//   // State: unknown bind top_stack_item
//   // State: component call Stackable.Get(number) → Stackable.Get(num?: number): ItemEntity (packages/componets/src/stackable.ts)
//   let top_stack_item = inst.components.stackable!.Get(num_loots);
//   // Lua 51: top_stack_item:Remove()
//   // State: lifecycle call EntityScript.Remove() → PrefabInstance.remove(): void
//   top_stack_item.remove();
// }

// /** Lua 54-58: `local function fish_stack_size_changed`. */
// export function fish_stack_size_changed(inst: PrefabInstance, data: EventData<'stacksizechange'>): void {
//   void [inst, data];
//   if (
//     // Lua 55: data ~= nil and data.stacksize ~= nil and inst.components.workable ~= nil
//     data !== undefined &&
//     data.stacksize !== undefined &&
//     inst.components.workable !== undefined
//   ) {
//     // Lua 56: inst.components.workable:SetWorkLeft(data.stacksize * TUNING.SPOILED_FISH_WORK_REQUIRED)
//     // State: component call Workable.SetWorkLeft(number) → Workable.SetWorkLeft(work?: number): void (packages/componets/src/workable.ts)
//     // State: constant TUNING.SPOILED_FISH_WORK_REQUIRED = 1
//     inst.components.workable!.SetWorkLeft(TODO<number>(56) * 1);
//   }
// }

// /** Lua 68-71: `local function GetStatus`. */
// export function GetStatus<InstTypeUnknown>(inst: InstTypeUnknown, viewer: PrefabInstance): string | undefined {
//   void [inst, viewer];
//   // Lua 69-70: return (viewer.components.eater ~= nil and viewer.components.eater:IsSpoiledProcessor()) and "CAN_PROCESS"
//   //   or nil
//   // State: no TS method eater:IsSpoiledProcessor() [Lua (): boolean]
//   return TODO<string | undefined>(69);
// }

// /** Lua 170-176: `local function food_IsExposedToRain`. */
// export function food_IsExposedToRain(inst: PrefabInstance, israining: boolean | undefined): boolean {
//   void [inst, israining];
//   if (
//     // Lua 171: israining == nil
//     israining === undefined
//   ) {
//     // Lua 172: israining = TheWorld.state.israining
//     // State: unknown assign israining
//     // State: lua-retained read EntityScript.state: unknown
//     TODO<void>(172);
//   }
//   // Lua 175: return israining and inst.components.rainimmunity == nil and not inst.components.inventoryitem:IsHeld()
//   // State: component call InventoryItem.IsHeld() → InventoryItem.IsHeld(): boolean (packages/componets/src/inventoryitem.ts)
//   return TODO<boolean>(175);
// }

// /** Lua 178-184: `local function food_OnIsRaining`. */
// export function food_OnIsRaining(inst: PrefabInstance, israining: boolean): void {
//   void [inst, israining];
//   if (
//     // Lua 179: food_IsExposedToRain(inst, israining)
//     // State: function call food_IsExposedToRain(EntityScript, unknown) [Lua (inst, israining): boolean]
//     TODO<boolean>(179)
//   ) {
//     // Lua 180: inst.components.disappears:PrepareDisappear()
//     // State: no TS method disappears:PrepareDisappear() [Lua ()] (component disappears is not ported)
//     TODO<void>(180);
//   } else {
//     // Lua 182: inst.components.disappears:StopDisappear()
//     // State: no TS method disappears:StopDisappear() [Lua ()] (component disappears is not ported)
//     TODO<void>(182);
//   }
// }

// /** Lua 186-188: `local function food_OnRainImmunity`. */
// export function food_OnRainImmunity(inst: PrefabInstance): void {
//   void [inst];
//   // Lua 187: inst.components.disappears:StopDisappear()
//   // State: no TS method disappears:StopDisappear() [Lua ()] (component disappears is not ported)
//   TODO<void>(187);
// }

// /** Lua 190-192: `local function food_OnRainVulnerable`. */
// export function food_OnRainVulnerable(inst: PrefabInstance): void {
//   void [inst];
//   // Lua 191: food_OnIsRaining(inst, TheWorld.state.israining)
//   // State: function call food_OnIsRaining(EntityScript, unknown) [Lua (inst, israining)]
//   // State: lua-retained read EntityScript.state: unknown
//   TODO<void>(191);
// }

// /** Lua 196-212: `local function food_mastersim_init`. */
// export function food_mastersim_init(inst: PrefabInstance): void {
//   void [inst];
//   // Lua 197: inst:AddComponent("oceanfishingtackle")
//   // State: lifecycle call EntityScript.components via AddComponent("oceanfishingtackle") → addComponent [Lua (name)]
//   TODO<void>(197);
//   // Lua 198: inst.components.oceanfishingtackle:SetupLure({build = "oceanfishing_lure_mis", symbol = "hook_spoiledfood", single_use = true, lure_data = TUNING.OCEANFISHING_LURE.SPOILED_FOOD})
//   // State: no TS method oceanfishingtackle:SetupLure({ build: "oceanfishing_lure_mis", symbol: "hook_spoiledfood", single_use: boolean, lure_data: table }) [Lua (data)] (component oceanfishingtackle is not ported)
//   TODO<void>(198);
//   // Lua 200: local disappears = inst:AddComponent("disappears")
//   // State: unknown bind disappears
//   // State: lifecycle call EntityScript.components via AddComponent("disappears") → addComponent [Lua (name)]
//   let disappears = TODO<unknown>(200);
//   void [disappears];
//   // Lua 201: disappears.sound = "dontstarve/common/dust_blowaway"
//   TODO<void>(201);
//   // Lua 202: disappears.anim = "dissolve"
//   TODO<void>(202);
//   // Lua 204: inst:ListenForEvent("gainrainimmunity", food_OnRainImmunity)
//   // API map: inst.ListenForEvent('gainrainimmunity', food_OnRainImmunity) dispatches food_OnRainImmunity(inst, data) with data: EventData<'gainrainimmunity'>. The pusher registers the data shape in EntityEventData.
//   // State: event call EntityScript.ListenForEvent("gainrainimmunity", function(inst)) → PrefabInstance.ListenForEvent<E extends string>(event: E, fn: EntityEventListener<this, EventData<E>>): () => void
//   inst.ListenForEvent('gainrainimmunity', food_OnRainImmunity);
//   // Lua 205: inst:ListenForEvent("loserainimmunity", food_OnRainVulnerable)
//   // API map: inst.ListenForEvent('loserainimmunity', food_OnRainVulnerable) dispatches food_OnRainVulnerable(inst, data) with data: EventData<'loserainimmunity'>. The pusher registers the data shape in EntityEventData.
//   // State: event call EntityScript.ListenForEvent("loserainimmunity", function(inst)) → PrefabInstance.ListenForEvent<E extends string>(event: E, fn: EntityEventListener<this, EventData<E>>): () => void
//   inst.ListenForEvent('loserainimmunity', food_OnRainVulnerable);
//   // Lua 206: inst:ListenForEvent("ondropped", food_OnRainVulnerable)
//   // API map: inst.ListenForEvent('ondropped', food_OnRainVulnerable) dispatches food_OnRainVulnerable(inst, data) with data: EventData<'ondropped'>. The pusher registers the data shape in EntityEventData.
//   // State: event call EntityScript.ListenForEvent("ondropped", function(inst)) → PrefabInstance.ListenForEvent<E extends string>(event: E, fn: EntityEventListener<this, EventData<E>>): () => void
//   inst.ListenForEvent('ondropped', food_OnRainVulnerable);
//   // Lua 208: inst.components.inventoryitem:SetOnPutInInventoryFn(food_OnRainImmunity)
//   // State: component call InventoryItem.SetOnPutInInventoryFn(function(inst)) → InventoryItem.SetOnPutInInventoryFn(fn: InventoryItemOnPutInInventoryFn<Instance> | undefined): void (packages/componets/src/inventoryitem.ts)
//   // JS draft: inst.components.inventoryitem!.SetOnPutInInventoryFn(food_OnRainImmunity);
//   TODO<void>(208);
//   // Lua 210: inst:WatchWorldState("israining", food_OnIsRaining)
//   // API map: WatchWorldState("israining", fn) calls fn(inst, boolean); port it as TheWorld.state.watch(WorldContentKey.PrecipType, stop => inst.onRemove(stop)) and an effect that calls fn when the value changes.
//   // State: lifecycle call EntityScript.WatchWorldState("israining", function(inst, israining)) → TheWorld.state.watch [Lua (var, fn)] (bind the world signal and register cleanup)
//   TODO<void>(210);
//   // Lua 211: food_OnIsRaining(inst, TheWorld.state.israining)
//   // State: function call food_OnIsRaining(EntityScript, unknown) [Lua (inst, israining)]
//   // State: lua-retained read EntityScript.state: unknown
//   TODO<void>(211);
// }

// /** Lua 224-235: `local function fish_mastersim_init`. */
// export function fish_mastersim_init(inst: PrefabInstance): void {
//   void [inst];
//   // Lua 225: inst:AddComponent("lootdropper")
//   // State: lifecycle call EntityScript.components via AddComponent("lootdropper") → addComponent [Lua (name)]
//   addComponent(inst, 'lootdropper', LootDropper);
//   // Lua 226: inst.components.lootdropper:SetLoot(fish_loot)
//   // State: component call LootDropper.SetLoot(unknown) → LootDropper.SetLoot(loots: readonly string[] | undefined): void (packages/componets/src/lootdropper.ts)
//   // JS draft: inst.components.lootdropper!.SetLoot(fish_loot);
//   inst.components.lootdropper!.SetLoot(
//     TODO<Parameters<NonNullable<PrefabInstance['components']['lootdropper']>['SetLoot']>[0]>(226),
//   );
//   // Lua 227: inst.components.lootdropper.numrandomloot = 1
//   // State: lua-retained write lootdropper.numrandomloot: number | undefined = number
//   inst.components.lootdropper!.numrandomloot = 1;
//   // Lua 229: inst:AddComponent("workable")
//   // State: lifecycle call EntityScript.components via AddComponent("workable") → addComponent [Lua (name)]
//   addComponent(inst, 'workable', Workable);
//   // Lua 230: inst.components.workable:SetWorkAction(ACTIONS.HAMMER)
//   // State: component call Workable.SetWorkAction(Action) → Workable.SetWorkAction(action: WorkAction | undefined): void (packages/componets/src/workable.ts)
//   inst.components.workable!.SetWorkAction('HAMMER');
//   // Lua 231: inst.components.workable:SetWorkLeft(inst.components.stackable.stacksize * TUNING.SPOILED_FISH_WORK_REQUIRED)
//   // State: component call Workable.SetWorkLeft(number) ← stackable.stacksize → Workable.SetWorkLeft(work?: number): void (packages/componets/src/workable.ts)
//   // State: lua-retained read stackable.stacksize: number
//   // State: constant TUNING.SPOILED_FISH_WORK_REQUIRED = 1
//   inst.components.workable!.SetWorkLeft(inst.components.stackable!.stacksize * 1);
//   // Lua 232: inst.components.workable:SetOnWorkCallback(fish_onhit)
//   // State: component call Workable.SetOnWorkCallback(function(inst, worker, workleft, workdone)) → Workable.SetOnWorkCallback(fn: WorkableOnWorkFn<Inst> | undefined): void (packages/componets/src/workable.ts)
//   inst.components.workable!.SetOnWorkCallback(fish_onhit);
//   // Lua 234: inst:ListenForEvent("stacksizechange", fish_stack_size_changed)
//   // API map: inst.ListenForEvent('stacksizechange', fish_stack_size_changed) dispatches fish_stack_size_changed(inst, data) with data: EventData<'stacksizechange'>. The pusher registers the data shape in EntityEventData.
//   // State: event call EntityScript.ListenForEvent("stacksizechange", function(inst, data)) → PrefabInstance.ListenForEvent<E extends string>(event: E, fn: EntityEventListener<this, EventData<E>>): () => void
//   inst.ListenForEvent('stacksizechange', fish_stack_size_changed);
// }

// /** Lua 247-261: `local function fish_small_mastersim_init`. */
// export function fish_small_mastersim_init(inst: PrefabInstance): void {
//   void [inst];
//   // Lua 248: inst.components.inspectable.nameoverride = "spoiled_fish"
//   // State: lua-retained write inspectable.nameoverride: string | undefined = "spoiled_fish"
//   inst.components.inspectable!.nameoverride = 'spoiled_fish';
//   // Lua 250: inst:AddComponent("lootdropper")
//   // State: lifecycle call EntityScript.components via AddComponent("lootdropper") → addComponent [Lua (name)]
//   addComponent(inst, 'lootdropper', LootDropper);
//   // Lua 251: inst.components.lootdropper:AddRandomLoot("spoiled_food", 1)
//   // State: component call LootDropper.AddRandomLoot("spoiled_food", number) → LootDropper.AddRandomLoot(prefab: string, weight: number): void (packages/componets/src/lootdropper.ts)
//   inst.components.lootdropper!.AddRandomLoot('spoiled_food', 1);
//   // Lua 252: inst.components.lootdropper:AddRandomLoot("boneshard", 1)
//   // State: component call LootDropper.AddRandomLoot("boneshard", number) → LootDropper.AddRandomLoot(prefab: string, weight: number): void (packages/componets/src/lootdropper.ts)
//   inst.components.lootdropper!.AddRandomLoot('boneshard', 1);
//   // Lua 253: inst.components.lootdropper.numrandomloot = 1
//   // State: lua-retained write lootdropper.numrandomloot: number | undefined = number
//   inst.components.lootdropper!.numrandomloot = 1;
//   // Lua 255: inst:AddComponent("workable")
//   // State: lifecycle call EntityScript.components via AddComponent("workable") → addComponent [Lua (name)]
//   addComponent(inst, 'workable', Workable);
//   // Lua 256: inst.components.workable:SetWorkAction(ACTIONS.HAMMER)
//   // State: component call Workable.SetWorkAction(Action) → Workable.SetWorkAction(action: WorkAction | undefined): void (packages/componets/src/workable.ts)
//   inst.components.workable!.SetWorkAction('HAMMER');
//   // Lua 257: inst.components.workable:SetWorkLeft(inst.components.stackable.stacksize * TUNING.SPOILED_FISH_SMALL_WORK_REQUIRED)
//   // State: component call Workable.SetWorkLeft(number) ← stackable.stacksize → Workable.SetWorkLeft(work?: number): void (packages/componets/src/workable.ts)
//   // State: lua-retained read stackable.stacksize: number
//   // State: constant TUNING.SPOILED_FISH_SMALL_WORK_REQUIRED = 1
//   inst.components.workable!.SetWorkLeft(inst.components.stackable!.stacksize * 1);
//   // Lua 258: inst.components.workable:SetOnWorkCallback(fish_onhit)
//   // State: component call Workable.SetOnWorkCallback(function(inst, worker, workleft, workdone)) → Workable.SetOnWorkCallback(fn: WorkableOnWorkFn<Inst> | undefined): void (packages/componets/src/workable.ts)
//   inst.components.workable!.SetOnWorkCallback(fish_onhit);
//   // Lua 260: inst:ListenForEvent("stacksizechange", fish_stack_size_changed)
//   // API map: inst.ListenForEvent('stacksizechange', fish_stack_size_changed) dispatches fish_stack_size_changed(inst, data) with data: EventData<'stacksizechange'>. The pusher registers the data shape in EntityEventData.
//   // State: event call EntityScript.ListenForEvent("stacksizechange", function(inst, data)) → PrefabInstance.ListenForEvent<E extends string>(event: E, fn: EntityEventListener<this, EventData<E>>): () => void
//   inst.ListenForEvent('stacksizechange', fish_stack_size_changed);
// }
