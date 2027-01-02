import { PREPARED_FOODS } from '../../componets/src/spicedfoods';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { Burnable } from '../../componets/src/burnable';
import type { Propagator } from '../../componets/src/propagator';
import { addPropagator, DefaultBurntFn, makeBurnable, type PropagatorSize } from './standardcomponents';
import type { ItemPrefabWorld } from './groundPrefab';
import { GROUND_ART_DEFINITIONS, groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import { WALLS_CONFIG } from './generated/walls.schema';
import { BOOK_HORTICULTURE_CONFIG } from './generated/book_horticulture.schema';
import { BEDROLL_STRAW_CONFIG } from './generated/bedroll_straw.schema';
import { BUNDLEWRAP_BLUEPRINT_CONFIG } from './generated/bundlewrap_blueprint.schema';
import { BUNDLE_CONFIG } from './generated/bundle.schema';
import { BUNDLEWRAP_CONFIG } from './generated/bundlewrap.schema';
import { WINONA_BATTERY_LOW_ITEM_CONFIG } from './generated/winona_battery_low_item.schema';
import { WINONA_SPOTLIGHT_ITEM_CONFIG } from './generated/winona_spotlight_item.schema';
import { OCEAN_TRAWLER_KIT_CONFIG } from './generated/ocean_trawler_kit.schema';
import { MUTATOR_WATER_CONFIG } from './generated/mutator_water.schema';
import { FRUITFLYFRUIT_CONFIG } from './generated/fruitflyfruit.schema';
import { WEREITEM_GOOSE_CONFIG } from './generated/wereitem_goose.schema';
import { PlaySound, type SoundEventPath } from './sound';

/** mushrooms.lua's caps and cooked caps. */
const MUSHROOM_CAPS = ['red_cap', 'green_cap', 'blue_cap'].flatMap(cap => [cap, `${cap}_cooked`]);

const WALL_ITEMS = WALLS_CONFIG.items;
// Item prefabs use MakeSmallBurnable and MakeSmallPropagator unless specified below.
export const BURNABLE_ITEM_DEFINITIONS: Readonly<
  Record<
    string,
    {
      burnTime: number;
      burnTimeVariance?: number;
      tags: readonly string[];
      fxLevel?: 2 | 3 | 4;
      /** null: the prefab calls MakeSmallBurnable alone, with no MakeSmallPropagator. */
      propagatorSize?: PropagatorSize | null;
      igniteSound?: SoundEventPath;
      /** propagator.flashpoint = low + math.random() * span, set after MakeSmallPropagator. */
      flashpoint?: { readonly low: number; readonly span: number };
    }
  >
> = {
  cutgrass: { burnTime: 30 * 0.25, tags: ['cattoy', 'renewable', 'cutgrass'] },
  // mandrake_inactive.lua commonfn: MakeSmallBurnable(inst), whose burn time defaults to 10, and MakeSmallPropagator.
  // configureMandrakeEntity adds its cookable tag.
  mandrake: { burnTime: 10, tags: [] },
  twigs: { burnTime: 30 * 0.25, tags: ['cattoy', 'renewable', 'oceanfishing_bobber', 'twigs'] },
  beefalowool: { burnTime: 30 * 0.5, tags: ['cattoy'] },
  charcoal: { burnTime: 30 * 0.5, tags: ['molebait'], fxLevel: 3, propagatorSize: 'medium' },
  log: { burnTime: 30 * 0.5, tags: ['log'] },
  livinglog: { burnTime: 30 * 0.5, tags: [], igniteSound: 'dontstarve/creatures/leif/livinglog_burn' }, // onignite scream.
  papyrus: { burnTime: 30 * 0.25, tags: ['cattoy', 'bookcabinet_item'] }, // papyrus.lua MakeSmallBurnable(SMALL_BURNTIME).
  featherpencil: { burnTime: 30 * 0.25, tags: ['cattoy'] },
  bathbomb: { burnTime: 30 * 0.5, tags: [] }, // bathbomb.lua MakeSmallBurnable(MED_BURNTIME), MakeSmallPropagator.
  poop: { burnTime: 30 * 0.5, tags: [] }, // poop.lua MakeSmallBurnable(MED_BURNTIME).
  fence_item: { burnTime: 30 * 0.5, tags: [] }, // fence.lua MakeInvItem: MakeSmallBurnable(MED_BURNTIME), MakeSmallPropagator.
  // walls.lua itemfn: MakeSmallBurnable(MED_BURNTIME), MakeSmallPropagator.
  wall_wood_item: { burnTime: WALL_ITEMS.wall_wood_item.burnable.burnTime, tags: [] },
  wall_hay_item: { burnTime: WALL_ITEMS.wall_hay_item.burnable.burnTime, tags: [] },
  // gunpowder.lua MakeSmallBurnable(3 + math.random() * 3); its tags and burnable callbacks are gunpowder.ts fn's.
  gunpowder: { burnTime: 3, burnTimeVariance: 3, tags: [] },
  rock_avocado_fruit_ripe: { burnTime: 7.5, tags: ['molebait', 'cookable'] },
  rock_avocado_fruit_ripe_cooked: { burnTime: 7.5, tags: [] },
  rock_avocado_fruit_sprout: { burnTime: 7.5, tags: ['deployedplant'] },
  dug_rock_avocado_bush: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  dug_berrybush: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  dug_monkeytail: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  dug_grass: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 }, // plantables.lua LARGE_BURNTIME.
  dug_sapling: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  dug_sapling_moon: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  book_silviculture: { burnTime: 30 * 0.5, tags: [] }, // books.lua tags belong to configureBookEntity.
  book_horticulture: { burnTime: BOOK_HORTICULTURE_CONFIG.burnable.burnTime, tags: [] },
  book_rain: { burnTime: 30 * 0.5, tags: [] },
  book_moon: { burnTime: 30 * 0.5, tags: [] },
  book_tentacles: { burnTime: 30 * 0.5, tags: [] },
  wateringcan: { burnTime: 30 * 0.25, tags: [] }, // wateringcan.lua MakeSmallBurnable(inst): SMALL_BURNTIME.
  // bedroll.lua common_fn: MakeSmallBurnable(inst, TUNING.LONG_BURNABLE), whose tuning is nil, so the default 10 seconds.
  bedroll_straw: {
    burnTime: BEDROLL_STRAW_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: BEDROLL_STRAW_CONFIG.burnable.fxLevel,
  },
  // bundle.lua MakeBundle / MakeWrap: MakeSmallBurnable(SMALL_BURNTIME), MakeSmallPropagator, flashpoint 10 + random * 5.
  bundle: {
    burnTime: BUNDLE_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: BUNDLE_CONFIG.burnable.fxLevel,
    flashpoint: BUNDLE_CONFIG.propagator.flashpoint,
  },
  bundlewrap: {
    burnTime: BUNDLEWRAP_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: BUNDLEWRAP_CONFIG.burnable.fxLevel,
    flashpoint: BUNDLEWRAP_CONFIG.propagator.flashpoint,
  },
  // blueprint.lua fn: MakeSmallBurnable(SMALL_BURNTIME) and MakeSmallPropagator, unless it is a rare blueprint.
  [BUNDLEWRAP_BLUEPRINT_CONFIG.prefab]: {
    burnTime: BUNDLEWRAP_BLUEPRINT_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: BUNDLEWRAP_BLUEPRINT_CONFIG.burnable.fxLevel,
  },
  // boat.lua common_item_fn_pst: MakeLargeBurnable (FX level 4, 30 seconds) and MakeLargePropagator.
  boat_item: { burnTime: 30, tags: [], fxLevel: 4, propagatorSize: 'large' },
  // prefabutil.lua MakeDeployableKitItem: MakeSmallBurnable(inst) and MakeSmallPropagator(inst).
  ocean_trawler_kit: {
    burnTime: OCEAN_TRAWLER_KIT_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: OCEAN_TRAWLER_KIT_CONFIG.burnable.fxLevel,
  },
  // winona_spotlight.lua itemfn: MakeMediumBurnable(inst) and MakeMediumPropagator(inst).
  winona_spotlight_item: {
    burnTime: WINONA_SPOTLIGHT_ITEM_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: WINONA_SPOTLIGHT_ITEM_CONFIG.burnable.fxLevel,
    propagatorSize: WINONA_SPOTLIGHT_ITEM_CONFIG.propagator,
  },
  // winona_battery_low.lua itemfn: MakeMediumBurnable(inst) and MakeMediumPropagator(inst).
  winona_battery_low_item: {
    burnTime: WINONA_BATTERY_LOW_ITEM_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: WINONA_BATTERY_LOW_ITEM_CONFIG.burnable.fxLevel,
    propagatorSize: WINONA_BATTERY_LOW_ITEM_CONFIG.propagator,
  },
  // spider_mutators.lua MakeMutatorFn: MakeSmallBurnable(inst, SMALL_BURNTIME) and no propagator. Its tags and the
  // rest of its fn are spider_mutators.ts's.
  mutator_water: { burnTime: MUTATOR_WATER_CONFIG.burnable.burnTime, tags: [], propagatorSize: null },
  // pocketwatch_dismantler.lua: MakeSmallBurnable(inst, SMALL_BURNTIME) and MakeSmallPropagator.
  pocketwatch_dismantler: { burnTime: 30 * 0.25, tags: [] },
  // armor_bramble.lua: MakeSmallBurnable(inst, SMALL_BURNTIME) and MakeSmallPropagator.
  armor_bramble: { burnTime: 30 * 0.25, tags: [] },
  // wereitems.lua: MakeSmallBurnable(inst), whose burn time defaults to 10, and MakeSmallPropagator.
  wereitem_beaver: { burnTime: 10, tags: [] },
  wereitem_moose: { burnTime: 10, tags: [] },
  wereitem_goose: { burnTime: WEREITEM_GOOSE_CONFIG.burnable.burnTime, tags: [] },
  // The foods whose modules port their fn, tags included: MakeSmallBurnable(TINY_BURNTIME) and MakeSmallPropagator.
  ...Object.fromEntries(
    ['foliage', 'succulent_picked', 'petals', 'petals_evil', 'moon_cap', 'moon_cap_cooked', ...MUSHROOM_CAPS].map(
      id => [id, { burnTime: 3, tags: [] }],
    ),
  ),
  // The same with SMALL_BURNTIME.
  ...Object.fromEntries(
    [
      'seeds',
      'seeds_cooked',
      'rottenegg',
      'spoiled_food',
      'spoiled_fish',
      'spoiled_fish_small',
      'carnivalfood_corntea',
      'boatpatch_kelp',
    ].map(id => [id, { burnTime: 30 * 0.25, tags: [] }]),
  ),
  // preparedfoods.lua: MakeSmallBurnable(inst), the same 10 seconds, and MakeSmallPropagator.
  ...Object.fromEntries(Object.keys(PREPARED_FOODS).map(id => [id, { burnTime: 10, tags: [] }])),
  // tillweed.lua, forgetmelots.lua: MakeSmallBurnable(inst), whose burn time defaults to 10.
  tillweed: { burnTime: 10, tags: [] },
  forgetmelots: { burnTime: 10, tags: [] },
  // fruitfly.lua OnLoseChild: only a dead fruit is MakeSmallBurnable(SMALL_BURNTIME) and MakeSmallPropagator.
  fruitflyfruit: { burnTime: FRUITFLYFRUIT_CONFIG.dead.burnable.burnTime, tags: [] },
};

