import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { PERISH_MED } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { CALORIES_SMALL, SANITY_SMALL, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { PrefabInstance } from './prefabInstance';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

/** tuning.lua MOON_MUSHROOM_SLEEPTIME. */
const MOON_MUSHROOM_SLEEPTIME = 3;
export const MOON_CAP_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'spoiled_food' };

/** Lua 25-49. */
function mooncap_oneaten(_inst: unknown, eater: unknown): void {
  const { components } = eater as PrefabInstance;
  // Lua 26-28. Not ported: pinnable and fossilizable.
  if (!components.freezable?.IsFrozen()) {
    // Not ported (Lua 32-40): a mount's ridersleep and Wormwood's sleepcloud_lunar.
    // Lua 41-42
    components.sleeper?.AddSleepiness(4, MOON_MUSHROOM_SLEEPTIME);
    // Not ported (Lua 43-47): the grogginess component, which every player has, so none is knocked out either.
    //   eater.components.grogginess:AddGrogginess(2, sleeptime)
  }
}

/** Lua 51-110: `local function capfn`. The item spec and tradable.ts add the inventory components. */
function capfn(inst: ItemEntity): void {
  // Lua 70-71
  inst.addTag('moonmushroom');
  inst.addTag('mushroom');
  // Lua 91-96
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = 0;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = SANITY_SMALL;
  edible.foodtype = 'VEGGIE';
  edible.SetOnEatenFn(mooncap_oneaten);
  // Lua 98-101
  inst.components.perishable.SetPerishTime(MOON_CAP_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = MOON_CAP_PERISH.replacement;
  // Lua 103
  MakeHauntableLaunchAndPerish(inst);
  // Lua 73. Not ported (Lua 105-106): the cookable component; its product, moon_cap_cooked, is not an item yet.
  inst.addTag('cookable');
}

// Not ported (Lua 112-168): mooncap_cooked_oneaten and cookedfn, the moon_cap_cooked item.

/** Lua 170. */
export function moonMushroomPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  // Lua 86-87
  return { moon_cap: constructedItemPrefab('moon_cap', world, capfn, inst => bindBurnableItem(inst, world)) };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 112-116: `local function mooncap_cooked_oneaten`. */
// export function mooncap_cooked_oneaten(inst: MoonCapCookedInstance, eater: PrefabInstance): void {
//   void [inst, eater];
//   if (
//     // Lua 113: eater:IsValid() and eater.components.grogginess ~= nil
//     // State: lifecycle call EntityScript.IsValid() → PrefabInstance.isValid(): boolean
//     eater.isValid() &&
//     // JS draft: (eater.components.grogginess !== undefined)
//     TODO<unknown>(113) !== undefined
//   ) {
//     // Lua 114: eater.components.grogginess:ResetGrogginess()
//     // State: no TS method grogginess:ResetGrogginess() [Lua ()] (component grogginess is not ported)
//     TODO<void>(114);
//   }
// }

// /** Lua 118-168: `local function cookedfn`. `world` is TheWorld, a global in the Lua. */
// export function cookedfn(world: PrefabWorld): MoonCapCookedInstance {
//   // Lua 119: local inst = CreateEntity()
//   // State: alias bind inst ← EntityScript
//   let inst = TODO<MoonCapCookedInstance>(119);
//   inst.BindWorld(world);
//   // Lua 121: inst.entity:AddTransform()
//   // State: lifecycle call Transform via AddTransform() → PrefabInstance.AddTransform(): void
//   inst.AddTransform();
//   // Lua 122: inst.entity:AddAnimState()
//   // API map: entity:AddAnimState is inst.AddAnimState(), which does nothing as inst.AnimState is made on first use; an fn with archive art declares it with inst.sprite.setAnimState(inst.AnimState.json, sprites.archives), sprites being the fn's SpriteResources.
//   // State: lifecycle call AnimState via AddAnimState() → PrefabInstance.AddAnimState(): void
//   inst.AddAnimState();
//   // Lua 123: inst.entity:AddNetwork()
//   // State: network call entity.AddNetwork() (skip replication in single-player)
//   TODO<void>(123);
//   // Lua 125: MakeInventoryPhysics(inst)
//   // State: function call MakeInventoryPhysics(EntityScript) [Lua (inst, mass, rad)]
//   MakeInventoryPhysics(inst);
//   // Lua 127: inst.AnimState:SetBank("moon_cap")
//   // State: engine-retained write AnimState.bank via SetBank("moon_cap") → InstanceAnimState.SetBank(bank: string): void
//   inst.AnimState.SetBank('moon_cap');
//   // Lua 128: inst.AnimState:SetBuild("moon_cap")
//   // State: engine-retained write AnimState.build via SetBuild("moon_cap") → InstanceAnimState.SetBuild(buildArchive: string): void
//   inst.AnimState.SetBuild('moon_cap');
//   // Lua 129: inst.AnimState:PlayAnimation("moon_cap_cooked")
//   // State: engine-retained write AnimState.animation via PlayAnimation("moon_cap_cooked") → InstanceAnimState.PlayAnimation(name: string, loop?: boolean): void
//   inst.AnimState.PlayAnimation('moon_cap_cooked');
//   // Lua 130: inst.scrapbook_anim = "moon_cap_cooked"
//   // State: lua-retained write EntityScript.scrapbook_anim: "moon_cap" | "moon_cap_cooked" = "moon_cap_cooked"
//   inst.scrapbook_anim = 'moon_cap_cooked';
//   // Lua 132: MakeInventoryFloatable(inst, "small", 0.05, 1.0)
//   // State: function call MakeInventoryFloatable(EntityScript, "small", number, number) [Lua (inst, size, offset, scale, swap_bank, float_index, swap_data)]
//   MakeInventoryFloatable(inst, 'small', 0.05, 1);
//   // Lua 134: inst.entity:SetPristine()
//   // State: network call entity.SetPristine() (skip replication in single-player)
//   TODO<void>(134);
//   if (
//     // Lua 135: not TheWorld.ismastersim
//     // State: lua-retained read EntityScript.ismastersim: boolean
//     !TODO<boolean>(135)
//   ) {
//     // Lua 136: return inst
//     return inst;
//   }
//   // Lua 139: inst:AddComponent("stackable")
//   // State: lifecycle call EntityScript.components via AddComponent("stackable") → addComponent [Lua (name)]
//   addComponent(inst, 'stackable', Stackable);
//   // Lua 140: inst.components.stackable.maxsize = TUNING.STACK_SIZE_SMALLITEM
//   // State: lua-retained write stackable.maxsize: number
//   // State: constant TUNING.STACK_SIZE_SMALLITEM = 40
//   inst.components.stackable.maxsize = 40;
//   // Lua 142: inst:AddComponent("tradable")
//   // State: lifecycle call EntityScript.components via AddComponent("tradable") → addComponent [Lua (name)]
//   addComponent(inst, 'tradable', Tradable);
//   // Lua 143: inst:AddComponent("inspectable")
//   // State: lifecycle call EntityScript.components via AddComponent("inspectable") → addComponent [Lua (name)]
//   addComponent(inst, 'inspectable', Inspectable);
//   // Lua 145: inst:AddComponent("fuel")
//   // State: lifecycle call EntityScript.components via AddComponent("fuel") → addComponent [Lua (name)]
//   addComponent(inst, 'fuel', Fuel);
//   // Lua 146: inst.components.fuel.fuelvalue = TUNING.TINY_FUEL
//   // State: lua-retained write fuel.fuelvalue: number
//   // State: constant TUNING.TINY_FUEL = 7.5
//   inst.components.fuel.fuelvalue = 7.5;
//   // Lua 148: MakeSmallBurnable(inst, TUNING.TINY_BURNTIME)
//   // State: function call MakeSmallBurnable(EntityScript, number) [Lua (inst, time, offset, structure, sym)]
//   // State: constant TUNING.TINY_BURNTIME = 3
//   MakeSmallBurnable(inst, 3);
//   // Lua 149: MakeSmallPropagator(inst)
//   // State: function call MakeSmallPropagator(EntityScript) [Lua (inst)]
//   MakeSmallPropagator(inst);
//   // Lua 151: inst:AddComponent("inventoryitem")
//   // State: lifecycle call EntityScript.components via AddComponent("inventoryitem") → addComponent [Lua (name)]
//   addComponent(inst, 'inventoryitem', InventoryItem);
//   // Lua 153: MakeHauntableLaunchAndPerish(inst)
//   // State: function call MakeHauntableLaunchAndPerish(EntityScript) [Lua (inst)]
//   MakeHauntableLaunchAndPerish(inst);
//   // Lua 155: inst:AddComponent("edible")
//   // State: lifecycle call EntityScript.components via AddComponent("edible") → addComponent [Lua (name)]
//   addComponent(inst, 'edible', Edible);
//   // Lua 156: inst.components.edible.healthvalue = 0
//   // State: lua-retained write edible.healthvalue: number
//   inst.components.edible.healthvalue = 0;
//   // Lua 157: inst.components.edible.hungervalue = -TUNING.CALORIES_SMALL
//   // State: lua-retained write edible.hungervalue: number = unknown
//   // State: constant TUNING.CALORIES_SMALL = 12.5
//   inst.components.edible.hungervalue = -12.5;
//   // Lua 158: inst.components.edible.sanityvalue = -TUNING.SANITY_SMALL
//   // State: lua-retained write edible.sanityvalue: number = unknown
//   // State: constant TUNING.SANITY_SMALL = 10
//   inst.components.edible.sanityvalue = -10;
//   // Lua 159: inst.components.edible.foodtype = FOODTYPE.VEGGIE
//   // State: lua-retained write edible.foodtype: string | undefined = string
//   // State: constant FOODTYPE.VEGGIE = "VEGGIE"
//   inst.components.edible.foodtype = 'VEGGIE';
//   // Lua 160: inst.components.edible:SetOnEatenFn(mooncap_cooked_oneaten)
//   // State: component call Edible.SetOnEatenFn(function(inst, eater)) → Edible.SetOnEatenFn(fn: EdibleOnEatenFn | undefined): void (packages/componets/src/edible.ts)
//   inst.components.edible.SetOnEatenFn(mooncap_cooked_oneaten);
//   // Lua 162: inst:AddComponent("perishable")
//   // State: lifecycle call EntityScript.components via AddComponent("perishable") → addComponent [Lua (name)]
//   // Ported: the constructor of ItemEntity adds perishable, with the wetness of the item.
//   // Lua 163: inst.components.perishable:SetPerishTime(TUNING.PERISH_MED)
//   // State: component call Perishable.SetPerishTime(number) → Perishable.SetPerishTime(time: number): void (packages/componets/src/perishable.ts)
//   // State: constant TUNING.PERISH_MED = 4800
//   inst.components.perishable.SetPerishTime(4800);
//   // Lua 164: inst.components.perishable:StartPerishing()
//   // State: component call Perishable.StartPerishing() → Perishable.StartPerishing(): void (packages/componets/src/perishable.ts)
//   inst.components.perishable.StartPerishing();
//   // Lua 165: inst.components.perishable.onperishreplacement = "spoiled_food"
//   // State: lua-retained write perishable.onperishreplacement: string | undefined = "spoiled_food"
//   inst.components.perishable.onperishreplacement = 'spoiled_food';
//   // Lua 167: return inst
//   return inst;
// }
