import { createRecipe } from './shared';
import { filterRecipeIds } from './generated';
import type { CategoryConfig } from './types';

export type { CategoryConfig, Recipe, RecipeIngredient, RecipeSkin } from './types';

function category(
  filter: keyof typeof filterRecipeIds,
  name: string,
  icon: string,
  iconAtlas?: string,
): CategoryConfig {
  return {
    id: filter,
    name,
    icon,
    ...(iconAtlas ? { iconAtlas } : {}),
    recipes: filterRecipeIds[filter].map(recipeId => createRecipe(recipeId)),
  };
}

export const favoritesCategory: CategoryConfig = {
  id: 'FAVORITES',
  name: '收藏',
  icon: 'filter_favorites.tex',
  recipes: [],
};
export const craftingStationCategory = category('CRAFTING_STATION', '制作站', 'filter_none.tex');
export const specialEventCategory = category('SPECIAL_EVENT', '活动', 'filter_events.tex');

const recipeCategories = [
  { ...category('CHARACTER', '角色', 'avatar_mod.tex', 'images/crafting_menu_avatars.xml'), image_size: 80 },
  category('TOOLS', '工具', 'filter_tool.tex'),
  category('LIGHT', '光源', 'filter_fire.tex'),
  category('PROTOTYPERS', '科学', 'filter_science.tex'),
  category('REFINE', '精炼', 'filter_refine.tex'),
  category('WEAPONS', '武器', 'filter_weapon.tex'),
  category('ARMOUR', '护甲', 'filter_armour.tex'),
  category('CLOTHING', '服装', 'filter_warable.tex'),
  category('RESTORATION', '生存', 'filter_health.tex'),
  category('MAGIC', '魔法', 'filter_skull.tex'),
  category('DECOR', '装饰', 'filter_cosmetic.tex'),
  category('STRUCTURES', '建筑', 'filter_structure.tex'),
  category('CONTAINERS', '容器', 'filter_containers.tex'),
  category('COOKING', '烹饪', 'filter_cooking.tex'),
  category('GARDENING', '农业', 'filter_gardening.tex'),
  category('FISHING', '钓鱼', 'filter_fishing.tex'),
  category('SEAFARING', '航海', 'filter_sailing.tex'),
  category('RIDING', '骑行', 'filter_riding.tex'),
  category('WINTER', '冬季', 'filter_winter.tex'),
  category('SUMMER', '夏季', 'filter_summer.tex'),
  category('RAIN', '雨天', 'filter_rain.tex'),
] as const;

export const categories = [
  favoritesCategory,
  craftingStationCategory,
  specialEventCategory,
  { id: 'MODS', name: '模组', icon: 'filter_modded.tex', recipes: [] },
  ...recipeCategories,
  {
    id: 'EVERYTHING',
    name: '全部',
    icon: 'filter_none.tex',
    recipes: [
      ...new Map(recipeCategories.flatMap(({ recipes }) => recipes).map(recipe => [recipe.id, recipe])).values(),
    ],
  },
] as const;
