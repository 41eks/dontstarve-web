import type { ItemEntity } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Edible } from '../../componets/src/edible';
import { addComponent } from './components';
import { CALORIES_SMALL, type FoodPerish, HEALING_TINY } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { PrefabLocalLight } from './localLight';

/** tuning.lua MOONGLASS_CHARGED_PERISH_TIME. */
const MOONGLASS_CHARGED_PERISH_TIME = 720;
export const MOONGLASS_CHARGED_PERISH: FoodPerish = {
  perishTime: MOONGLASS_CHARGED_PERISH_TIME,
  replacement: 'moonglass',
};

/** Lua 128-131. */
const LIGHT: PrefabLocalLight = {
  colour: [111 / 255, 111 / 255, 227 / 255],
  intensity: 0.75,
  falloff: 0.5,
  radius: dstUnitsToWorld(1),
};

/**
 * Lua 35-96: createglass's `local function fn`. The catalog holds moonglass's art and sinking. Not ported: the random
 * shard and its save (Lua 3-19, 84-89), and MakeHauntableLaunchAndSmash (Lua 82).
 */
function fn(inst: ItemEntity): void {
  // Lua 51-53
  inst.addTag('moonglass_piece');
  inst.addTag('lunarhaildebris');
  inst.addTag('quakedebris');
  // Lua 75-78
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'LUNAR_SHARDS';
  edible.hungervalue = CALORIES_SMALL;
  edible.healthvalue = HEALING_TINY;
  // Lua 80
  addComponent(inst, 'bait', Bait);
}

/** Lua 120-137: `local function infused_preinit`. Not ported (Lua 134): displayadjectivefn. */
function infused_preinit(inst: ItemEntity): void {
  // Lua 122
  inst.sprite.setAnimState(inst.AnimState.json);
  inst.AnimState.SetBloomEffectHandle();
  // Lua 125-126
  inst.addTag('show_spoilage');
  inst.addTag('infusedshard');
}

/** Lua 139-148: `local function infused_postinit`. Its light needs no onpickup or ondropped: a held item shows none. */
function infused_postinit(inst: ItemEntity): void {
  // Lua 140-143
  inst.components.perishable.SetPerishTime(MOONGLASS_CHARGED_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = MOONGLASS_CHARGED_PERISH.replacement;
}

/** Lua 150-151. Not ported (Lua 110): moonglass's snowmandecor component; there are no snowmen. */
export function moonglassPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    moonglass: constructedItemPrefab('moonglass', world, fn),
    moonglass_charged: constructedItemPrefab(
      'moonglass_charged',
      world,
      inst => {
        infused_preinit(inst);
        fn(inst);
        infused_postinit(inst);
      },
      inst => inst.light.set(LIGHT),
    ),
  };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 5-11: `local function set_glass_type`. */
// export function set_glass_type<NameTypeUnknown>(inst: PrefabInstance, name: NameTypeUnknown): void {
//   void [inst, name];
//   if (
//     // Lua 6: inst.glassname == nil or (name ~= nil and inst.glassname ~= name)
//     // State: lua-retained read EntityScript.glassname: unknown
//     TODO<unknown>(6) === undefined ||
//     (name !== undefined && TODO<unknown>(6) !== name)
//   ) {
//     // Lua 7: inst.glassname = name or (GLASS_NAMES[math.random(#GLASS_NAMES)])
//     // State: lua-retained write EntityScript.glassname: unknown
//     TODO<void>(7);
//     // Lua 9: inst.AnimState:PlayAnimation(inst.glassname)
//     // State: engine-retained write AnimState.animation via PlayAnimation(unknown) ← EntityScript.glassname → InstanceAnimState.PlayAnimation(name: string, loop?: boolean): void
//     // State: lua-retained read EntityScript.glassname: unknown
//     inst.AnimState.PlayAnimation(TODO<string>(9));
//   }
// }

// /** Lua 13-15: `local function on_save`. */
// export function on_save<DataTypeUnknown>(inst: PrefabInstance, data: DataTypeUnknown): void {
//   void [inst, data];
//   // Lua 14: data.glassname = inst.glassname
//   // State: lua-retained read EntityScript.glassname: unknown
//   TODO<void>(14);
// }

// /** Lua 17-19: `local function on_load`. */
// export function on_load<DataTypeUnknown>(inst: PrefabInstance, data: DataTypeUnknown): void {
//   void [inst, data];
//   // Lua 18: set_glass_type(inst, data ~= nil and data.glassname or nil)
//   // State: function call set_glass_type(EntityScript, unknown) [Lua (inst, name)]
//   TODO<void>(18);
// }

// /** Lua 114-118: `local function displayadjectivefn`. */
// export function displayadjectivefn(inst: PrefabInstance): DisplayadjectivefnTypeUnknown {
//   void [inst];
//   // Lua 115-117: return inst:HasTag("stale") and STRINGS.UI.HUD.STALE_POWER
//   //   or inst:HasTag("spoiled") and STRINGS.UI.HUD.SPOILED_POWER
//   //   or nil
//   // State: engine-retained read Entity.tags via HasTag("stale") → PrefabInstance.hasTag(tag: string): boolean
//   // State: engine-retained read Entity.tags via HasTag("spoiled") → PrefabInstance.hasTag(tag: string): boolean
//   return TODO<DisplayadjectivefnTypeUnknown>(115);
// }
