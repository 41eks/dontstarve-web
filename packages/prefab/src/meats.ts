import type { ItemEntity } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Cookable } from '../../componets/src/cookable';
import { Edible } from '../../componets/src/edible';
import {
  PERISH_FAST,
  PERISH_MED,
  PERISH_PRESERVED,
  PERISH_SLOW,
  PERISH_SUPERFAST,
} from '../../componets/src/perishable';
import { addComponent } from './components';
import {
  CALORIES_MED,
  CALORIES_MEDSMALL,
  CALORIES_SMALL,
  type FoodPerish,
  HEALING_MED,
  HEALING_MEDLARGE,
  HEALING_MEDSMALL,
  HEALING_MOREMEDSMALL,
  HEALING_SMALL,
  HEALING_TINY,
  SANITY_LARGE,
  SANITY_MED,
  SANITY_MEDLARGE,
  SANITY_SMALL,
  SANITY_TINY,
} from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { morphHauntedItem, OnSpawnedFromHaunt } from './hauntedItem';
import { AddHauntableCustomReaction, MakeHauntableLaunchAndPerish } from './standardcomponents';

/**
 * prefabs/meats.lua, from `pnpm extract:lua --state-drafts --scaffold prefabs/meats.lua`. The ground art catalog holds
 * each bank, build, clip and floater; the item spec holds stackable's size and tradable.ts tradable's gold value. Not
 * ported: the two quagmire meats (Lua 670-692) and mitegland_debuff (Lua 822-899), below.
 */

/** SetPerishTime and onperishreplacement of each meat: common()'s (Lua 201-203), then its own fn's. */
export const MEAT_PERISH = {
  humanmeat: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  humanmeat_cooked: { perishTime: PERISH_SLOW, replacement: 'spoiled_food' },
  humanmeat_dried: { perishTime: PERISH_PRESERVED, replacement: 'spoiled_food' },
  monstermeat: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  cookedmonstermeat: { perishTime: PERISH_SLOW, replacement: 'spoiled_food' },
  monstermeat_dried: { perishTime: PERISH_PRESERVED, replacement: 'spoiled_food' },
  cookedmeat: { perishTime: PERISH_MED, replacement: 'spoiled_food' },
  meat_dried: { perishTime: PERISH_PRESERVED, replacement: 'spoiled_food' },
  meat: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  smallmeat: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  cookedsmallmeat: { perishTime: PERISH_MED, replacement: 'spoiled_food' },
  smallmeat_dried: { perishTime: PERISH_PRESERVED, replacement: 'spoiled_food' },
  drumstick: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  drumstick_cooked: { perishTime: PERISH_MED, replacement: 'spoiled_food' },
  fishmeat_small: { perishTime: PERISH_SUPERFAST, replacement: 'spoiled_fish_small' },
  fishmeat_small_cooked: { perishTime: PERISH_FAST, replacement: 'spoiled_fish_small' },
  fishmeat_small_dried: { perishTime: PERISH_SLOW, replacement: 'spoiled_fish_small' },
  fishmeat: { perishTime: PERISH_SUPERFAST, replacement: 'spoiled_fish' },
  fishmeat_cooked: { perishTime: PERISH_FAST, replacement: 'spoiled_fish' },
  fishmeat_dried: { perishTime: PERISH_SLOW, replacement: 'spoiled_fish' },
  batwing: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  batwing_cooked: { perishTime: PERISH_MED, replacement: 'spoiled_food' },
  plantmeat: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  plantmeat_cooked: { perishTime: PERISH_MED, replacement: 'spoiled_food' },
  barnacle: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  barnacle_cooked: { perishTime: PERISH_SLOW, replacement: 'spoiled_food' },
  batnose: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  batnose_cooked: { perishTime: PERISH_MED, replacement: 'spoiled_food' },
  mitegland: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  mitegland_cooked: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
} as const satisfies Readonly<Record<string, FoodPerish>>;
type MeatId = keyof typeof MEAT_PERISH;

/** tuning.lua HAUNT_CHANCE_OCCASIONAL and HAUNT_MEDIUM. */
const HAUNT_CHANCE_OCCASIONAL = 0.25;
const HAUNT_MEDIUM = 5;

