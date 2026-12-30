import type { ItemEntity } from '@dontstarve-web/inventory';
import { PERISH_MED } from '../../componets/src/perishable';
import { type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';
import { HAMBAT_CONFIG } from './generated/hambat.schema';

export const HAMBAT_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'spoiled_food' };

/**
 * Lua 43-106: `local function fn`. The bat cannot be held yet. Not ported: UpdateDamage, OnLoad, onequip and onunequip
 * (Lua 7-41) with weapon and equippable (Lua 79-81, 101-103), and forcecompostable (Lua 83-84).
 */
function fn(inst: ItemEntity): void {
  // Lua 56-60
  for (const tag of HAMBAT_CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 74-77
  inst.components.perishable.SetPerishTime(HAMBAT_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = HAMBAT_PERISH.replacement;
  // Lua 99
  MakeHauntableLaunchAndPerish(inst);
}

export function hambatPrefabs(world: ItemPrefabWorld): Record<typeof HAMBAT_CONFIG.prefab, ItemPrefabDefinition> {
  return { [HAMBAT_CONFIG.prefab]: constructedItemPrefab(HAMBAT_CONFIG.prefab, world, fn) };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 7-13: `local function UpdateDamage`. */
// export function UpdateDamage(inst: HambatInstance): void {
//   void [inst];
//   if (
//     // Lua 8: inst.components.perishable and inst.components.weapon
//     inst.components.perishable !== undefined &&
//     inst.components.weapon !== undefined
//   ) {
//     // Lua 9: local dmg = TUNING.HAMBAT_DAMAGE * inst.components.perishable:GetPercent()
//     // State: component call Perishable.GetPercent() → Perishable.GetPercent(): number (packages/componets/src/perishable.ts)
//     // State: constant TUNING.HAMBAT_DAMAGE = 59.5
//     let dmg = 59.5 * TODO<number>(9);
//     // Lua 10: dmg = Remap(dmg, 0, TUNING.HAMBAT_DAMAGE, TUNING.HAMBAT_MIN_DAMAGE_MODIFIER*TUNING.HAMBAT_DAMAGE, TUNING.HAMBAT_DAMAGE)
//     // State: unknown assign dmg
//     // State: function call Remap(unknown, number, number, number, number) [Lua (i, a, b, x, y): number]
//     // State: constant TUNING.HAMBAT_DAMAGE = 59.5, TUNING.HAMBAT_MIN_DAMAGE_MODIFIER = 0.5
//     dmg = TODO<number>(10);
//     // Lua 11: inst.components.weapon:SetDamage(dmg)
//     // State: component call Weapon.SetDamage(unknown) → Weapon.SetDamage(damage: number): void (packages/componets/src/weapon.ts)
//     inst.components.weapon.SetDamage(dmg);
//   }
// }

// /** Lua 15-17: `local function OnLoad`. */
// export function OnLoad(inst: HambatInstance, data: EntityPersistData): void {
//   void [inst, data];
//   // Lua 16: UpdateDamage(inst)
//   // State: function call UpdateDamage(EntityScript) [Lua (inst)]
//   TODO<void>(16);
// }

// /** Lua 19-31: `local function onequip`. */
// export function onequip(inst: HambatInstance, owner: PrefabInstance): void {
//   void [inst, owner];
//   // Lua 20: UpdateDamage(inst)
//   // State: function call UpdateDamage(EntityScript) [Lua (inst)]
//   TODO<void>(20);
//   // Lua 21: local skin_build = inst:GetSkinBuild()
//   // State: snapshot bind skin_build ← EntityScript.GetSkinBuild
//   // State: presentation read EntityScript.GetSkinBuild() → ItemEntity.GetSkinBuild [Lua ()]
//   let skin_build = inst.GetSkinBuild?.();
//   if (
//     // Lua 22: skin_build ~= nil
//     skin_build !== undefined
//   ) {
//     // Lua 23: owner:PushEvent("equipskinneditem", inst:GetSkinName())
//     // State: event call EntityScript.PushEvent("equipskinneditem", string | undefined) ← EntityScript.GetSkinName → PrefabInstance.PushEvent(event: E, ...[data]: EventDataArgs<E>): void
//     // State: presentation read EntityScript.GetSkinName() → PrefabInstance.skinId [Lua ()]
//     // JS draft: owner.PushEvent("equipskinneditem", inst.skinId);
//     owner.PushEvent('equipskinneditem', TODO<EventData<'equipskinneditem'>>(23));
//     // Lua 24: owner.AnimState:OverrideItemSkinSymbol("swap_object", skin_build, "swap_ham_bat", inst.GUID, "swap_ham_bat")
//     // State: engine-retained write AnimState.symbolOverrides via OverrideItemSkinSymbol("swap_object", string | undefined, "swap_ham_bat", number, "swap_ham_bat") ← EntityScript.GetSkinBuild, EntityScript.GUID → InstanceAnimState.OverrideItemSkinSymbol(symbol: string, skin: SymbolSource, sourceSymbol: string, _guid: string, fallback?: SymbolSource, fallbackSymbol?: unknown): void
//     // State: lua-retained read EntityScript.GUID: number
//     // JS draft: owner.AnimState.OverrideItemSkinSymbol("swap_object", skin_build, "swap_ham_bat", String(inst.entityId), "swap_ham_bat");
//     TODO<void>(24);
//   } else {
//     // Lua 26: owner.AnimState:OverrideSymbol("swap_object", "swap_ham_bat", "swap_ham_bat")
//     // State: engine-retained write AnimState.symbolOverrides via OverrideSymbol("swap_object", "swap_ham_bat", "swap_ham_bat") → InstanceAnimState.OverrideSymbol(symbol: string, build: string, sourceSymbol: string): void
//     // JS draft: owner.AnimState.OverrideSymbol("swap_object", "swap_ham_bat", "swap_ham_bat");
//     TODO<void>(26);
//   }
//   // Lua 29: owner.AnimState:Show("ARM_carry")
//   // State: engine-retained write AnimState.layers via Show("ARM_carry") → SpriteState.showLayer(layer: string): void
//   TODO<void>(29);
//   // Lua 30: owner.AnimState:Hide("ARM_normal")
//   // State: engine-retained write AnimState.layers via Hide("ARM_normal") → SpriteState.hideLayer(layer: string): void
//   TODO<void>(30);
// }

// /** Lua 33-41: `local function onunequip`. */
// export function onunequip(inst: HambatInstance, owner: PrefabInstance): void {
//   void [inst, owner];
//   // Lua 34: UpdateDamage(inst)
//   // State: function call UpdateDamage(EntityScript) [Lua (inst)]
//   TODO<void>(34);
//   // Lua 35: owner.AnimState:Hide("ARM_carry")
//   // State: engine-retained write AnimState.layers via Hide("ARM_carry") → SpriteState.hideLayer(layer: string): void
//   TODO<void>(35);
//   // Lua 36: owner.AnimState:Show("ARM_normal")
//   // State: engine-retained write AnimState.layers via Show("ARM_normal") → SpriteState.showLayer(layer: string): void
//   TODO<void>(36);
//   // Lua 37: local skin_build = inst:GetSkinBuild()
//   // State: snapshot bind skin_build ← EntityScript.GetSkinBuild
//   // State: presentation read EntityScript.GetSkinBuild() → ItemEntity.GetSkinBuild [Lua ()]
//   let skin_build = inst.GetSkinBuild?.();
//   if (
//     // Lua 38: skin_build ~= nil
//     skin_build !== undefined
//   ) {
//     // Lua 39: owner:PushEvent("unequipskinneditem", inst:GetSkinName())
//     // State: event call EntityScript.PushEvent("unequipskinneditem", string | undefined) ← EntityScript.GetSkinName → PrefabInstance.PushEvent(event: E, ...[data]: EventDataArgs<E>): void
//     // State: presentation read EntityScript.GetSkinName() → PrefabInstance.skinId [Lua ()]
//     // JS draft: owner.PushEvent("unequipskinneditem", inst.skinId);
//     owner.PushEvent('unequipskinneditem', TODO<EventData<'unequipskinneditem'>>(39));
//   }
// }
