import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { EntityTask } from './prefabInstance';
import { addComponent } from './components';
import type { ItemEntity, ItemRuntimeComponent } from '@dontstarve-web/inventory';
import type { EquipmentOwner } from '@dontstarve-web/signals';
import { Armor } from '../../componets/src/armor';
import type { Combat } from '../../componets/src/combat';
import { Equippable } from '../../componets/src/equippable';
import { UseableItem } from '../../componets/src/useableitem';
import { wornOwner, type EquipmentVisualOwner } from './equipmentVisual';
import { TheSim } from './TheSim';

export const ARMORSNURTLESHELL_ID = 'armorsnurtleshell';
// tuning.lua: ARMORSNURTLESHELL = wilson_health * 7 * multiplayer_armor_durability_modifier,
// ARMORSNURTLESHELL_ABSORPTION = .6 * multiplayer_armor_absorption_modifier, FULL_ABSORPTION = 1.
export const ARMORSNURTLESHELL = 150 * 7 * 0.7;
export const ARMORSNURTLESHELL_ABSORPTION = 0.6;
export const FULL_ABSORPTION = 1;
/** onuse: inst:DoTaskInTime(5, droptargets). */
const DROPTARGETS_DELAY = 5;
/** droptargets: TheSim:FindEntities(x, y, z, 20, TARGET_MUST_TAGS, TARGET_CANT_TAGS). */
const DROPTARGETS_RANGE = dstUnitsToWorld(20);
const TARGET_MUST_TAGS = ['_combat'];
const TARGET_CANT_TAGS = ['INLIMBO'];

/**
 * armor_snurtleshell.lua's local functions and `inst.task`, kept on the inst. `owner` is
 * inst.components.inventoryitem.owner while worn: equippable:Equip passes it to onequip, and onunequip releases it.
 */
class ArmorSnurtleshell implements ItemRuntimeComponent {
  private readonly inst: ItemEntity;
  private owner?: EquipmentOwner;
  private worn?: EquipmentVisualOwner;
  private task?: EntityTask;
  private readonly ownerListeners: (() => void)[] = [];

  constructor(inst: ItemEntity) {
    this.inst = inst;
  }

  /** OnBlocked */
  private readonly OnBlocked = (): void => {
    this.owner?.SoundEmitter?.PlaySound('dontstarve/wilson/hit_armour');
  };

  /** ProtectionLevels: the owner's equipped body armor follows whether its state is a shell state. */
  private readonly ProtectionLevels = (): void => {
    const owner = this.owner;
    const equippedArmor = owner?.components?.inventory?.GetEquippedItem('body');
    if (!owner || !equippedArmor) {
      return;
    }
    if (owner.sg?.hasStateTag('shell')) {
      equippedArmor.components.armor?.SetAbsorption(FULL_ABSORPTION);
    } else {
      equippedArmor.components.armor?.SetAbsorption(ARMORSNURTLESHELL_ABSORPTION);
      equippedArmor.components.useableitem?.StopUsingItem();
    }
  };

  /** droptargets: combat entities around a hiding owner stop targeting it. */
  private droptargets(): void {
    this.task = undefined;
    const owner = this.owner,
      position = owner?.getPosition?.();
    if (!owner || !position || !owner.sg?.hasStateTag('shell')) {
      return;
    }
    for (const v of TheSim.FindEntities(
      position.x,
      position.y,
      position.z,
      DROPTARGETS_RANGE,
      TARGET_MUST_TAGS,
      TARGET_CANT_TAGS,
    )) {
      const combat = (v.components as { combat?: Combat }).combat;
      if ((combat?.target as object | undefined) === owner) {
        combat!.DropTarget();
      }
    }
  }

  onuse(): void {
    const owner = this.owner;
    if (!owner) {
      return;
    }
    owner.sg?.goToState('shell_enter');
    this.task?.Cancel();
    this.task = this.inst.DoTaskInTime(DROPTARGETS_DELAY, () => this.droptargets());
  }

  onstopuse(): void {
    this.task?.Cancel();
    this.task = undefined;
  }

  onequip(owner: EquipmentOwner): void {
    this.onunequip();
    this.owner = owner;
    // owner.AnimState:OverrideSymbol("swap_body_tall", "armor_slurtleshell", "swap_body_tall")
    this.worn = wornOwner(owner);
    this.worn?.AnimState.OverrideSymbol('swap_body_tall', 'armor_slurtleshell', 'swap_body_tall');
    if (owner.ListenForEvent) {
      this.ownerListeners.push(
        owner.ListenForEvent('blocked', this.OnBlocked),
        owner.ListenForEvent('newstate', this.ProtectionLevels),
      );
    }
    // The slurtlehat pairing achievement is not ported.
  }

  onunequip(): void {
    this.worn?.AnimState.ClearOverrideSymbol('swap_body_tall');
    this.worn = undefined;
    this.ownerListeners.splice(0).forEach(stop => stop());
    this.onstopuse();
    this.owner = undefined;
  }

  dispose(): void {
    this.onunequip();
  }
}

/** armor_snurtleshell.lua fn: tags, armor, a body equippable with onequip/onunequip and the useableitem's onuse/onstopuse. */
export function configureArmorSnurtleshellEntity(inst: ItemEntity): void {
  inst.addTag('shell');
  inst.addTag('hardarmor');
  // The inventory configures an inst again on every commit; components are added once, as AddComponent in fn.
  if (inst.getComponent('armorsnurtleshell')) {
    return;
  }
  const shell = inst.component('armorsnurtleshell', () => new ArmorSnurtleshell(inst));
  addComponent(inst, 'armor', Armor).InitCondition(ARMORSNURTLESHELL, ARMORSNURTLESHELL_ABSORPTION);
  const equippable = addComponent(inst, 'equippable', Equippable<ItemEntity>, 'body');
  equippable.SetOnEquip((_inst, owner) => shell.onequip(owner));
  equippable.SetOnUnequip(() => shell.onunequip());
  const useableitem = addComponent(inst, 'useableitem', UseableItem);
  useableitem.SetOnUseFn(() => shell.onuse());
  useableitem.SetOnStopUseFn(() => shell.onstopuse());
}
