import { addComponent } from './components';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { PREPARED_FOODS } from '../../componets/src/spicedfoods';
import { Tradable } from '../../componets/src/tradable';
import { PONDFISH_CONFIG } from './generated/pondfish.schema';
import { TRINKET_IDS } from './trinkets';

// tuning.lua GOLD_VALUES.MEAT
const MEAT = 1;

// tuning.lua GOLD_VALUES.TRINKETS, indexed by trinket number from 1; trinkets.lua pays 3 for the numbers past it.
const TRINKET_GOLD = [
  4, 6, 4, 5, 4, 5, 4, 8, 7, 2, 5, 8, 5, 3, 4, 4, 2, 6, 6, 7, 5, 4, 3, 8, 2, 9, 4, 4, 4, 4, 4, 1, 1, 1, 1, 1, 1,
];
const TRINKET_DEFAULT_GOLD = 3;

/**
 * Every cataloged item whose Lua adds the tradable component, with its `goldvalue`. meats.lua common()
 * pays MEAT; the monster, human and barnacle variants reset it to 0 and so does every item that never
 * sets one. A trader refuses those (the pig king plays `unimpressed`) instead of not offering GIVE.
 */
export const TRADABLE_GOLD_VALUES: Readonly<Record<string, number>> = {
  goldnugget: 1,
  bird_egg: 1,
  bird_egg_cooked: 1,
  pigskin: MEAT,
  meat: MEAT,
  cookedmeat: MEAT,
  meat_dried: MEAT,
  smallmeat: MEAT,
  cookedsmallmeat: MEAT,
  smallmeat_dried: MEAT,
  drumstick: MEAT,
  drumstick_cooked: MEAT,
  pondfish: PONDFISH_CONFIG.goldvalue,
  fishmeat_small: MEAT,
  fishmeat_small_cooked: MEAT,
  fishmeat_small_dried: MEAT,
  fishmeat: MEAT,
  fishmeat_cooked: MEAT,
  fishmeat_dried: MEAT,
  batwing: MEAT,
  batwing_cooked: MEAT,
  plantmeat: MEAT,
  plantmeat_cooked: MEAT,
  batnose: MEAT,
  batnose_cooked: MEAT,
  mitegland: MEAT,
  mitegland_cooked: MEAT,
  trunk_summer: MEAT,
  trunk_winter: MEAT,
  trunk_cooked: MEAT,
  humanmeat_dried: MEAT,
  monstermeat_dried: MEAT,
  monstermeat: 0,
  wereitem_beaver: 0,
  wereitem_moose: 0,
  wereitem_goose: 0,
  cookedmonstermeat: 0,
  humanmeat: 0,
  humanmeat_cooked: 0,
  barnacle: 0,
  barnacle_cooked: 0,
  rottenegg: 0,
  acorn: 0,
  acorn_cooked: 0,
  heatrock: 0,
  moon_tree_blossom: 0,
  petals: 0,
  petals_evil: 0,
  butterfly: 0,
  ash: 0,
  beefalowool: 0,
  butterflywings: 0,
  charcoal: 0,
  cutgrass: 0,
  cutstone: 0,
  deerclops_eyeball: 0,
  dreadstone: 0,
  fireflies: 0,
  flint: 0,
  honey: 0,
  honeycomb: 0,
  rocks: 0,
  lightbulb: 0,
  log: 0,
  moonbutterflywings: 0,
  moonrocknugget: 0,
  moonglass: 0,
  nitre: 0,
  record: 0,
  rope: 0,
  silk: 0,
  spidergland: 0,
  carnivalfood_corntea: 0,
  cutlichen: 0,
  foliage: 0,
  forgetmelots: 0,
  froglegs: 0,
  froglegs_cooked: 0,
  goatmilk: 0,
  milkywhites: 0,
  moon_cap: 0,
  moon_cap_cooked: 0,
  moonglass_charged: 0,
  royal_jelly: 0,
  seeds: 0,
  seeds_cooked: 0,
  spoiled_food: 0,
  spoiled_fish: 0,
  spoiled_fish_small: 0,
  succulent_picked: 0,
  tillweed: 0,
  boatpatch_kelp: 0,
  wormlight: 0,
  red_cap: 0,
  red_cap_cooked: 0,
  green_cap: 0,
  green_cap_cooked: 0,
  blue_cap: 0,
  blue_cap_cooked: 0,
  yotp_food1: 0,
  yotp_food2: 0,
  yotp_food3: 0,
  yotr_food1: 0,
  yotr_food2: 0,
  yotr_food3: 0,
  yotr_food4: 0,
  thulecite: 0,
  thulecite_pieces: 0,
  twigs: 0,
  // staff.lua's common fn adds tradable to every staff.
  yellowstaff: 0,
  opalstaff: 0,
  greenstaff: 0,
  firestaff: 0,
  telestaff: 0,
  orangestaff: 0,
  icestaff: 0,
  voidcloth_umbrella: 0,
  // prefabs/preparedfoods.lua adds tradable without setting goldvalue.
  ...Object.fromEntries(Object.keys(PREPARED_FOODS).map(id => [id, 0])),
  // trinkets.lua MakeTrinket: goldvalue = TUNING.GOLD_VALUES.TRINKETS[num] or 3.
  ...Object.fromEntries(
    TRINKET_IDS.map(id => [id, TRINKET_GOLD[Number(id.slice('trinket_'.length)) - 1] ?? TRINKET_DEFAULT_GOLD]),
  ),
};

export function hasTradableGoldValue(itemId: string): boolean {
  return Object.hasOwn(TRADABLE_GOLD_VALUES, itemId);
}

/** inst:AddComponent("tradable") with the item's goldvalue. */
export function configureTradableEntity(entity: ItemEntity): void {
  if (entity.components.tradable) {
    return;
  }
  addComponent(entity, 'tradable', Tradable).goldvalue = TRADABLE_GOLD_VALUES[entity.prefab] ?? 0;
  entity.addTag('tradable');
}
