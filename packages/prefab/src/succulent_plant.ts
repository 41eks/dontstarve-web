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

export const SUCCULENT_PICKED_ID = 'succulent_picked';
export const SUCCULENT_PICKED_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };

/**
 * Lua 84-143: `local function invfn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function invfn(inst: ItemEntity): void {
  // Lua 97
  inst.addTag('cattoy');
  // Lua 99
  inst.addTag('dryable');
  // Lua 124-127
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'VEGGIE';
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = 0;
  // Lua 116-117
  addComponent(inst, 'fuel', Fuel).fuelvalue = TINY_FUEL;
  // Lua 129-132
  inst.components.perishable.SetPerishTime(SUCCULENT_PICKED_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = SUCCULENT_PICKED_PERISH.replacement;
  // Not ported (Lua 134-138): the dryable component; there are no drying racks.
  //   inst:AddComponent("dryable")
  //   inst.components.dryable:SetProduct("succulent_picked_dried")
  //   inst.components.dryable:SetDryTime(TUNING.DRY_FAST)
  //   inst.components.dryable:SetBuildFile("meat_rack_food_petals")
  //   inst.components.dryable:SetDriedBuildFile("meat_rack_food_petals")
  // Lua 140
  MakeHauntableLaunchAndIgnite(inst);
}

export function succulentPickedPrefabs(
  world: ItemPrefabWorld,
): Record<typeof SUCCULENT_PICKED_ID, ItemPrefabDefinition> {
  return {
    [SUCCULENT_PICKED_ID]: constructedItemPrefab(SUCCULENT_PICKED_ID, world, invfn, inst =>
      bindBurnableItem(inst, world),
    ),
  };
}

// Not ported (Lua 23-82): SetupPlant, onsave, onload and plantfn, the `succulent_plant` it is picked from.

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 23-33: `local function SetupPlant`. */
// export function SetupPlant<PlantidTypeUnknown>(inst: SucculentPlantInstance, plantid: PlantidTypeUnknown): void {
//   void [inst, plantid];
//   if (
//     // Lua 24: inst.plantid == nil
//     // State: lua-retained read EntityScript.plantid: unknown
//     inst.plantid === undefined
//   ) {
//     // Lua 25: inst.plantid = plantid or math.random(5)
//     // State: lua-retained write EntityScript.plantid: unknown
//     TODO<void>(25);
//   }
//   if (
//     // Lua 28: inst.plantid == 1
//     // State: lua-retained read EntityScript.plantid: unknown
//     inst.plantid === 1
//   ) {
//     // Lua 29: inst.AnimState:ClearOverrideSymbol("Symbol_1")
//     // State: engine-retained write AnimState.symbolOverrides via ClearOverrideSymbol("Symbol_1") → SpriteState.setSymbolOverride(symbol: string, archive?: string, sourceSymbol?: string): void
//     TODO<void>(29);
//   } else {
//     // Lua 31: inst.AnimState:OverrideSymbol("Symbol_1", "succulent", "Symbol_"..tostring(inst.plantid))
//     // State: engine-retained write AnimState.symbolOverrides via OverrideSymbol("Symbol_1", "succulent", string) → InstanceAnimState.OverrideSymbol(symbol: string, build: string, sourceSymbol: string): void
//     // State: lua-retained read EntityScript.plantid: unknown
//     TODO<void>(31);
//   }
// }

// /** Lua 35-37: `local function onsave`. */
// export function onsave(inst: SucculentPlantInstance, data: EntityPersistData & SucculentPlantSaveData): void {
//   void [inst, data];
//   // Lua 36: data.plantid = inst.plantid
//   // State: lua-retained read EntityScript.plantid: unknown
//   TODO<void>(36);
// }

// /** Lua 39-41: `local function onload`. */
// export function onload(inst: SucculentPlantInstance, data: EntityPersistData & SucculentPlantSaveData): void {
//   void [inst, data];
//   // Lua 40: SetupPlant(inst, data ~= nil and data.plantid or nil)
//   // State: function call SetupPlant(EntityScript, unknown) [Lua (inst, plantid)]
//   TODO<void>(40);
// }

