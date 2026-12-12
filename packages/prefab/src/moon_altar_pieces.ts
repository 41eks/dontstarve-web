import type { ItemEntity } from '@dontstarve-web/inventory';
import { Equippable } from '../../componets/src/equippable';
import { Hauntable } from '../../componets/src/hauntable';
import { HeavyObstaclePhysics } from '../../componets/src/heavyobstaclephysics';
import { Repairer } from '../../componets/src/repairer';
import { Submersible } from '../../componets/src/submersible';
import { SymbolSwapData } from '../../componets/src/symbolswapdata';
import { addComponent } from './components';
import { wornOwner } from './equipmentVisual';
import {
  MOON_ALTAR_CROWN_CONFIG as CONFIG,
  type onequip as OnEquip,
  type onunequip as OnUnequip,
} from './generated/moon_altar_crown.schema';
import { bindItemWorld, GROUND_ART_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeSmallHeavyObstaclePhysics } from './standardcomponents';

export { MOON_ALTAR_CROWN_CONFIG } from './generated/moon_altar_crown.schema';
export const MOON_ALTAR_CROWN_ID = CONFIG.prefab;

/** moon_altar_pieces.lua onunequip: the carrier's swap_body goes back to its own art. */
const onunequip: OnUnequip = (_inst, owner) => {
  wornOwner(owner)?.AnimState.ClearOverrideSymbol(CONFIG.carrierSymbol.symbol);
};

/** makepiece onequip: the carrier holds the piece's swap_body over its chest. */
const onequip: OnEquip = (_inst, owner) => {
  const { symbol, build, sourceSymbol } = CONFIG.carrierSymbol;
  wornOwner(owner)?.AnimState.OverrideSymbol(symbol, build, sourceSymbol);
};

/**
 * moon_altar_pieces.lua makepiece("crown", "moon_altar_cosmic"). The `calling_moon_relics` listener needs moon_device,
 * which is not ported, and `_socket_product` is only read by the unported moon altar. MakeSmallHeavyObstaclePhysics
 * comes from the definition's `physics`; bindItemWorld's inventory flight stands in for the item physics
 * heavyobstaclephysics switches to while the piece is dropped, and gives the landing that SetSinks needs.
 */
export function moonAltarCrownPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  // The generated `fn` signature is `() => unknown`: three constructors share the name, so the contract is not typed.
  const fn = (): ItemEntity => {
    const inst = world.newItem(CONFIG.prefab);
    inst.AddMiniMapEntity().SetIcon(CONFIG.minimapIcon);
    inst.physicsRadiusOverride = CONFIG.physicsRadius;
    inst.sprite.resetPresentation({ name: CONFIG.clips[CONFIG.idle].name, held: !CONFIG.loop, billboard: true });
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    bindItemWorld(inst, world);

    const heavyobstaclephysics = addComponent(inst, 'heavyobstaclephysics', HeavyObstaclePhysics);
    heavyobstaclephysics.SetRadius(CONFIG.heavyobstaclephysics.radius);
    if (CONFIG.heavyobstaclephysics.small) {
      heavyobstaclephysics.MakeSmallObstacle();
    }
    // AddComponent("inspectable"): every ItemEntity has one.
    inst.components.inventoryitem.cangoincontainer = CONFIG.cangoincontainer;
    inst.components.inventoryitem.SetSinks(CONFIG.sinks);

    const equippable = addComponent(inst, 'equippable', Equippable<ItemEntity>, CONFIG.equipslot);
    equippable.SetOnEquip(onequip);
    equippable.SetOnUnequip(onunequip);
    equippable.walkspeedmult = CONFIG.walkspeedmult;

    addComponent(inst, 'repairer', Repairer, CONFIG.repairer.material, CONFIG.repairer.work);
    addComponent(inst, 'submersible', Submersible);
    addComponent(inst, 'symbolswapdata', SymbolSwapData).SetData(...CONFIG.symbolSwapData);
    addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetHauntValue(CONFIG.hauntValue);
    return inst;
  };
  return {
    fn,
    assets: GROUND_ART_DEFINITIONS[CONFIG.prefab],
    assetOptions: { instancedAnimations: 'all' },
    physics: { make: MakeSmallHeavyObstaclePhysics, radius: CONFIG.physicsRadius },
    onSpawned: inst => world.configureItem(inst),
  };
}
