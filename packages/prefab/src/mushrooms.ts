import type { ItemEntity } from '@dontstarve-web/inventory';
import { Cookable } from '../../componets/src/cookable';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_MED } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import {
  CALORIES_SMALL,
  HEALING_MED,
  HEALING_SMALL,
  HEALING_TINY,
  SANITY_HUGE,
  SANITY_MED,
  SANITY_SMALL,
  TINY_FUEL,
  type FoodPerish,
} from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

/** prefabs/mushrooms.lua's caps; mushroom_plant.ts ports its mushrooms (mushcommonfn). */
interface MushroomData {
  readonly pickloot: 'red_cap' | 'green_cap' | 'blue_cap';
  readonly sanity: number;
  readonly health: number;
  readonly hunger: number;
  readonly cookedsanity: number;
  readonly cookedhealth: number;
  readonly cookedhunger: number;
}

/** Lua 447-488: `local data`; its other fields are the mushrooms'. */
const data: readonly MushroomData[] = [
  {
    pickloot: 'red_cap',
    sanity: 0,
    health: -HEALING_MED,
    hunger: CALORIES_SMALL,
    cookedsanity: -SANITY_SMALL,
    cookedhealth: HEALING_TINY,
    cookedhunger: 0,
  },
  {
    pickloot: 'green_cap',
    sanity: -SANITY_HUGE,
    health: 0,
    hunger: CALORIES_SMALL,
    cookedsanity: SANITY_MED,
    cookedhealth: -HEALING_TINY,
    cookedhunger: 0,
  },
  {
    pickloot: 'blue_cap',
    sanity: -SANITY_MED,
    health: HEALING_MED,
    hunger: CALORIES_SMALL,
    cookedsanity: SANITY_SMALL,
    cookedhealth: -HEALING_SMALL,
    cookedhunger: 0,
  },
];

const PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'spoiled_food' };
/** SetPerishTime of capcommonfn (Lua 347-350) and cookedcommonfn (Lua 409-412), by item. */
export const MUSHROOM_PERISH: Readonly<Record<string, FoodPerish>> = Object.fromEntries(
  data.flatMap(({ pickloot }) => [
    [pickloot, PERISH],
    [`${pickloot}_cooked`, PERISH],
  ]),
);

// Not ported (Lua 273-300): OnHauntCapOrCooked, which turns a haunted cap into another; pickswitchprefab is not ported.

