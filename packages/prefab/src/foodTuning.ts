import { TOTAL_DAY_TIME } from '../../componets/src/perishable';

// tuning.lua: the values the food prefabs share.
export const HEALING_TINY = 1;
export const HEALING_SMALL = 3;
export const HEALING_MEDSMALL = 8;
export const HEALING_MOREMEDSMALL = 15;
export const HEALING_MED = 20;
export const HEALING_MEDLARGE = 30;
export const HEALING_LARGE = 40;
export const HEALING_HUGE = 60;
export const CALORIES_TINY = 9.375;
export const CALORIES_SMALL = 12.5;
export const CALORIES_MEDSMALL = 18.75;
export const CALORIES_MED = 25;
export const CALORIES_LARGE = 37.5;
export const CALORIES_HUGE = 75;
export const CALORIES_SUPERHUGE = 150;
export const SANITY_SUPERTINY = 1;
export const SANITY_TINY = 5;
export const SANITY_SMALL = 10;
export const SANITY_MED = 15;
export const SANITY_MEDLARGE = 20;
export const SANITY_LARGE = 33;
export const SANITY_HUGE = 50;
export const PERISH_TWO_DAY = 2 * TOTAL_DAY_TIME;
export const PERISH_SUPERSLOW = 40 * TOTAL_DAY_TIME;
export const TINY_FUEL = 7.5;
export const SMALL_FUEL = 15;
export const MED_FUEL = 45;
export const MED_LARGE_FUEL = 90;
export const LARGE_FUEL = 180;

/** SetPerishTime and onperishreplacement of one food: its fn's, and the item spec's, which bounds a saved time. */
export interface FoodPerish {
  readonly perishTime: number;
  readonly replacement: string;
}
