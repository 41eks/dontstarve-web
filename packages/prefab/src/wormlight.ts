import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_MED } from '../../componets/src/perishable';
import { addComponent } from './components';
import { CALORIES_MED, type FoodPerish, HEALING_MEDSMALL, HEALING_SMALL, LARGE_FUEL, SANITY_SMALL } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { PrefabLocalLight } from './localLight';

export const WORMLIGHT_ID = 'wormlight';
export const WORMLIGHT_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'spoiled_food' };

/** Lua 75-79. */
const LIGHT: PrefabLocalLight = {
  falloff: 0.7,
  intensity: 0.5,
  radius: dstUnitsToWorld(0.5),
  colour: [169 / 255, 231 / 255, 245 / 255],
};

/** Lua 60-115: `local function item_commonfn`; wormlight_lesser.ts ports the lesser one from its recorded schema. */
function item_commonfn(inst: ItemEntity, masterfn: (edible: Edible, fuel: Fuel) => void): void {
  // Lua 81-83
  inst.addTag('lightbattery');
  inst.addTag('vasedecoration');
  inst.addTag('light');
  // Lua 97. Not ported (Lua 96): the vasedecoration component.
  const edible = addComponent(inst, 'edible', Edible);
  // Lua 99-102
  inst.components.perishable.SetPerishTime(WORMLIGHT_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = WORMLIGHT_PERISH.replacement;
  // Lua 104-105
  const fuel = addComponent(inst, 'fuel', Fuel);
  fuel.fueltype = 'WORMLIGHT';
  // Lua 110-112
  masterfn(edible, fuel);
}

/** Lua 117-131: `local function itemfn`. */
function itemfn(inst: ItemEntity): void {
  item_commonfn(inst, (edible, fuel) => {
    // Lua 122-125
    edible.foodtype = 'VEGGIE';
    edible.healthvalue = HEALING_MEDSMALL + HEALING_SMALL;
    edible.hungervalue = CALORIES_MED;
    edible.sanityvalue = -SANITY_SMALL;
    // Not ported (Lua 30-54, 126): item_oneaten, whose wormlight_light needs the spell component.
    //   inst.components.edible:SetOnEatenFn(item_oneaten)
    // Lua 128
    fuel.fuelvalue = LARGE_FUEL * 1.33;
  });
}

export function wormlightPrefabs(world: ItemPrefabWorld): Record<typeof WORMLIGHT_ID, ItemPrefabDefinition> {
  return {
    [WORMLIGHT_ID]: constructedItemPrefab(WORMLIGHT_ID, world, itemfn, inst => {
      // Lua 71
      inst.sprite.setAnimState(inst.AnimState.json);
      inst.AnimState.SetBloomEffectHandle();
      inst.light.set(LIGHT);
    }),
  };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 30-50: `local function create_light`. */
// export function create_light<EaterTypeUnknown>(eater: EaterTypeUnknown, lightprefab: string): void {
//   void [eater, lightprefab];
//   if (
//     // Lua 31: eater.wormlight ~= nil
//     TODO<PrefabInstance | undefined>(31) !== undefined
//   ) {
//     if (
//       // Lua 32: eater.wormlight.prefab == lightprefab
//       TODO<unknown>(32) === lightprefab
//     ) {
//       // Lua 33: eater.wormlight.components.spell.lifetime = 0
//       // State: lua-retained write spell.lifetime: number | unknown = number (component spell is not ported)
//       TODO<void>(33);
//       // Lua 34: eater.wormlight.components.spell:ResumeSpell()
//       // State: no TS method spell:ResumeSpell() [Lua ()] (component spell is not ported)
//       TODO<void>(34);
//       // Lua 35: return
//       return;
//     } else {
//       // Lua 37: eater.wormlight.components.spell:OnFinish()
//       // State: no TS method spell:OnFinish() [Lua ()] (component spell is not ported)
//       TODO<void>(37);
//     }
//   }
//   // Lua 41: local light = SpawnPrefab(lightprefab)
//   // State: alias bind light ← EntityScript
//   // JS draft: const light = SpawnPrefab(lightprefab);
//   let light = SpawnPrefab(lightprefab, TODO<Vector3>(41));
//   // Lua 42: light.components.spell:SetTarget(eater)
//   // State: no TS method spell:SetTarget(unknown) [Lua (target)] (component spell is not ported)
//   TODO<void>(42);
//   if (
//     // Lua 43: light:IsValid()
//     // State: lifecycle call EntityScript.IsValid() → PrefabInstance.isValid(): boolean
//     light!.isValid()
//   ) {
//     if (
//       // Lua 44: light.components.spell.target == nil
//       // State: lua-retained read spell.target: EntityScript | nil (component spell is not ported)
//       TODO<unknown>(44) === undefined
//     ) {
//       // Lua 45: light:Remove()
//       // State: lifecycle call EntityScript.Remove() → PrefabInstance.remove(): void
//       light!.remove();
//     } else {
//       // Lua 47: light.components.spell:StartSpell()
//       // State: no TS method spell:StartSpell() [Lua ()] (component spell is not ported)
//       TODO<void>(47);
//     }
//   }
// }

// /** Lua 52-54: `local function item_oneaten`. */
// export function item_oneaten<EaterTypeUnknown>(inst: PrefabInstance, eater: EaterTypeUnknown): void {
//   void [inst, eater];
//   // Lua 53: create_light(eater, "wormlight_light")
//   // State: function call create_light(unknown, "wormlight_light") [Lua (eater, lightprefab)]
//   TODO<void>(53);
// }
