import type { ItemEntity } from '@dontstarve-web/inventory';
import { Fillable, type FillSource } from '../../componets/src/fillable';
import { Fuel } from '../../componets/src/fuel';
import { HAUNT_COOLDOWN_SMALL, HAUNT_TINY } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { WateryProtection } from '../../componets/src/wateryprotection';
import { bindBurnableItem, configureBurnableItemEntity } from './burnableItems';
import { addComponent, removeComponent } from './components';
import { handEquipmentVisual, skinArchive, type EquipmentVisualFactory } from './equipmentVisual';
import { GROUND_ITEM_DEFINITIONS, groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { AddWeapon } from './handTool';
import { PlaySound } from './sound';
import { MakeHauntableLaunch } from './standardcomponents';
import { WORLD_SCALE } from './tile';

export const WATERINGCAN_ID = 'wateringcan';
/** tuning.lua WATERINGCAN_USES. */
export const WATERINGCAN_USES = 40;
/** tuning.lua WATERINGCAN_WATER_AMOUNT, WATERINGCAN_TEMP_REDUCTION, WATERINGCAN_PROTECTION_TIME / _DIST. */
const WATERINGCAN_WATER_AMOUNT = 25;
const WATERINGCAN_TEMP_REDUCTION = 5;
const WATERINGCAN_PROTECTION_TIME = 30;
const WATERINGCAN_PROTECTION_DIST = 2.25;
/** tuning.lua WATERINGCAN_EXTINGUISH_HEAT_PERCENT: Burnable.Extinguish does not take it yet (see wateryprotection.ts). */
const WATERINGCAN_EXTINGUISH_HEAT_PERCENT = -1;
/** tuning.lua UNARMED_DAMAGE, SMALL_FUEL = seg_time * .5, LAUNCH_SPEED_SMALL. */
const UNARMED_DAMAGE = 10;
const SMALL_FUEL = 15;
const LAUNCH_SPEED_SMALL = 3;
const SWAP = { archive: 'swap_wateringcan.zip', symbol: 'swap_wateringcan' } as const;

/** inventoryitem.lua OnPutInInventory parents a held inst to its owner: its sounds play where the owner stands. */
function soundPosition(inst: ItemEntity) {
  return inst.components.inventoryitem.GetGrandOwner()?.getPosition() ?? inst.position;
}

/** wateringcan.lua OnFill: a source's override_fill_uses tops the can up; any other source fills it. */
function OnFill(inst: ItemEntity, from_object: FillSource | undefined): boolean {
  const finiteuses = inst.components.finiteuses;
  const fill_uses = from_object?.components.watersource?.override_fill_uses;
  if (fill_uses !== undefined) {
    finiteuses.setUses(Math.min(WATERINGCAN_USES, finiteuses.GetUses() + fill_uses));
  } else {
    finiteuses.setPercent(1, 1);
  }
  PlaySound('turnoftides/common/together/water/emerge/small', soundPosition(inst));
  return true;
}

function MakeFuel(inst: ItemEntity): void {
  if (!inst.components.fuel) {
    const fuel = addComponent(inst, 'fuel', Fuel);
    fuel.fuelvalue = SMALL_FUEL;
    fuel.fueltype = 'BURNABLE';
  }
}

function RemoveFuel(inst: ItemEntity): void {
  if (inst.components.fuel) {
    removeComponent(inst, 'fuel');
  }
}

/** An empty can burns as fuel; one with water left does not. */
function onpercentusedchanged(inst: ItemEntity, data: { percent: number }): void {
  if (data.percent <= 0) {
    MakeFuel(inst);
  } else {
    RemoveFuel(inst);
  }
}

/** wateryprotection.onspreadprotectionfn: each pour uses one. */
function onuse(inst: ItemEntity): void {
  inst.components.finiteuses.use();
}

function getstatus(inst: unknown): string | undefined {
  return (inst as ItemEntity).hasTag('usesdepleted') ? 'EMPTY' : undefined;
}

/** finiteuses.lua runs no onfinished when the can runs dry: it stays, empty. */
const keepEmpty = () => true;

/**
 * wateringcan.lua MakeWateringCan("wateringcan", WATERINGCAN_USES, WATERINGCAN_WATER_AMOUNT) fn, for the item inst.
 * Not ported: displaynamefn (WATERINGCAN_NOT_EMPTY; entities have no display name yet), and onburnt's soil moisture
 * (no farming_manager); MakeHauntableLaunch and MakeInventoryFloatable come with the world prefab.
 */
export function configureWateringCanEntity(inst: ItemEntity): void {
  if (!inst.components.fillable) {
    MakeWateringCan(inst);
  }
  const finiteuses = inst.components.finiteuses;
  // SetUses(0) and SetDoesNotStartFull: every can's uses are saved, so a stack without them (a new one, as c_give's) is
  // an empty can. The inventory applies a stack's state before each configure.
  if (finiteuses.remaining === undefined) {
    finiteuses.setUses(0);
  }
  // MakeFuel, then onpercentusedchanged as the loaded uses set: an empty can is fuel, one with water is not.
  if (finiteuses.GetUses() <= 0) {
    MakeFuel(inst);
  } else {
    RemoveFuel(inst);
  }
}

function MakeWateringCan(inst: ItemEntity): void {
  inst.addTag('wateringcan');
  addComponent(inst, 'inspectable', Inspectable).getstatus = getstatus;

  // TheSim:FindEntities around the poured point, over the world the can is in.
  const wateryprotection = addComponent(
    inst,
    'wateryprotection',
    WateryProtection<ItemEntity>,
    (point, dist, canttags) => inst.TheSim.FindEntities(point, dist * WORLD_SCALE, undefined, canttags),
  );
  wateryprotection.extinguishheatpercent = WATERINGCAN_EXTINGUISH_HEAT_PERCENT;
  wateryprotection.temperaturereduction = WATERINGCAN_TEMP_REDUCTION;
  wateryprotection.witherprotectiontime = WATERINGCAN_PROTECTION_TIME;
  wateryprotection.addwetness = WATERINGCAN_WATER_AMOUNT;
  wateryprotection.protection_dist = WATERINGCAN_PROTECTION_DIST;
  wateryprotection.AddIgnoreTag('player');
  wateryprotection.onspreadprotectionfn = onuse;

  const fillable = addComponent(inst, 'fillable', Fillable<ItemEntity>);
  fillable.overrideonfillfn = OnFill;
  fillable.showoceanaction = true;
  fillable.acceptsoceanwater = false;
  fillable.oceanwatererrorreason = 'UNSUITABLE_FOR_PLANTS';

  const finiteuses = inst.components.finiteuses;
  finiteuses.setMaxUses(WATERINGCAN_USES);
  finiteuses.setOnFinished(keepEmpty);

  // weapon.attackwearmultipliers:SetModifier(inst, 0): attacks wear no uses.
  AddWeapon(inst, UNARMED_DAMAGE, true).attackwear = 0;

  // MakeSmallBurnable + MakeSmallPropagator.
  configureBurnableItemEntity(inst);

  inst.ListenForEvent('percentusedchange', onpercentusedchanged);
}

/** OnEquip / OnUnequip: the held swap, or the skin's; unequipping pushes no skin event. */
export const wateringcanVisual: EquipmentVisualFactory = item => {
  const skin = skinArchive(WATERINGCAN_ID, GROUND_ITEM_DEFINITIONS[WATERINGCAN_ID].skinArchives, item.skinId);
  return handEquipmentVisual(item, [skin ?? SWAP.archive], SWAP.symbol, [], false);
};

/** The world inst: ground art and floater from the catalog, burning, and MakeHauntableLaunch. */
export function wateringcanPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return groundItemPrefab(WATERINGCAN_ID, world, {
    configure: inst => {
      bindBurnableItem(inst, world);
      MakeHauntableLaunch(inst, world.scheduler, {
        cooldown: HAUNT_COOLDOWN_SMALL,
        chance: 1,
        speed: LAUNCH_SPEED_SMALL,
        value: HAUNT_TINY,
      });
    },
  });
}
