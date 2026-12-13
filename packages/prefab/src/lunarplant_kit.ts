import type { ItemEntity } from '@dontstarve-web/inventory';
import { ForgeRepair } from '../../componets/src/forgerepair';
import { addComponent } from './components';
import {
  LUNARPLANT_KIT_CONFIG as CONFIG,
  type fn as LuaFactory,
  type OnRepaired as OnRepairedFn,
} from './generated/lunarplant_kit.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, recordedFloatEffects, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export { LUNARPLANT_KIT_CONFIG } from './generated/lunarplant_kit.schema';

/** forge_repair_kits.lua OnRepaired: the repairer hears it repaired something. */
const OnRepaired: OnRepairedFn = (_inst, _target, doer) => {
  doer.PushEvent(CONFIG.repairedEvent);
};

/**
 * forge_repair_kits.lua fn's master components beyond the inventory item's own (stackable comes from the item spec's
 * maxStack): the kit's forge material and onrepaired. Inventory-created kits configure through the same function.
 */
export function configureLunarplantKitEntity(inst: ItemEntity): void {
  const forgerepair = addComponent(inst, 'forgerepair', ForgeRepair<ItemEntity>);
  forgerepair.SetRepairMaterial(CONFIG.repairMaterial);
  forgerepair.SetOnRepaired(OnRepaired);
}

const floating = { floater: CONFIG.floater, effects: recordedFloatEffects(CONFIG.effects) };

export function lunarplantKitPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const fn: LuaFactory = () => {
    const inst = world.newItem(CONFIG.prefab);
    inst.sprite.resetPresentation({ name: CONFIG.clips[CONFIG.idle].name, held: !CONFIG.loop, billboard: true });
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(CONFIG.build);
    inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.idle].name, CONFIG.loop);
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    bindItemWorld(inst, world, floating);
    configureLunarplantKitEntity(inst);
    return inst;
  };
  return {
    fn,
    assets: GROUND_ITEM_DEFINITIONS[CONFIG.prefab],
    onSpawned(inst) {
      world.configureItem(inst);
      MakeHauntableLaunch(inst, world.scheduler, CONFIG.haunt);
    },
  };
}