/** Lua 104-132: `local function MakeMonsterMeatChangeFn`. */
function MakeMonsterMeatChangeFn(inst: ItemEntity, prefab: MeatId): (_inst: unknown, haunter: object) => boolean {
  return (_inst, haunter) => {
    // Lua 106
    if (Math.random() <= HAUNT_CHANCE_OCCASIONAL) {
      // Lua 107-126
      morphHauntedItem(inst, prefab, haunter);
      // Lua 127-128
      inst.components.hauntable!.SetHauntValueForHaunt(HAUNT_MEDIUM);
      return true;
    }
    // Lua 130
    return false;
  };
}

interface Dryable {
  /** Without a product, the item is only a lure plant's bait. */
  readonly product?: string;
}

/** Lua 142-226: `local function common`, after the bank, build and anim the catalog holds. */
function common(inst: ItemEntity, tags?: readonly string[], dryable?: Dryable, cookable?: { product: string }): Edible {
  // Lua 158-163
  inst.addTag('meat');
  for (const v of tags ?? []) {
    inst.addTag(v);
  }
  // Lua 165-171
  if (dryable !== undefined) {
    if (dryable.product !== undefined) {
      inst.addTag('dryable');
    }
    inst.addTag('lureplant_bait');
  }
  // Lua 186-188. Not ported (Lua 187): ismeat, which no Lua reads.
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'MEAT';
  // Lua 190
  addComponent(inst, 'bait', Bait);
  // Lua 200-203, with the perish time and replacement the prefab's own fn sets after them.
  const { perishTime, replacement } = MEAT_PERISH[inst.prefab as MeatId];
  inst.components.perishable.SetPerishTime(perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = replacement;
  // Not ported (Lua 205-211): the dryable component; there are no drying racks.
  //   inst:AddComponent("dryable")
  //   inst.components.dryable:SetProduct(dryable.product)
  //   inst.components.dryable:SetDryTime(dryable.time)
  //   inst.components.dryable:SetBuildFile(dryable.build)
  //   inst.components.dryable:SetDriedBuildFile(dryable.dried_build)
  // Lua 173-176, 213-216
  if (cookable !== undefined) {
    addComponent(inst, 'cookable', Cookable<ItemEntity>).product = cookable.product;
  }
  // Lua 222-223
  MakeHauntableLaunchAndPerish(inst);
  inst.ListenForEvent('spawnedfromhaunt', (_inst, data) => OnSpawnedFromHaunt(inst, data));
  // Lua 225
  return edible;
}

/** Lua 228-248. */
function humanmeat(inst: ItemEntity): void {
  const edible = common(inst, ['selfstacker'], { product: 'humanmeat_dried' }, { product: 'humanmeat_cooked' });
  edible.healthvalue = -HEALING_MED;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_LARGE;
  // Not ported: the selfstacker component. inst:AddComponent("selfstacker")
}

/** Lua 250-268. */
function humanmeat_cooked(inst: ItemEntity): void {
  const edible = common(inst);
  edible.healthvalue = -HEALING_SMALL;
  edible.hungervalue = CALORIES_MEDSMALL;
  edible.sanityvalue = -SANITY_LARGE;
}

/** Lua 270-284. */
function humanmeat_dried(inst: ItemEntity): void {
  const edible = common(inst);
  edible.healthvalue = -HEALING_SMALL;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_MED;
}

/** Lua 286-307. */
function monster(inst: ItemEntity): void {
  const edible = common(
    inst,
    ['monstermeat', 'selfstacker'],
    { product: 'monstermeat_dried' },
    { product: 'cookedmonstermeat' },
  );
  edible.secondaryfoodtype = 'MONSTER';
  edible.healthvalue = -HEALING_MED;
  edible.hungervalue = CALORIES_MEDSMALL;
  edible.sanityvalue = -SANITY_MED;
  // Not ported: the selfstacker component. inst:AddComponent("selfstacker")
}

/** Lua 310-329. */
function cookedmonster(inst: ItemEntity): void {
  const edible = common(inst, ['monstermeat']);
  edible.secondaryfoodtype = 'MONSTER';
  edible.healthvalue = -HEALING_SMALL;
  edible.hungervalue = CALORIES_MEDSMALL;
  edible.sanityvalue = -SANITY_SMALL;
}

/** Lua 331-345. */
function driedmonster(inst: ItemEntity): void {
  const edible = common(inst, ['monstermeat'], {});
  edible.secondaryfoodtype = 'MONSTER';
  edible.healthvalue = -HEALING_SMALL;
  edible.hungervalue = CALORIES_MEDSMALL;
  edible.sanityvalue = -SANITY_TINY;
}

/** Lua 347-368. */
function cooked(inst: ItemEntity): void {
  const edible = common(inst);
  edible.healthvalue = HEALING_SMALL;
  edible.hungervalue = CALORIES_MED;
  edible.sanityvalue = 0;
  // Lua 361
  AddHauntableCustomReaction(inst, MakeMonsterMeatChangeFn(inst, 'cookedmonstermeat'), false, true, false);
}

/** Lua 370-385. */
function driedmeat(inst: ItemEntity): void {
  const edible = common(inst, undefined, {});
  edible.healthvalue = HEALING_MED;
  edible.hungervalue = CALORIES_MED;
  edible.sanityvalue = SANITY_MED;
  // Lua 382
  AddHauntableCustomReaction(inst, MakeMonsterMeatChangeFn(inst, 'monstermeat_dried'), false, true, false);
}

/** Lua 387-409. */
function raw(inst: ItemEntity): void {
  const edible = common(inst, ['catfood', 'rawmeat'], { product: 'meat_dried' }, { product: 'cookedmeat' });
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = CALORIES_MED;
  edible.sanityvalue = -SANITY_SMALL;
  // Lua 402
  AddHauntableCustomReaction(inst, MakeMonsterMeatChangeFn(inst, 'monstermeat'), false, true, false);
}

/** Lua 411-429. */
function smallmeat(inst: ItemEntity): void {
  const edible = common(inst, ['catfood', 'rawmeat'], { product: 'smallmeat_dried' }, { product: 'cookedsmallmeat' });
  edible.healthvalue = 0;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_SMALL;
}

/** Lua 431-449. */
function cookedsmallmeat(inst: ItemEntity): void {
  const edible = common(inst);
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = 0;
}

/** Lua 451-467. */
function driedsmallmeat(inst: ItemEntity): void {
  const edible = common(inst, undefined, {});
  edible.healthvalue = HEALING_MEDSMALL;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = SANITY_SMALL;
}

/** Lua 469-485. */
function drumstick(inst: ItemEntity): void {
  const edible = common(
    inst,
    ['drumstick', 'catfood', 'rawmeat'],
    { product: 'smallmeat_dried' },
    { product: 'drumstick_cooked' },
  );
  edible.healthvalue = 0;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_SMALL;
}

/** Lua 487-502. */
function drumstick_cooked(inst: ItemEntity): void {
  const edible = common(inst, ['drumstick']);
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = CALORIES_SMALL;
}

/** Lua 504-518. */
function fishmeat_small(inst: ItemEntity): void {
  const edible = common(
    inst,
    ['fishmeat', 'catfood'],
    { product: 'fishmeat_small_dried' },
    { product: 'fishmeat_small_cooked' },
  );
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = CALORIES_SMALL;
}

/** Lua 520-537. */
function fishmeat_small_cooked(inst: ItemEntity): void {
  const edible = common(inst, ['fishmeat']);
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = CALORIES_SMALL;
}

/** Lua 539-554. */
function fishmeat_small_dried(inst: ItemEntity): void {
  const edible = common(inst, undefined, {});
  edible.healthvalue = HEALING_MOREMEDSMALL;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = SANITY_MEDLARGE;
}

/** Lua 556-570. */
function fishmeat(inst: ItemEntity): void {
  const edible = common(
    inst,
    ['fishmeat', 'catfood', 'rawmeat'],
    { product: 'fishmeat_dried' },
    { product: 'fishmeat_cooked' },
  );
  edible.healthvalue = HEALING_MEDSMALL;
  edible.hungervalue = CALORIES_MED;
}

/** Lua 572-586. */
function fishmeat_cooked(inst: ItemEntity): void {
  const edible = common(inst, ['fishmeat']);
  edible.healthvalue = HEALING_MEDSMALL;
  edible.hungervalue = CALORIES_MED;
}

/** Lua 588-602. */
function fishmeat_dried(inst: ItemEntity): void {
  const edible = common(inst, undefined, {});
  edible.healthvalue = HEALING_MEDLARGE;
  edible.hungervalue = CALORIES_MED;
  edible.sanityvalue = SANITY_MED;
}

/** Lua 604-624. */
function batwing(inst: ItemEntity): void {
  const edible = common(
    inst,
    ['batwing', 'catfood', 'rawmeat'],
    { product: 'smallmeat_dried' },
    { product: 'batwing_cooked' },
  );
  edible.healthvalue = HEALING_SMALL;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_SMALL;
  // Not ported (Lua 621): the snowmandecor component; there are no snowmen.
  //   inst:AddComponent("snowmandecor")
}

/** Lua 626-638. */
function batwing_cooked(inst: ItemEntity): void {
  const edible = common(inst, ['batwing']);
  edible.healthvalue = HEALING_MEDSMALL;
  edible.hungervalue = CALORIES_MEDSMALL;
}

/** Lua 640-654. */
function plantmeat(inst: ItemEntity): void {
  const edible = common(inst, ['lureplant_bait', 'rawmeat'], undefined, { product: 'plantmeat_cooked' });
  edible.healthvalue = 0;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_SMALL;
}

/** Lua 656-668. */
function plantmeat_cooked(inst: ItemEntity): void {
  const edible = common(inst);
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = CALORIES_MEDSMALL;
}

/** Lua 694-716. */
function barnacle(inst: ItemEntity): void {
  const edible = common(inst, ['barnacle', 'rawmeat', 'selfstacker', 'quickeat'], undefined, {
    product: 'barnacle_cooked',
  });
  edible.healthvalue = 0;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_TINY;
  // Not ported: the selfstacker component. inst:AddComponent("selfstacker")
}

/** Lua 719-735. */
function barnacle_cooked(inst: ItemEntity): void {
  const edible = common(inst, ['barnacle', 'quickeat']);
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = 0;
}

/** Lua 746-763. */
function batnose(inst: ItemEntity): void {
  const edible = common(inst, ['catfood', 'rawmeat'], { product: 'smallmeat_dried' }, { product: 'batnose_cooked' });
  edible.healthvalue = HEALING_SMALL;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_SMALL;
}

/** Lua 765-780. */
function batnose_cooked(inst: ItemEntity): void {
  const edible = common(inst);
  edible.healthvalue = HEALING_MEDSMALL;
  edible.hungervalue = CALORIES_MEDSMALL;
}

/** Lua 790-805. */
function mitegland(inst: ItemEntity): void {
  const edible = common(inst, ['cattoy', 'rawmeat'], undefined, { product: 'mitegland_cooked' });
  edible.healthvalue = HEALING_MEDSMALL;
  edible.hungervalue = CALORIES_MEDSMALL;
  edible.sanityvalue = -SANITY_SMALL;
  // Not ported (Lua 782-786, 800): mitegland_oneaten, which gives the eater mitegland_debuff.
  //   inst.components.edible:SetOnEatenFn(mitegland_oneaten)
}

/** Lua 807-820. */
function mitegland_cooked(inst: ItemEntity): void {
  const edible = common(inst);
  edible.healthvalue = HEALING_MED;
  edible.hungervalue = CALORIES_MED;
  edible.sanityvalue = -SANITY_TINY;
}

/** Lua 903-935. */
const MEAT_FNS: Readonly<Record<MeatId, (inst: ItemEntity) => void>> = {
  humanmeat,
  humanmeat_cooked,
  humanmeat_dried,
  monstermeat: monster,
  cookedmonstermeat: cookedmonster,
  monstermeat_dried: driedmonster,
  cookedmeat: cooked,
  meat_dried: driedmeat,
  meat: raw,
  smallmeat,
  cookedsmallmeat,
  smallmeat_dried: driedsmallmeat,
  drumstick,
  drumstick_cooked,
  fishmeat_small,
  fishmeat_small_cooked,
  fishmeat_small_dried,
  fishmeat,
  fishmeat_cooked,
  fishmeat_dried,
  batwing,
  batwing_cooked,
  plantmeat,
  plantmeat_cooked,
  barnacle,
  barnacle_cooked,
  batnose,
  batnose_cooked,
  mitegland,
  mitegland_cooked,
};

export function meatPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(Object.entries(MEAT_FNS).map(([id, fn]) => [id, constructedItemPrefab(id, world, fn)]));
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 782-786: `local function mitegland_oneaten`. */
// export function mitegland_oneaten(inst: MiteglandInstance, eater: PrefabInstance): void {
//   void [inst, eater];
//   if (
//     // Lua 783: not (eater.components.eater ~= nil and eater.components.eater.eatsrawmeat)
//     // State: lua-retained read eater.eatsrawmeat: boolean
//     !(eater.components.eater !== undefined && TODO<boolean>(783))
//   ) {
//     // Lua 784: eater:AddDebuff("mitegland_debuff", "mitegland_debuff")
//     // State: unknown call EntityScript:AddDebuff("mitegland_debuff", "mitegland_debuff") [Lua (name, prefab, data, skip_test, pre_buff_fn, buffer)]
//     TODO<void>(784);
//   }
// }

// /** Lua 826-830: `local function miteglanddebuff_DoT_OnTick`. */
// export function miteglanddebuff_DoT_OnTick(inst: MiteglandDebuffInstance, target: PrefabInstance): void {
//   void [inst, target];
//   if (
//     // Lua 827: target.components.talker ~= nil and target.components.health ~= nil and not target.components.health:IsDead() and target:HasTag("idle")
//     // State: component call Health.IsDead() → Health.IsDead(): boolean (packages/componets/src/health.ts)
//     // State: engine-retained read Entity.tags via HasTag("idle") → PrefabInstance.hasTag(tag: string): boolean
//     target.components.talker !== undefined &&
//     target.components.health !== undefined &&
//     !target.components.health!.IsDead() &&
//     target.hasTag('idle')
//   ) {
//     // Lua 828: target.components.talker:Say(GetString(target, "ANNOUNCE_MITEGLAND_DEBUFF"))
//     // State: component call Talker.Say(...unknown) → Talker.Say(script: string, time?: number, noanim?: boolean, force?: boolean): void (packages/componets/src/talker.ts)
//     // State: function call GetString(EntityScript, "ANNOUNCE_MITEGLAND_DEBUFF") [Lua (inst, stringtype, modifier, nil_missing)]
//     target.components.talker!.Say(TODO<string>(828));
//   }
// }

// /** Lua 832-845: `local function miteglanddebuff_OnAttached`. */
// export function miteglanddebuff_OnAttached(inst: MiteglandDebuffInstance, target: PrefabInstance): void {
//   void [inst, target];
//   // Lua 833: inst.entity:SetParent(target.entity)
//   // State: engine-retained write Entity.parent via SetParent(entity) → PrefabInstance.entityParent
//   inst.entityParent = target;
//   // Lua 834: inst.Transform:SetPosition(0, 0, 0)
//   // State: engine-retained write Transform.position via SetPosition(number, number, number) → PrefabInstance.setPosition(x: number, y: number, z: number): void
//   inst.setPosition(0, 0, 0);
//   // Lua 836-838: inst:ListenForEvent("death", function()
//   //   ...
//   //   end, target)
//   // API map: inst.ListenForEvent('death', fn, target) dispatches fn(target, data) with data: EventData<'death'>. A TheWorld source uses TheWorld.ListenForEvent, whose cleanup the listener registers with inst.onRemove.
//   // State: event call EntityScript.ListenForEvent("death", function(), EntityScript) → PrefabInstance.ListenForEvent<E extends string, Source extends EventEntity>(event: E, fn: EntityEventListener<Source, EventData<E>>, source: Source): () => void
//   const callback_L836C34 = (): void => {
//     // Lua 837: inst.components.debuff:Stop()
//     // State: component call Debuff.Stop() → Debuff.Stop(): void (packages/componets/src/debuff.ts)
//     inst.components.debuff.Stop();
//   };
//   inst.ListenForEvent('death', callback_L836C34, target);
//   if (
//     // Lua 840: target.components.temperature ~= nil
//     target.components.temperature !== undefined
//   ) {
//     // Lua 841: target.components.temperature:SetModifier("mitegland_debuff", TUNING.FIRE_NETTLE_TOXIN_TEMP_MODIFIER)
//     // State: no TS method temperature:SetModifier("mitegland_debuff", number) [Lua (name, value)]
//     // State: constant TUNING.FIRE_NETTLE_TOXIN_TEMP_MODIFIER = 60
//     TODO<void>(841);
//   }
//   // Lua 844: inst:DoPeriodicTask(10, miteglanddebuff_DoT_OnTick, 5, target)
//   // State: task call EntityScript.DoPeriodicTask(number, function(inst, target), number, EntityScript) → PrefabInstance.DoPeriodicTask(time: number, fn: (inst: this) => void, initialdelay?: unknown): EntityTask (passes 4, TS takes 2-3)
//   // JS draft: inst.DoPeriodicTask(10, inst => miteglanddebuff_DoT_OnTick(inst, target), 5);
//   TODO<void>(844);
// }

// /** Lua 847-856: `local function miteglanddebuff_OnDetached`. */
// export function miteglanddebuff_OnDetached(inst: MiteglandDebuffInstance, target: PrefabInstance | undefined): void {
//   void [inst, target];
//   if (
//     // Lua 848: target ~= nil and target:IsValid() and target.components.temperature ~= nil
//     // State: lifecycle call EntityScript.IsValid() → PrefabInstance.isValid(): boolean
//     target !== undefined &&
//     target.isValid() &&
//     target.components.temperature !== undefined
//   ) {
//     // Lua 849: target.components.temperature:RemoveModifier("mitegland_debuff")
//     // State: no TS method temperature:RemoveModifier("mitegland_debuff") [Lua (name)]
//     TODO<void>(849);
//     if (
//       // Lua 851: target.components.talker ~= nil and target.components.health ~= nil and not target.components.health:IsDead()
//       // State: component call Health.IsDead() → Health.IsDead(): boolean (packages/componets/src/health.ts)
//       target.components.talker !== undefined &&
//       target.components.health !== undefined &&
//       !target.components.health!.IsDead()
//     ) {
//       // Lua 852: target.components.talker:Say(GetString(target, "ANNOUNCE_MITEGLAND_DEBUFF_DONE"))
//       // State: component call Talker.Say(...unknown) → Talker.Say(script: string, time?: number, noanim?: boolean, force?: boolean): void (packages/componets/src/talker.ts)
//       // State: function call GetString(EntityScript, "ANNOUNCE_MITEGLAND_DEBUFF_DONE") [Lua (inst, stringtype, modifier, nil_missing)]
//       target.components.talker!.Say(TODO<string>(852));
//     }
//   }
//   // Lua 855: inst:Remove()
//   // State: lifecycle call EntityScript.Remove() → PrefabInstance.remove(): void
//   inst.remove();
// }

// /** Lua 858-861: `local function miteglanddebuff_OnExtended`. */
// export function miteglanddebuff_OnExtended(inst: MiteglandDebuffInstance): void {
//   void [inst];
//   // Lua 859: inst.components.timer:StopTimer(MITEDEBUFF_TIMER)
//   // State: component call Timer.StopTimer(string) → Timer.StopTimer(name: string): void (packages/componets/src/timer.ts)
//   inst.components.timer.StopTimer(MITEDEBUFF_TIMER);
//   // Lua 860: inst.components.timer:StartTimer(MITEDEBUFF_TIMER, TUNING.FIRE_NETTLE_TOXIN_DURATION)
//   // State: component call Timer.StartTimer(string, number) → Timer.StartTimer(name: string, seconds: number, paused?: boolean, initialTime?: unknown): boolean (packages/componets/src/timer.ts)
//   // State: constant TUNING.FIRE_NETTLE_TOXIN_DURATION = 60
//   inst.components.timer.StartTimer(MITEDEBUFF_TIMER, 60);
// }

// /** Lua 863-867: `local function miteglanddebuff_OnTimerDone`. */
// export function miteglanddebuff_OnTimerDone(inst: MiteglandDebuffInstance, data: EventData<'timerdone'>): void {
//   void [inst, data];
//   if (
//     // Lua 864: data.name == MITEDEBUFF_TIMER
//     data.name === MITEDEBUFF_TIMER
//   ) {
//     // Lua 865: inst.components.debuff:Stop()
//     // State: component call Debuff.Stop() → Debuff.Stop(): void (packages/componets/src/debuff.ts)
//     inst.components.debuff.Stop();
//   }
// }

// /** Lua 869-899: `local function mitegland_debuff_fn`. `world` is TheWorld, a global in the Lua. */
// export function mitegland_debuff_fn(world: PrefabWorld): MiteglandDebuffInstance {
//   // Lua 870: local inst = CreateEntity()
//   // State: alias bind inst ← EntityScript
//   let inst = CreateEntity(world) as MiteglandDebuffInstance;
//   if (
//     // Lua 872: not TheWorld.ismastersim
//     // State: lua-retained read EntityScript.ismastersim: boolean
//     !TODO<boolean>(872)
//   ) {
//     // Lua 874: inst:DoTaskInTime(0, inst.Remove)
//     // State: task call EntityScript.DoTaskInTime(number, unknown) ← EntityScript.Remove → PrefabInstance.DoTaskInTime(time: number, fn: (inst: this) => void): EntityTask
//     // State: lua-retained read EntityScript.Remove: unknown
//     TODO<void>(874);
//     // Lua 876: return inst
//     return inst;
//   }
//   // Lua 879: inst.entity:AddTransform()
//   // State: lifecycle call Transform via AddTransform() → PrefabInstance.AddTransform(): void
//   inst.AddTransform();
//   // Lua 883: inst.entity:Hide()
//   // State: unknown call entity:Hide()
//   inst.Hide();
//   // Lua 885: inst:AddTag("CLASSIFIED")
//   // State: engine-retained write Entity.tags via AddTag("CLASSIFIED") → PrefabInstance.addTag(tag: string): void
//   inst.addTag('CLASSIFIED');
//   // Lua 887: inst:AddComponent("debuff")
//   // State: lifecycle call EntityScript.components via AddComponent("debuff") → addComponent [Lua (name)]
//   addComponent(inst, 'debuff', Debuff);
//   // Lua 888: inst.components.debuff:SetAttachedFn(miteglanddebuff_OnAttached)
//   // State: component call Debuff.SetAttachedFn(function(inst, target)) → Debuff.SetAttachedFn(fn: DebuffAttachedFn<Inst, Target> | undefined): void (packages/componets/src/debuff.ts)
//   // JS draft: inst.components.debuff!.SetAttachedFn(miteglanddebuff_OnAttached);
//   inst.components.debuff.SetAttachedFn(
//     TODO<Parameters<MiteglandDebuffInstance['components']['debuff']['SetAttachedFn']>[0]>(888),
//   );
//   // Lua 889: inst.components.debuff:SetDetachedFn(miteglanddebuff_OnDetached)
//   // State: component call Debuff.SetDetachedFn(function(inst, target)) → Debuff.SetDetachedFn(fn: DebuffDetachedFn<Inst, Target> | undefined): void (packages/componets/src/debuff.ts)
//   // JS draft: inst.components.debuff!.SetDetachedFn(miteglanddebuff_OnDetached);
//   inst.components.debuff.SetDetachedFn(
//     TODO<Parameters<MiteglandDebuffInstance['components']['debuff']['SetDetachedFn']>[0]>(889),
//   );
//   // Lua 890: inst.components.debuff:SetExtendedFn(miteglanddebuff_OnExtended)
//   // State: component call Debuff.SetExtendedFn(function(inst)) → Debuff.SetExtendedFn(fn: DebuffExtendedFn<Inst, Target> | undefined): void (packages/componets/src/debuff.ts)
//   // JS draft: inst.components.debuff!.SetExtendedFn(miteglanddebuff_OnExtended);
//   inst.components.debuff.SetExtendedFn(
//     TODO<Parameters<MiteglandDebuffInstance['components']['debuff']['SetExtendedFn']>[0]>(890),
//   );
//   // Lua 891: inst.components.debuff.keepondespawn = true
//   // State: lua-retained write debuff.keepondespawn: boolean | undefined = boolean
//   inst.components.debuff.keepondespawn = true;
//   // Lua 893: inst:AddComponent("timer")
//   // State: lifecycle call EntityScript.components via AddComponent("timer") → addComponent [Lua (name)]
//   // API map: TS constructs Timer(inst, names?).
//   addComponent(inst, 'timer', Timer);
//   // Lua 894: inst:ListenForEvent("timerdone", miteglanddebuff_OnTimerDone)
//   // API map: inst.ListenForEvent('timerdone', miteglanddebuff_OnTimerDone) dispatches miteglanddebuff_OnTimerDone(inst, data) with data: EventData<'timerdone'>. The pusher registers the data shape in EntityEventData.
//   // State: event call EntityScript.ListenForEvent("timerdone", function(inst, data)) → PrefabInstance.ListenForEvent<E extends string>(event: E, fn: EntityEventListener<this, EventData<E>>): () => void
//   inst.ListenForEvent('timerdone', miteglanddebuff_OnTimerDone);
//   // Lua 896: miteglanddebuff_OnExtended(inst)
//   // State: function call miteglanddebuff_OnExtended(EntityScript) [Lua (inst)]
//   TODO<void>(896);
//   // Lua 898: return inst
//   return inst;
// }
