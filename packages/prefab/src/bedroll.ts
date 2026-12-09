import { ItemEntity } from '@dontstarve-web/inventory';
import { Fuel } from '../../componets/src/fuel';
import { SleepingBag } from '../../componets/src/sleepingbag';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import {
  BEDROLL_STRAW_CONFIG as CONFIG,
  type bedroll_straw as LuaFactory,
  type onuse_straw as OnUse,
  type onwake as OnWake,
} from './generated/bedroll_straw.schema';
import { bindItemWorld, GROUND_ART_DEFINITIONS, recordedFloatEffects, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export { BEDROLL_STRAW_CONFIG } from './generated/bedroll_straw.schema';
export const BEDROLL_STRAW_ID = CONFIG.prefab;

/**
 * bedroll.lua onwake: a roll without uses left (the straw roll has no finiteuses, so every one) is used up, one off
 * its stack. The `inst:Remove()` branch is the unstackable furry roll's.
 */
const onwake: OnWake = inst => {
  if (!(inst instanceof ItemEntity)) {
    return;
  }
  // An item without finiteuses has no use maximum, and so no percent.
  const finiteuses = inst.components.finiteuses;
  if (finiteuses.percent.value === undefined || finiteuses.GetUses() <= 0) {
    // stackable:Get():Remove()
    inst.components.stackable.Consume();
  }
};

/** bedroll.lua onuse_straw: the sleeper lies on the straw roll's art. */
const onuse_straw: OnUse = (_inst, sleeper) => {
  const { symbol, build, sourceSymbol } = CONFIG.sleeperSymbol;
  sleeper.AnimState.OverrideSymbol(symbol, `${build}.zip`, sourceSymbol);
};

/**
 * bedroll.lua common_fn("swap_bedroll_straw", "swap_bedroll_straw") and bedroll_straw's master half: fuel, the
 * sleepingbag with the straw roll's health and sanity ticks and onwake, and inst.onuse. MakeSmallBurnable and
 * MakeSmallPropagator come from BURNABLE_ITEM_DEFINITIONS, stackable and inventoryitem from the shared item spec.
 */
export function configureBedrollStrawEntity(inst: ItemEntity): void {
  addComponent(inst, 'fuel', Fuel).fuelvalue = CONFIG.fuel;
  const sleepingbag = addComponent(inst, 'sleepingbag', SleepingBag);
  sleepingbag.onwake = onwake;
  sleepingbag.health_tick = CONFIG.sleepingbag.healthTick;
  sleepingbag.sanity_tick = CONFIG.sleepingbag.sanityTick;
  inst.onuse = onuse_straw;
}

/** The straw roll in the world: its ground art, MakeInventoryFloatable without a bank swap, and its haunt. */
export function bedrollStrawPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const assets = GROUND_ART_DEFINITIONS[CONFIG.prefab];
  const floatingArt = {
    floater: { size: CONFIG.floater.size, verticalOffset: CONFIG.floater.verticalOffset, scale: CONFIG.floater.scale },
    effects: recordedFloatEffects(CONFIG.floater.effects),
  };
  const fn: LuaFactory = () => {
    const inst = world.newItem(CONFIG.prefab);
    inst.sprite.resetPresentation({ name: CONFIG.clips[CONFIG.idle].name, held: !CONFIG.loop, billboard: true });
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    bindItemWorld(inst, world, floatingArt);
    return inst;
  };
  return {
    fn,
    assets,
    assetOptions: { instancedAnimations: 'all' },
    onSpawned(inst) {
      world.configureItem(inst);
      bindBurnableItem(inst, world, CONFIG.burnable.fxLevel);
      // MakeHauntableLaunchAndIgnite: its ignite branch is commented out in standardcomponents.lua.
      MakeHauntableLaunch(inst, world.scheduler, CONFIG.haunt);
    },
  };
}
