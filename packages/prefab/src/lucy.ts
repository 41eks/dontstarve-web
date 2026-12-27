import type { ItemEntity } from '@dontstarve-web/inventory';
import { PossessedAxe } from '../../componets/src/possessedaxe';
import { addComponent } from './components';
import type { EquipmentVisualFactory } from './equipmentVisual';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { AddTool, AddWeapon, heldToolVisual, WILSON_ATTACK } from './handTool';
import { MakeHauntableLaunch } from './standardcomponents';

export const LUCY_ID = 'lucy' as const;
/** Lua 208: TUNING.AXE_DAMAGE * .5, whose AXE_DAMAGE is wilson_attack * .8. */
const LUCY_DAMAGE = WILSON_ATTACK * 0.8 * 0.5;

/** Lua 163, 206-212: the tool and weapon of prefabs/lucy.lua, which never wears out. */
export function configureLucyEntity(inst: ItemEntity): void {
  inst.addTag('sharp');
  AddWeapon(inst, LUCY_DAMAGE, true);
  AddTool(inst, 'CHOP', 2);
}

/** Lua 90-112: `local function onequip` / `onunequip`. */
export const lucyVisual: EquipmentVisualFactory = item =>
  heldToolVisual(item, { build: 'swap_lucy_axe', symbol: 'swap_lucy_axe' });

/**
 * prefabs/lucy.lua fn (Lua 135-231). Not ported: sentientaxe, lucy_classified and the talker with its sounds
 * (Lua 26-88, 114-133, 171-204, 226), which only speak her lines.
 */
export function lucyPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const definition = groundItemPrefab(LUCY_ID, world);
  return {
    ...definition,
    fn: (position, sprites) => {
      const inst = definition.fn(position, sprites);
      // Lua 221-223
      const possessedaxe = addComponent(inst, 'possessedaxe', PossessedAxe);
      possessedaxe.revert_fx = 'lucy_ground_transform_fx';
      possessedaxe.transform_fx = 'lucy_transform_fx';
      // Lua 225
      MakeHauntableLaunch(inst);
      return inst;
    },
  };
}
