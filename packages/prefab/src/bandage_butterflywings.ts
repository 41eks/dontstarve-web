import type { ItemEntity } from '@dontstarve-web/inventory';
import { HEALING_MEDSMALL, Healer, type HealTarget, type OnHealFn } from '../../componets/src/healer';
import { getRecipe } from '../../componets/src/recipes';
import { addComponent } from './components';
import { hauntLaunchItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';

/**
 * bandage_butterflywings.lua: the flapping bandage. Its art (bandage_butterfly), vegetation_firm pickup sound, float and
 * STACK_SIZE_SMALLITEM come from the ground item import.
 */
export const BANDAGE_BUTTERFLYWINGS_ID = 'bandage_butterflywings' as const;

/** tuning.lua SANITY_SMALL. */
const SANITY_SMALL = 10;
const DEFAULT_COST = 3;
const INGREDIENT = 'butterflywings';

/** A target with sanity, and a doer whose skill tree Walter\x27s first aid skill is read from. */
interface FirstAidTarget extends HealTarget {
  readonly components: HealTarget['components'] & { sanity?: { DoDelta(delta: number): void } };
}
interface FirstAidDoer {
  readonly components?: { skilltreeupdater?: { IsActivated(skill: string): boolean } };
}

/**
 * OnHealFn: with Walter\x27s walter_camp_firstaid skill the doer also restores the target\x27s sanity. No skilltreeupdater
 * is ported, so every doer returns at its check, as one without the skill does.
 */
const OnHealFn: OnHealFn<ItemEntity, HealTarget, object> = (_inst, target, doer) => {
  const sanity = (target as FirstAidTarget).components.sanity;
  if (sanity === undefined) {
    return;
  }

  const skilltreeupdater = (doer as FirstAidDoer).components?.skilltreeupdater;
  if (skilltreeupdater === undefined || !skilltreeupdater.IsActivated('walter_camp_firstaid')) {
    return;
  }

  sanity.DoDelta(SANITY_SMALL);
};

/** CacheWingsRecipeCost: the recipe\x27s total butterfly wings, or the default when it holds anything else. */
function CacheWingsRecipeCost(defaultCost: number): number {
  const bandagerecipe = getRecipe(BANDAGE_BUTTERFLYWINGS_ID);

  if (bandagerecipe === undefined) {
    return defaultCost;
  }

  let neededwings = 0;
  for (const ingredient of bandagerecipe.ingredients) {
    if (ingredient.type !== INGREDIENT) {
      return defaultCost;
    }
    neededwings = neededwings + ingredient.amount;
  }

  return neededwings;
}

let CACHED_WINGS_RECIPE_COST: number | undefined;

/** fn master components beyond the inventory item own: healer with HEALING_MEDSMALL per recipe wing, and OnHealFn. */
export function configureBandageButterflywingsEntity(inst: ItemEntity): void {
  if (inst.components.healer) {
    return;
  }
  CACHED_WINGS_RECIPE_COST ??= CacheWingsRecipeCost(DEFAULT_COST);

  const healer = addComponent(inst, 'healer', Healer<ItemEntity, HealTarget, object>);
  healer.SetHealthAmount(HEALING_MEDSMALL * CACHED_WINGS_RECIPE_COST);
  healer.SetOnHealFn(OnHealFn);
}

export function bandageButterflywingsPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return hauntLaunchItemPrefab(BANDAGE_BUTTERFLYWINGS_ID, world);
}