// /** Lua 43-82: `local function plantfn`. `world` is TheWorld, a global in the Lua. */
// export function plantfn(world: PrefabWorld): SucculentPlantInstance {
//   // Lua 44: local inst = CreateEntity()
//   // State: alias bind inst ← EntityScript
//   let inst = CreateEntity(world) as SucculentPlantInstance;
//   // Lua 46: inst.entity:AddTransform()
//   // State: lifecycle call Transform via AddTransform() → PrefabInstance.AddTransform(): void
//   inst.AddTransform();
//   // Lua 47: inst.entity:AddAnimState()
//   // API map: entity:AddAnimState is inst.AddAnimState(), which does nothing as inst.AnimState is made on first use; an fn with archive art declares it with inst.sprite.setAnimState(inst.AnimState.json, sprites.archives), sprites being the fn's SpriteResources.
//   // State: lifecycle call AnimState via AddAnimState() → PrefabInstance.AddAnimState(): void
//   inst.AddAnimState();
//   // Lua 48: inst.entity:AddNetwork()
//   // State: network call entity.AddNetwork() (skip replication in single-player)
//   TODO<void>(48);
//   // Lua 50: inst.AnimState:SetBank("succulent")
//   // State: engine-retained write AnimState.bank via SetBank("succulent") → InstanceAnimState.SetBank(bank: string): void
//   inst.AnimState.SetBank('succulent');
//   // Lua 51: inst.AnimState:SetBuild("succulent")
//   // State: engine-retained write AnimState.build via SetBuild("succulent") → InstanceAnimState.SetBuild(buildArchive: string): void
//   inst.AnimState.SetBuild('succulent');
//   // Lua 52: inst.AnimState:PlayAnimation("idle")
//   // State: engine-retained write AnimState.animation via PlayAnimation("idle") → InstanceAnimState.PlayAnimation(name: string, loop?: boolean): void
//   inst.AnimState.PlayAnimation('idle');
//   // Lua 54: inst:AddTag("succulent")
//   // State: engine-retained write Entity.tags via AddTag("succulent") → PrefabInstance.addTag(tag: string): void
//   inst.addTag('succulent');
//   // Lua 56: inst.entity:SetPristine()
//   // State: network call entity.SetPristine() (skip replication in single-player)
//   TODO<void>(56);
//   if (
//     // Lua 58: not TheWorld.ismastersim
//     // State: lua-retained read EntityScript.ismastersim: boolean
//     !TODO<boolean>(58)
//   ) {
//     // Lua 59: return inst
//     return inst;
//   }
//   // Lua 62: inst:AddComponent("inspectable")
//   // State: lifecycle call EntityScript.components via AddComponent("inspectable") → addComponent [Lua (name)]
//   addComponent(inst, 'inspectable', Inspectable);
//   // Lua 64: inst:AddComponent("pickable")
//   // State: lifecycle call EntityScript.components via AddComponent("pickable") → addComponent [Lua (name)]
//   addComponent(inst, 'pickable', Pickable);
//   // Lua 65: inst.components.pickable.picksound = "dontstarve/wilson/pickup_plants"
//   // State: lua-retained write pickable.picksound: string | undefined = "dontstarve/wilson/pickup_plants"
//   inst.components.pickable.picksound = 'dontstarve/wilson/pickup_plants';
//   // Lua 66: inst.components.pickable:SetUp("succulent_picked")
//   // State: component call Pickable.SetUp("succulent_picked") → Pickable.SetUp(product: string | undefined, regen?: number, number?: number): void (packages/prefab/src/components/pickable.ts)
//   inst.components.pickable.SetUp('succulent_picked');
//   // Lua 67: inst.components.pickable.remove_when_picked = true
//   // State: lua-retained write pickable.remove_when_picked: boolean
//   inst.components.pickable.remove_when_picked = true;
//   // Lua 68: inst.components.pickable.quickpick = true
//   // State: lua-retained write pickable.quickpick: boolean
//   inst.components.pickable.quickpick = true;
//   // Lua 70: MakeSmallBurnable(inst)
//   // State: function call MakeSmallBurnable(EntityScript) [Lua (inst, time, offset, structure, sym)]
//   MakeSmallBurnable(inst);
//   // Lua 71: MakeSmallPropagator(inst)
//   // State: function call MakeSmallPropagator(EntityScript) [Lua (inst)]
//   MakeSmallPropagator(inst);
//   // Lua 73: MakeHauntableIgnite(inst)
//   // State: function call MakeHauntableIgnite(EntityScript) [Lua (inst)]
//   MakeHauntableIgnite(inst);
//   // Lua 76: inst.OnSave = onsave
//   // State: lua-retained write EntityScript.OnSave: function(inst, data)
//   inst.OnSave = onsave;
//   // Lua 77: inst.OnLoad = onload
//   // State: lua-retained write EntityScript.OnLoad: function(inst, data)
//   inst.OnLoad = onload;
//   // Lua 79: inst:DoTaskInTime(0, SetupPlant)
//   // State: task call EntityScript.DoTaskInTime(number, function(inst, plantid)) → PrefabInstance.DoTaskInTime(time: number, fn: (inst: this) => void): EntityTask
//   // JS draft: inst.DoTaskInTime(0, SetupPlant);
//   TODO<void>(79);
//   // Lua 81: return inst
//   return inst;
// }
