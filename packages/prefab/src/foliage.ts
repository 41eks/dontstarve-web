import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_FAST } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { HEALING_TINY, TINY_FUEL, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndIgnite } from './standardcomponents';

export const FOLIAGE_ID = 'foliage';
export const FOLIAGE_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };

/**
 * Lua 18-83: `local function fn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 33
  inst.addTag('cattoy');
  // Lua 35
  inst.addTag('dryable');
  // Lua 60-63
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'VEGGIE';
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = 0;
  // Lua 52-53
  addComponent(inst, 'fuel', Fuel).fuelvalue = TINY_FUEL;
  // Lua 65-68
  inst.components.perishable.SetPerishTime(FOLIAGE_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = FOLIAGE_PERISH.replacement;
  // Not ported (Lua 70-74): the dryable component; there are no drying racks.
  //   inst:AddComponent("dryable")
  //   inst.components.dryable:SetProduct("foliage_dried")
  //   inst.components.dryable:SetDryTime(TUNING.DRY_FAST)
  //   inst.components.dryable:SetBuildFile("meat_rack_food_petals")
  //   inst.components.dryable:SetDriedBuildFile("meat_rack_food_petals")
  // Lua 80
  MakeHauntableLaunchAndIgnite(inst);
}

export function foliagePrefabs(world: ItemPrefabWorld): Record<typeof FOLIAGE_ID, ItemPrefabDefinition> {
  return {
    [FOLIAGE_ID]: constructedItemPrefab(FOLIAGE_ID, world, fn, inst => bindBurnableItem(inst, world)),
  };
}

// Not ported (Lua 85-110): cooked_fn, `quagmire_foliage_cooked` of the Quagmire event.

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 85-110: `local function cooked_fn`. `world` is TheWorld, a global in the Lua. */
// export function cooked_fn(world: PrefabWorld): QuagmireFoliageCookedInstance {
//   // Lua 86: local inst = CreateEntity()
//   // State: alias bind inst ← EntityScript
//   let inst = CreateEntity(world) as QuagmireFoliageCookedInstance;
//   // Lua 88: inst.entity:AddTransform()
//   // State: lifecycle call Transform via AddTransform() → PrefabInstance.AddTransform(): void
//   inst.AddTransform();
//   // Lua 89: inst.entity:AddAnimState()
//   // API map: entity:AddAnimState is inst.AddAnimState(), which does nothing as inst.AnimState is made on first use; an fn with archive art declares it with inst.sprite.setAnimState(inst.AnimState.json, sprites.archives), sprites being the fn's SpriteResources.
//   // State: lifecycle call AnimState via AddAnimState() → PrefabInstance.AddAnimState(): void
//   inst.AddAnimState();
//   // Lua 90: inst.entity:AddNetwork()
//   // State: network call entity.AddNetwork() (skip replication in single-player)
//   TODO<void>(90);
//   // Lua 92: MakeInventoryPhysics(inst)
//   // State: function call MakeInventoryPhysics(EntityScript) [Lua (inst, mass, rad)]
//   MakeInventoryPhysics(inst);
//   // Lua 93: MakeInventoryFloatable(inst)
//   // State: function call MakeInventoryFloatable(EntityScript) [Lua (inst, size, offset, scale, swap_bank, float_index, swap_data)]
//   MakeInventoryFloatable(inst);
//   // Lua 95: inst.AnimState:SetBank("foliage")
//   // State: engine-retained write AnimState.bank via SetBank("foliage") → InstanceAnimState.SetBank(bank: string): void
//   inst.AnimState.SetBank('foliage');
//   // Lua 96: inst.AnimState:SetBuild("foliage")
//   // State: engine-retained write AnimState.build via SetBuild("foliage") → InstanceAnimState.SetBuild(buildArchive: string): void
//   inst.AnimState.SetBuild('foliage');
//   // Lua 97: inst.AnimState:PlayAnimation("cooked")
//   // State: engine-retained write AnimState.animation via PlayAnimation("cooked") → InstanceAnimState.PlayAnimation(name: string, loop?: boolean): void
//   inst.AnimState.PlayAnimation('cooked');
//   // Lua 99: inst:AddTag("quagmire_stewable")
//   // State: engine-retained write Entity.tags via AddTag("quagmire_stewable") → PrefabInstance.addTag(tag: string): void
//   inst.addTag('quagmire_stewable');
//   // Lua 101: inst.entity:SetPristine()
//   // State: network call entity.SetPristine() (skip replication in single-player)
//   TODO<void>(101);
//   if (
//     // Lua 103: not TheWorld.ismastersim
//     // State: lua-retained read EntityScript.ismastersim: boolean
//     !TODO<boolean>(103)
//   ) {
//     // Lua 104: return inst
//     return inst;
//   }
//   // Lua 107: event_server_data("quagmire", "prefabs/foliage").master_postinit_cooked(inst)
//   // State: function call event_server_data("quagmire", "prefabs/foliage").master_postinit_cooked(EntityScript)
//   // State: function call event_server_data("quagmire", "prefabs/foliage") [Lua (eventname, path)]
//   TODO<void>(107);
//   // Lua 109: return inst
//   return inst;
// }