/** Lua 302-362: `local function capcommonfn`. The item spec and tradable.ts add the inventory components. */
function capcommonfn(inst: ItemEntity, data: MushroomData): void {
  // Lua 320
  inst.addTag('mushroom');
  // Lua 341-345
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = data.health;
  edible.hungervalue = data.hunger;
  edible.sanityvalue = data.sanity;
  edible.foodtype = 'VEGGIE';
  // Lua 347-350
  inst.components.perishable.SetPerishTime(PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = PERISH.replacement;
  // Lua 352. Not ported (Lua 353-354): the OnHauntCapOrCooked reaction and OnSpawnedFromHaunt.
  MakeHauntableLaunchAndPerish(inst);
  // Lua 356-357
  addComponent(inst, 'cookable', Cookable<ItemEntity>).product = `${data.pickloot}_cooked`;
  // Not ported (Lua 359): the snowmandecor component; there are no snowmen.
}

/** Lua 364-415: `local function cookedcommonfn`. */
function cookedcommonfn(inst: ItemEntity, data: MushroomData): void {
  // Lua 392-393
  addComponent(inst, 'fuel', Fuel).fuelvalue = TINY_FUEL;
  // Lua 398. Not ported (Lua 399-400): the OnHauntCapOrCooked reaction and OnSpawnedFromHaunt.
  MakeHauntableLaunchAndPerish(inst);
  // Lua 403-407
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = data.cookedhealth;
  edible.hungervalue = data.cookedhunger;
  edible.sanityvalue = data.cookedsanity;
  edible.foodtype = 'VEGGIE';
  // Lua 409-412
  inst.components.perishable.SetPerishTime(PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = PERISH.replacement;
}

/** Lua 417-445: MakeMushroom's cap and cooked cap, for each mushroom. */
export function mushroomPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  // Lua 336-337, 394-395
  const burn = (inst: ItemEntity) => bindBurnableItem(inst, world);
  return Object.fromEntries(
    data.flatMap(v => {
      const cooked = `${v.pickloot}_cooked`;
      return [
        [v.pickloot, constructedItemPrefab(v.pickloot, world, inst => capcommonfn(inst, v), burn)],
        [cooked, constructedItemPrefab(cooked, world, inst => cookedcommonfn(inst, v), burn)],
      ];
    }),
  );
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 273-300: `local function OnHauntCapOrCooked`. */
// export function OnHauntCapOrCooked<HaunterTypeUnknown>(inst: PrefabInstance, haunter: HaunterTypeUnknown): boolean {
//   void [inst, haunter];
//   if (
//     // Lua 274: math.random() <= TUNING.HAUNT_CHANCE_RARE
//     // State: constant TUNING.HAUNT_CHANCE_RARE = 0.1
//     Math.random() <= 0.1
//   ) {
//     // Lua 275: local x, y, z = inst.Transform:GetWorldPosition()
//     // State: snapshot bind x ← Transform.position
//     // State: snapshot bind y ← Transform.position
//     // State: snapshot bind z ← Transform.position
//     // State: engine-retained read Transform.position via GetWorldPosition() → PrefabInstance.getPosition(): Vector3
//     let { x, y, z } = inst.getPosition();
//     // Lua 276: SpawnPrefab("small_puff").Transform:SetPosition(x, y, z)
//     // State: engine-retained write Transform.position via SetPosition(number (world), number (world), number (world)) ← Transform.position → PrefabInstance.setPosition(x: number, y: number, z: number): void
//     SpawnPrefab('small_puff', inst.getPosition());
//     // Lua 277: local prefab = pickswitchprefab(inst)
//     // State: unknown bind prefab
//     // State: function call pickswitchprefab(EntityScript) [Lua (inst)]
//     let prefab = TODO<PickswitchprefabTypeUnknown>(277);
//     void [prefab];
//     // Lua 278: local new = prefab ~= nil and SpawnPrefab(prefab) or nil
//     // State: alias bind new ← EntityScript
//     // JS draft: const _new = ((prefab !== undefined) ? SpawnPrefab(prefab) : undefined);
//     let _new = TODO<PrefabInstance | undefined>(278);
//     if (
//       // Lua 279: new ~= nil
//       _new !== undefined
//     ) {
//       // Lua 280: new.Transform:SetPosition(x, y, z)
//       // State: engine-retained write Transform.position via SetPosition(number (world), number (world), number (world)) ← Transform.position → PrefabInstance.setPosition(x: number, y: number, z: number): void
//       _new.setPosition(x, y, z);
//       if (
//         // Lua 281: new.components.stackable ~= nil and inst.components.stackable ~= nil and inst.components.stackable:IsStack()
//         // State: component call Stackable.IsStack() → Stackable.IsStack(): boolean (packages/componets/src/stackable.ts)
//         _new.components.stackable !== undefined &&
//         inst.components.stackable !== undefined &&
//         inst.components.stackable!.IsStack()
//       ) {
//         // Lua 282: new.components.stackable:SetStackSize(inst.components.stackable:StackSize())
//         // State: component call Stackable.SetStackSize(...unknown) → Stackable.SetStackSize(sz: number): void (packages/componets/src/stackable.ts)
//         // State: component call Stackable.StackSize() → Stackable.StackSize(): number (packages/componets/src/stackable.ts)
//         _new.components.stackable!.SetStackSize(TODO<number>(282));
//       }
//       if (
//         // Lua 284: new.components.inventoryitem ~= nil and inst.components.inventoryitem ~= nil
//         _new.components.inventoryitem !== undefined &&
//         inst.components.inventoryitem !== undefined
//       ) {
//         // Lua 285: new.components.inventoryitem:InheritMoisture(inst.components.inventoryitem:GetMoisture(), inst.components.inventoryitem:IsWet())
//         // State: component call InventoryItem.InheritMoisture(unknown, ...unknown) → InventoryItem.InheritMoisture(moisture: number, iswet: boolean): void (packages/componets/src/inventoryitem.ts)
//         // State: no TS method inventoryitem:GetMoisture() [Lua (): number]
//         // State: no TS method inventoryitem:IsWet() [Lua (): boolean]
//         TODO<void>(285);
//       }
//       if (
//         // Lua 287: new.components.perishable ~= nil and inst.components.perishable ~= nil
//         _new.components.perishable !== undefined &&
//         inst.components.perishable !== undefined
//       ) {
//         // Lua 288: new.components.perishable:SetPercent(inst.components.perishable:GetPercent())
//         // State: component call Perishable.SetPercent(...unknown) → Perishable.SetPercent(percent: number): void (packages/componets/src/perishable.ts)
//         // State: component call Perishable.GetPercent() → Perishable.GetPercent(): number (packages/componets/src/perishable.ts)
//         _new.components.perishable!.SetPercent(TODO<number>(288));
//       }
//       // Lua 290: new:PushEvent("spawnedfromhaunt", { haunter = haunter, oldPrefab = inst })
//       // State: event call EntityScript.PushEvent("spawnedfromhaunt", { haunter: unknown, oldPrefab: EntityScript }) → PrefabInstance.PushEvent(event: E, ...[data]: EventDataArgs<E>): void
//       _new.PushEvent('spawnedfromhaunt', TODO<EventData<'spawnedfromhaunt'>>(290));
//       // Lua 291: inst:PushEvent("despawnedfromhaunt", { haunter = haunter, newPrefab = new })
//       // State: event call EntityScript.PushEvent("despawnedfromhaunt", { haunter: unknown, newPrefab: EntityScript }) → PrefabInstance.PushEvent(event: E, ...[data]: EventDataArgs<E>): void
//       inst.PushEvent('despawnedfromhaunt', TODO<EventData<'despawnedfromhaunt'>>(291));
//       // Lua 292: inst.persists = false
//       // State: lua-retained write EntityScript.persists: boolean
//       inst.persists = false;
//       // Lua 293: inst.entity:Hide()
//       // State: unknown call entity:Hide()
//       inst.Hide();
//       // Lua 294: inst:DoTaskInTime(0, inst.Remove)
//       // State: task call EntityScript.DoTaskInTime(number, unknown) ← EntityScript.Remove → PrefabInstance.DoTaskInTime(time: number, fn: (inst: this) => void): EntityTask
//       // State: lua-retained read EntityScript.Remove: unknown
//       TODO<void>(294);
//     }
//     // Lua 296: inst.components.hauntable.hauntvalue = TUNING.HAUNT_MEDIUM
//     // State: lua-retained write hauntable.hauntvalue: number | undefined = number
//     // State: constant TUNING.HAUNT_MEDIUM = 5
//     TODO<void>(296);
//     // Lua 297: return true
//     return true;
//   }
//   // Lua 299: return false
//   return false;
// }
