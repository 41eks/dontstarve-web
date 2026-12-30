/** scripts/spicedfoods.lua: every prepared food with each of the four spices, made in the portable seasoning station. */
import { AddDebuff } from '../../prefab/src/debuffs';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import {
  FOOD_TEMP_LONG,
  foods,
  HOT_FOOD_BONUS_TEMP,
  present,
  type PreparedFood,
  type PreparedFoodRecipe,
  type SpiceName,
} from './preparedfoods';
import { warly_foods } from './preparedfoods_warly';

type OnEatenFn = NonNullable<PreparedFoodRecipe['oneatenfn']>;

/** Lua 5-7: `local function oneaten_garlic`. */
const oneaten_garlic: OnEatenFn = (_inst, eater) => {
  // Lua 6
  AddDebuff(eater as PrefabInstance, 'buff_playerabsorption', 'buff_playerabsorption');
};

/** Lua 9-11: `local function oneaten_sugar`. */
const oneaten_sugar: OnEatenFn = (_inst, eater) => {
  // Lua 10
  AddDebuff(eater as PrefabInstance, 'buff_workeffectiveness', 'buff_workeffectiveness');
};

/** Lua 13-15: `local function oneaten_chili`. */
const oneaten_chili: OnEatenFn = (_inst, eater) => {
  // Lua 14
  AddDebuff(eater as PrefabInstance, 'buff_attack', 'buff_attack');
};

/** Lua 17-23: `local SPICES`; their `prefabs` are in prefabDependencies.json. */
const SPICES: Readonly<Record<SpiceName, { readonly oneatenfn?: OnEatenFn }>> = {
  SPICE_GARLIC: { oneatenfn: oneaten_garlic },
  SPICE_SUGAR: { oneatenfn: oneaten_sugar },
  SPICE_CHILI: { oneatenfn: oneaten_chili },
  SPICE_SALT: {},
};

/** Lua 25-80: `function GenerateSpicedFoods`, which returns what the source adds to `spicedfoods`. */
export function GenerateSpicedFoods(foods: Readonly<Record<string, PreparedFood>>): Record<string, PreparedFood> {
  const spicedfoods: Record<string, PreparedFood> = {};
  // Lua 26-27
  for (const [foodname, fooddata] of Object.entries(foods)) {
    for (const [spicenameupper, spicedata] of Object.entries(SPICES) as [SpiceName, (typeof SPICES)[SpiceName]][]) {
      // Lua 29
      const spicename = spicenameupper.toLowerCase();
      // Lua 47-58
      let { temperature, temperatureduration, nochill } = fooddata;
      if (spicename === 'spice_chili') {
        if (temperature === undefined) {
          // Lua 49-52: --Add permanent "heat" to regular food
          temperature = HOT_FOOD_BONUS_TEMP;
          temperatureduration = FOOD_TEMP_LONG;
          nochill = true;
        } else if (temperature > 0) {
          // Lua 54-56: --Upgarde "hot" food to permanent heat
          temperatureduration = Math.max(temperatureduration!, FOOD_TEMP_LONG);
          nochill = true;
        }
      }
      // Lua 66-77
      let oneatenfn = fooddata.oneatenfn;
      if (spicedata.oneatenfn !== undefined) {
        const oneatenfn_spice = spicedata.oneatenfn;
        if (oneatenfn !== undefined) {
          const oneatenfn_old = oneatenfn;
          oneatenfn = (inst, eater) => {
            oneatenfn_spice(inst, eater);
            oneatenfn_old(inst, eater);
          };
        } else {
          oneatenfn = oneatenfn_spice;
        }
      }
      // Lua 28, 30-45. Not ported: newdata.official, which only mods read; the floater is groundItems.ts's.
      const name = `${foodname}_${spicename}`;
      spicedfoods[name] = Object.freeze({
        ...fooddata,
        ...(foodname === 'wetgoop'
          ? { test: (_cooker, names) => present(names[spicename]), priority: -10 }
          : { test: (_cooker, names) => present(names[foodname]) && present(names[spicename]), priority: 100 }),
        cooktime: 0.12,
        stacksize: undefined,
        spice: spicenameupper,
        basename: foodname,
        name,
        cookbook_category: `spiced_${fooddata.cookbook_category}`,
        temperature,
        temperatureduration,
        nochill,
        oneatenfn,
      } satisfies PreparedFood);
    }
  }
  return spicedfoods;
}

/** Lua 82-85. */
export const spicedfoods: Readonly<Record<string, PreparedFood>> = {
  ...GenerateSpicedFoods(foods),
  ...GenerateSpicedFoods(warly_foods),
};

/** Every food prefabs/preparedfoods.lua makes a prefab of (Lua 170-180). */
export const PREPARED_FOODS: Readonly<Record<string, PreparedFood>> = { ...foods, ...warly_foods, ...spicedfoods };