/** The inst owns the burning clock and persistence; its world spawns the ash and finds the fire's neighbours. */
export class BurnableItemController {
  private readonly burntState = createSignal(false);
  readonly burnt = readonlySignal(this.burntState);
  readonly burnable: Burnable;
  readonly propagator?: Propagator;
  private removed = false;

  constructor(entity: ItemEntity) {
    const {
      tags,
      burnTime,
      burnTimeVariance = 0,
      fxLevel = 2,
      propagatorSize = 'small',
      flashpoint,
    } = BURNABLE_ITEM_DEFINITIONS[entity.prefab];
    for (const tag of tags) {
      entity.addTag(tag);
    }
    this.burnable = makeBurnable(
      entity,
      fxLevel,
      burnTime + Math.random() * burnTimeVariance,
      undefined,
      false,
      undefined,
    );
    this.propagator =
      propagatorSize === null
        ? undefined
        : addPropagator(
            entity,
            propagatorSize,
            flashpoint ? { flashpoint: flashpoint.low + Math.random() * flashpoint.span } : undefined,
          );
    this.burnable.SetOnBurntFn(() => DefaultBurntFn(entity, () => this.burntState.set(true)));
  }
  dispose(): void {
    if (this.removed) {
      return;
    }
    this.removed = true;
  }
}

