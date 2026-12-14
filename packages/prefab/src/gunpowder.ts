import { addComponent } from './components';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { ItemHolder } from '../../componets/src/inventoryitem';
import { Bait } from '../../componets/src/bait';
import { Explosive } from '../../componets/src/explosive';
import { HAUNT_COOLDOWN_SMALL, HAUNT_TINY } from '../../componets/src/hauntable';
import { bindBurnableItem, configureBurnableItemEntity } from './burnableItems';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { DefaultBurnFn, DefaultExtinguishFn, MakeHauntableLaunch } from './standardcomponents';
import { TILE_SIZE } from './tile';

/**
 * prefabs/gunpowder.lua. The ground half of `fn` (Lua 33-44: the entity, physics, bank, build and animation) is the
 * ground item catalog's; MakeSmallBurnable's fire and its world are bindBurnableItem's.
 */
export const GUNPOWDER_ID = 'gunpowder';

/** tuning.lua GUNPOWDER_DAMAGE. */
const GUNPOWDER_DAMAGE = 200;
/** explosive.lua OnBurnt: TheSim:FindEntities(x, y, z, self.explosiverange, nil, { "INLIMBO", "notarget" }). */
const EXPLOSIVE_CANT_TAGS = ['INLIMBO', 'notarget'] as const;

/** Lua 11-14: `local function OnIgniteFn`. */
export function OnIgniteFn(inst: ItemEntity): void {
  // Lua 12
  inst.SoundEmitter!.PlaySound('dontstarve/common/blackpowder_fuse_LP', 'hiss');
  // Lua 13
  DefaultBurnFn(inst);
}

/** Lua 16-19: `local function OnExtinguishFn`. */
export function OnExtinguishFn(inst: ItemEntity): void {
  // Lua 17
  inst.SoundEmitter!.KillSound('hiss');
  // Lua 18
  DefaultExtinguishFn(inst);
}

/** Lua 21-24: `local function OnExplodeFn`. */
export function OnExplodeFn(inst: ItemEntity): void {
  // Lua 22
  inst.SoundEmitter!.KillSound('hiss');
  // Lua 23: SpawnPrefab("explode_small") at the inst, through its world's fx.
  const fx = inst.worldServices?.fx;
  if (!fx) {
    throw new Error('Gunpowder requires the explode_small effect');
  }
  fx.spawn('explode_small', inst.getPosition());
}

/** Lua 26-30: `local function OnPutInInv`. */
export function OnPutInInv(inst: ItemEntity, owner: ItemHolder): void {
  // Lua 27
  if (owner.prefab === 'mole') {
    // Lua 28
    inst.components.explosive!.OnBurnt();
  }
}

/**
 * Lua 32-83: `local function fn`, on the inst the inventory constructs. The inventory configures an inst again once it
 * is bound to a world; addComponent then returns the component an earlier run added.
 */
export function fn(inst: ItemEntity): ItemEntity {
  // Lua 37
  inst.AddSoundEmitter();
  // Lua 48
  inst.addTag('molebait');
  // Lua 49
  inst.addTag('explosive');

  // Lua 57-58: stackable and its maxsize are the inventory item spec's; 60: inspectable is every item's.
  // Lua 62-63: MakeSmallBurnable(inst, 3 + math.random() * 3) and MakeSmallPropagator(inst).
  configureBurnableItemEntity(inst);
  const burnable = inst.components.burnable!;
  // Lua 66: the explosive component's OnBurnt removes the inst instead.
  burnable.SetOnBurntFn(undefined);
  // Lua 67
  burnable.SetOnIgniteFn(() => OnIgniteFn(inst));
  // Lua 68
  burnable.SetOnExtinguishFn(() => OnExtinguishFn(inst));

  // Lua 70
  const explosive = addComponent(
    inst,
    'explosive',
    Explosive,
    (center, radius) => inst.TheSim.FindEntities(center, radius, [], EXPLOSIVE_CANT_TAGS),
    TILE_SIZE / 4,
  );
  // Lua 71
  explosive.SetOnExplodeFn(() => OnExplodeFn(inst));
  // Lua 72
  explosive.explosivedamage = GUNPOWDER_DAMAGE;

  // Lua 74: inventoryitem is every item's.
  // Lua 75
  inst.components.inventoryitem.SetOnPutInInventoryFn(OnPutInInv);
  // Lua 76
  inst.components.inventoryitem.SetSinks(true);

  // Lua 78
  addComponent(inst, 'bait', Bait);

  // Lua 80: MakeHauntableLaunchAndIgnite(inst), whose ignite branch is commented out in standardcomponents.lua. Its
  // cooldown runs on the world's scheduler, so an inst gets it once bound to a world.
  const scheduler = inst.components.perishable.scheduler;
  if (scheduler) {
    MakeHauntableLaunch(inst, scheduler, { cooldown: HAUNT_COOLDOWN_SMALL, chance: 1, speed: 3, value: HAUNT_TINY });
  }

  // Lua 82
  return inst;
}

/** The inventory's configureEntity for `gunpowder`: gunpowder.lua `fn`. */
export function configureGunpowderEntity(entity: ItemEntity): void {
  fn(entity);
}

/** gunpowder.lua's Prefab: the ground item, whose burning fire, light and sound bindBurnableItem draws. */
export function gunpowderPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    [GUNPOWDER_ID]: groundItemPrefab(GUNPOWDER_ID, world, {
      configure: inst => bindBurnableItem(inst, world),
    }),
  };
}
