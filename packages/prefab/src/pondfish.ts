import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Cookable } from '../../componets/src/cookable';
import { Edible } from '../../componets/src/edible';
import { LootDropper } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { Murderable } from '../../componets/src/murderable';
import { Weighable } from '../../componets/src/weighable';
import { addComponent } from './components';
import type { FoodPerish } from './foodTuning';
import { PONDFISH_CONFIG as CONFIG } from './generated/pondfish.schema';
import type * as Lua from './generated/pondfish.schema';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { EntityTask } from './prefabInstance';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';
import { HUD_STRINGS } from './strings';

export { PONDFISH_CONFIG } from './generated/pondfish.schema';
export const PONDFISH_ID = CONFIG.prefab;
export const PONDFISH_PERISH: FoodPerish = {
  perishTime: CONFIG.perishable.time,
  replacement: CONFIG.perishable.replacement,
};

/** pondfish.lua commonfn's inst. */
export class PondfishInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & { weighable: Weighable };
  /** Lua 114: the build SGwilson's catchfish shows on the line. */
  build?: string;
  flop_task?: EntityTask;
  displayadjectivefn?: Lua.displayadjectivefn;
}

registerItemEntityClass(PONDFISH_ID, (...args) => new PondfishInstance(...args));

/** Lua 23-26. */
export const CalcNewSize: Lua.CalcNewSize = luaFunction('CalcNewSize', () => {
  // Lua 24
  const p = 2 * Math.random() - 1;
  // Lua 25
  return (p * p * p + 1) * 0.5;
});

/** Lua 28-44. */
export const flop: Lua.flop = luaFunction('flop', inst => {
  // Lua 29
  if (!inst.components.inventoryitem.canbepickedup) {
    // Lua 30-33
    if (inst.flop_task !== undefined) {
      inst.flop_task.Cancel();
      inst.flop_task = undefined;
    }
    // Lua 35
    return;
  }
  const { maxIdles, perIdle, span } = CONFIG.flop.next;
  // Lua 38
  const num = Math.floor(Math.random() * maxIdles) + 1;
  // Lua 39-41
  for (let i = 1; i <= num; i++) {
    inst.AnimState.PushAnimation(CONFIG.clips.idle.name, false);
  }
  // Lua 43
  inst.flop_task = inst.DoTaskInTime(Math.random() * span + num * perIdle, flop);
});

/** Lua 46-52. */
export const ondropped: Lua.ondropped = luaFunction('ondropped', inst => {
  // Lua 47-49
  if (inst.flop_task !== undefined) {
    inst.flop_task.Cancel();
  }
  // Lua 50
  inst.AnimState.PlayAnimation(CONFIG.clips.idle.name, false);
  // Lua 51
  inst.flop_task = inst.DoTaskInTime(Math.random() * CONFIG.flop.dropped.span, flop);
});

/** Lua 54-58. */
export const ondroppedasloot: Lua.ondroppedasloot = luaFunction('ondroppedasloot', (inst, data) => {
  // Lua 55
  if (data !== undefined && data.dropper !== undefined) {
    // Lua 56
    inst.components.weighable.prefab_override_owner = data.dropper.prefab;
  }
});

/** Lua 60-65. */
export const onpickup: Lua.onpickup = luaFunction('onpickup', inst => {
  // Lua 61
  if (inst.flop_task !== undefined) {
    // Lua 62-63
    inst.flop_task.Cancel();
    inst.flop_task = undefined;
  }
});

/** Lua 67-71. Its reader, EntityScript:GetAdjective (entityscript.lua 2024), is not ported: no name shows one. */
export const displayadjectivefn: Lua.displayadjectivefn = luaFunction('displayadjectivefn', inst =>
  // Lua 68-70
  inst.hasTag('stale') ? HUD_STRINGS.STALE_WATER : inst.hasTag('spoiled') ? HUD_STRINGS.SPOILED_WATER : undefined,
);

/**
 * Lua 73-163: `local function commonfn`, for pondfish_data (Lua 169-181), which the schema holds; pondeel is not ported.
 * The shared item prefab has made the inst: its Transform, AnimState, physics, bank, build and idle, inspectable
 * and inventoryitem with SetSinks (Lua 74-89, 127-132). tradable.ts adds the tradable (Lua 148-149).
 */
function commonfn(inst: PondfishInstance): void {
  // Lua 80-81, 91-93
  inst.AddDynamicShadow().SetSize(...CONFIG.dynamicShadow);
  // Lua 95-104
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 106
  inst.displayadjectivefn = displayadjectivefn;
  // Lua 114
  inst.build = CONFIG.catchBuild;
  // Lua 116
  addComponent(inst, 'bait', Bait);
  // Lua 118-122
  const { perishable, inventoryitem } = inst.components;
  perishable.SetPerishTime(PONDFISH_PERISH.perishTime);
  perishable.StartPerishing();
  perishable.onperishreplacement = PONDFISH_PERISH.replacement;
  perishable.ignorewentness = CONFIG.perishable.ignorewentness;
  // Lua 124-125
  addComponent(inst, 'cookable', Cookable<ItemEntity>).product = CONFIG.cookable.product;
  // Lua 130-131
  inventoryitem.SetOnDroppedFn(() => ondropped(inst));
  inventoryitem.SetOnPutInInventoryFn(() => onpickup(inst));
  // Lua 134
  addComponent(inst, 'murderable', Murderable);
  // Lua 136-137
  addComponent(inst, 'lootdropper', LootDropper).SetLoot(CONFIG.loot);
  // Lua 139-144. Not ported (Lua 140): ismeat, which no Lua reads.
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = CONFIG.edible.healthvalue;
  edible.hungervalue = CONFIG.edible.hungervalue;
  edible.sanityvalue = CONFIG.edible.sanityvalue;
  edible.foodtype = CONFIG.edible.foodtype;
  // Lua 146
  MakeHauntableLaunchAndPerish(inst);
  // Not ported (Lua 150): inst.data = {}, which no Lua reads from a pondfish.
  // Lua 152-157
  const [min, max] = CONFIG.weighable.minMax;
  const weighable = addComponent(inst, 'weighable', Weighable);
  weighable.type = CONFIG.weighable.type;
  weighable.Initialize(min, max);
  weighable.SetWeight(min + (max - min) * CalcNewSize());
  // Lua 159
  inst.ListenForEvent('on_loot_dropped', ondroppedasloot);
  // Lua 161
  const { delay, span } = CONFIG.flop.first;
  inst.flop_task = inst.DoTaskInTime(Math.random() * span + delay, flop);
}

/** Lua 182-184: `local function pondfishfn`. */
function pondfishfn(inst: ItemEntity): void {
  commonfn(inst as PondfishInstance);
}

/** Lua 214. */
export function pondfishPrefabs(world: ItemPrefabWorld): Record<typeof PONDFISH_ID, ItemPrefabDefinition> {
  return { [PONDFISH_ID]: constructedItemPrefab(PONDFISH_ID, world, pondfishfn) };
}