export function configureBurnableItemEntity(entity: ItemEntity): void {
  if (!Object.hasOwn(BURNABLE_ITEM_DEFINITIONS, entity.prefab)) {
    return;
  }
  entity.component('burnable_item', () => new BurnableItemController(entity));
}

/** MakeSmallBurnable and MakeSmallPropagator on the item, and the scream of what cries out as it ignites. */
export function bindBurnableItem(inst: ItemEntity): void {
  const { igniteSound } = BURNABLE_ITEM_DEFINITIONS[inst.prefab];
  configureBurnableItemEntity(inst);
  // inst:ListenForEvent("onignite", ...) fires only on a new ignition, not when a burning save is restored.
  if (igniteSound) {
    inst.ListenForEvent('onignite', () => {
      PlaySound(igniteSound, inst.position);
    });
  }
}

/** The burnable items without a module of their own. */
export function burnableItemPrefabs(
  world: ItemPrefabWorld,
  exclude: readonly string[],
): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(
    Object.keys(BURNABLE_ITEM_DEFINITIONS)
      .filter(id => !exclude.includes(id) && Object.hasOwn(GROUND_ART_DEFINITIONS, id))
      .map(id => [id, groundItemPrefab(id, world, { configure: inst => bindBurnableItem(inst) })]),
  );
}
