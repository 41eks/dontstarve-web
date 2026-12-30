import type { ItemEntity } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_MED } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { CALORIES_TINY, type FoodPerish, HEALING_TINY, MED_FUEL, SANITY_MED, SANITY_SMALL } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export const BOATPATCH_KELP_ID = 'boatpatch_kelp';
export const BOATPATCH_KELP_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'spoiled_food' };

/** Lua 25-41: CacheKelpRecipeCost: recipes.lua makes a boatpatch_kelp from 3 kelp, also the default. */
const KELP_RECIPE_COST = 3;

/**
 * Lua 93-132: `local function fn_kelp`, with the parts of fn_wood (Lua 43-91) it keeps. Not ported: boatpatch itself, and
 * the boatpatch and repairer components (Lua 69-74, 109-113), for no boat leak can be repaired yet.
 */
function fn_kelp(inst: ItemEntity): void {
  // Lua 52-53
  inst.addTag('allow_action_on_impassable');
  inst.addTag('boat_patch');
  // Lua 85-86
  addComponent(inst, 'fuel', Fuel).fuelvalue = MED_FUEL * 2;
  // Lua 88
  MakeHauntableLaunch(inst);
  // Lua 96
  inst.addTag('show_spoilage');
  // Lua 117
  addComponent(inst, 'bait', Bait);
  // Lua 120-123
  inst.components.perishable.SetPerishTime(BOATPATCH_KELP_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = BOATPATCH_KELP_PERISH.replacement;
  // Lua 125-129
  const edible = addComponent(inst, 'edible', Edible);
  edible.hungervalue = CALORIES_TINY * KELP_RECIPE_COST;
  edible.healthvalue = -HEALING_TINY * KELP_RECIPE_COST;
  edible.sanityvalue = -SANITY_SMALL * KELP_RECIPE_COST - SANITY_MED;
  edible.foodtype = 'VEGGIE';
}

export function boatpatchPrefabs(world: ItemPrefabWorld): Record<typeof BOATPATCH_KELP_ID, ItemPrefabDefinition> {
  return {
    // Lua 82-83, 115
    [BOATPATCH_KELP_ID]: constructedItemPrefab(BOATPATCH_KELP_ID, world, fn_kelp, inst =>
      bindBurnableItem(inst, world),
    ),
  };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 43-91: `local function fn_wood`. `world` is TheWorld, a global in the Lua. */
// export function fn_wood(world: PrefabWorld): BoatpatchInstance | BoatpatchKelpInstance {
//   // Lua 44: local inst = CreateEntity()
//   // State: alias bind inst ← EntityScript
//   let inst = TODO<BoatpatchInstance | BoatpatchKelpInstance>(44);
//   inst.BindWorld(world);
//   // Lua 46: inst.entity:AddTransform()
//   // State: lifecycle call Transform via AddTransform() → PrefabInstance.AddTransform(): void
//   inst.AddTransform();
//   // Lua 47: inst.entity:AddAnimState()
//   // API map: entity:AddAnimState is inst.AddAnimState(), which does nothing as inst.AnimState is made on first use; an fn with archive art declares it with inst.sprite.setAnimState(inst.AnimState.json, sprites.archives), sprites being the fn's SpriteResources.
//   // State: lifecycle call AnimState via AddAnimState() → PrefabInstance.AddAnimState(): void
//   inst.AddAnimState();
//   // Lua 48: inst.entity:AddSoundEmitter()
//   // State: lifecycle call SoundEmitter via AddSoundEmitter() → PrefabInstance.AddSoundEmitter({ atListener = false, position = () => this.getPosition(), }?: { atListener?: boolean; position?: () => ReadonlyVector3 }): SoundEmitter
//   inst.AddSoundEmitter();
//   // Lua 49: inst.entity:AddMiniMapEntity()
//   // State: lifecycle call MiniMapEntity via AddMiniMapEntity()
//   TODO<void>(49);
//   // Lua 50: inst.entity:AddNetwork()
//   // State: network call entity.AddNetwork() (skip replication in single-player)
//   TODO<void>(50);
//   // Lua 52: inst:AddTag("allow_action_on_impassable")
//   // State: engine-retained write Entity.tags via AddTag("allow_action_on_impassable") → PrefabInstance.addTag(tag: string): void
//   inst.addTag('allow_action_on_impassable');
//   // Lua 53: inst:AddTag("boat_patch")
//   // State: engine-retained write Entity.tags via AddTag("boat_patch") → PrefabInstance.addTag(tag: string): void
//   inst.addTag('boat_patch');
//   // Lua 55: MakeInventoryPhysics(inst)
//   // State: function call MakeInventoryPhysics(EntityScript) [Lua (inst, mass, rad)]
//   MakeInventoryPhysics(inst);
//   // Lua 57: inst.AnimState:SetBank("boat_repair")
//   // State: engine-retained write AnimState.bank via SetBank("boat_repair") → InstanceAnimState.SetBank(bank: string): void
//   inst.AnimState.SetBank('boat_repair');
//   // Lua 58: inst.AnimState:SetBuild("boat_repair_build")
//   // State: engine-retained write AnimState.build via SetBuild("boat_repair_build") → InstanceAnimState.SetBuild(buildArchive: string): void
//   inst.AnimState.SetBuild('boat_repair_build');
//   // Lua 59: inst.AnimState:PlayAnimation("item")
//   // State: engine-retained write AnimState.animation via PlayAnimation("item") → InstanceAnimState.PlayAnimation(name: string, loop?: boolean): void
//   inst.AnimState.PlayAnimation('item');
//   // Lua 61: MakeInventoryFloatable(inst, "med", 0.1)
//   // State: function call MakeInventoryFloatable(EntityScript, "med", number) [Lua (inst, size, offset, scale, swap_bank, float_index, swap_data)]
//   MakeInventoryFloatable(inst, 'med', 0.1);
//   // Lua 63: inst.entity:SetPristine()
//   // State: network call entity.SetPristine() (skip replication in single-player)
//   TODO<void>(63);
//   if (
//     // Lua 65: not TheWorld.ismastersim
//     // State: lua-retained read EntityScript.ismastersim: boolean
//     !TODO<boolean>(65)
//   ) {
//     // Lua 66: return inst
//     return inst;
//   }
//   // Lua 69: inst:AddComponent("boatpatch")
//   // State: lifecycle call EntityScript.components via AddComponent("boatpatch") → addComponent [Lua (name)]
//   TODO<void>(69);
//   // Lua 71: inst:AddComponent("repairer")
//   // State: lifecycle call EntityScript.components via AddComponent("repairer") → addComponent [Lua (name)]
//   // API map: TS constructs Repairer(inst, repairmaterial, workrepairvalue, healthrepairvalue?).
//   addComponent(inst, 'repairer', Repairer, TODO<string>(71), TODO<number>(71));
//   // Lua 72: inst.components.repairer.repairmaterial = MATERIALS.WOOD
//   // State: lua-retained write repairer.repairmaterial: string
//   // State: constant MATERIALS.WOOD = "wood"
//   TODO<void>(72);
//   // Lua 73: inst.components.repairer.healthrepairvalue = TUNING.REPAIR_LOGS_HEALTH * 2
//   // State: lua-retained write repairer.healthrepairvalue: number
//   // State: constant TUNING.REPAIR_LOGS_HEALTH = 12.5
//   TODO<void>(73);
//   // Lua 74: inst.components.repairer.boatrepairsound = "turnoftides/common/together/boat/repair_with_wood"
//   // State: lua-retained write repairer.boatrepairsound: "turnoftides/common/together/boat/repair_with_wood" | "meta4/boat_patch/kelp_place" = "turnoftides/common/together/boat/repair_with_wood"
//   TODO<void>(74);
//   // Lua 76: inst:AddComponent("stackable")
//   // State: lifecycle call EntityScript.components via AddComponent("stackable") → addComponent [Lua (name)]
//   addComponent(inst, 'stackable', Stackable);
//   // Lua 77: inst.components.stackable.maxsize = TUNING.STACK_SIZE_MEDITEM
//   // State: lua-retained write stackable.maxsize: number
//   // State: constant TUNING.STACK_SIZE_MEDITEM = 20
//   inst.components.stackable.maxsize = 20;
//   // Lua 79: inst:AddComponent("inventoryitem")
//   // State: lifecycle call EntityScript.components via AddComponent("inventoryitem") → addComponent [Lua (name)]
//   addComponent(inst, 'inventoryitem', InventoryItem);
//   // Lua 80: inst:AddComponent("inspectable")
//   // State: lifecycle call EntityScript.components via AddComponent("inspectable") → addComponent [Lua (name)]
//   addComponent(inst, 'inspectable', Inspectable);
//   // Lua 82: MakeSmallBurnable(inst, TUNING.MED_BURNTIME)
//   // State: function call MakeSmallBurnable(EntityScript, number) [Lua (inst, time, offset, structure, sym)]
//   // State: constant TUNING.MED_BURNTIME = 15
//   MakeSmallBurnable(inst, 15);
//   // Lua 83: MakeSmallPropagator(inst)
//   // State: function call MakeSmallPropagator(EntityScript) [Lua (inst)]
//   MakeSmallPropagator(inst);
//   // Lua 85: inst:AddComponent("fuel")
//   // State: lifecycle call EntityScript.components via AddComponent("fuel") → addComponent [Lua (name)]
//   addComponent(inst, 'fuel', Fuel);
//   // Lua 86: inst.components.fuel.fuelvalue = TUNING.MED_FUEL * 2
//   // State: lua-retained write fuel.fuelvalue: number
//   // State: constant TUNING.MED_FUEL = 45
//   inst.components.fuel.fuelvalue = 45 * 2;
//   // Lua 88: MakeHauntableLaunch(inst)
//   // State: function call MakeHauntableLaunch(EntityScript) [Lua (inst)]
//   MakeHauntableLaunch(inst);
//   // Lua 90: return inst
//   return inst;
// }
