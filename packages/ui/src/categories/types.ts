import type { CharacterIngredient } from '@dontstarve-web/inventory';

export interface RecipeIngredient {
  id: string;
  name: string;
  color: string;
  available: number;
  required: number;
  requiredLabel?: string;
  /** The builder pays it itself; builder.lua HasCharacterIngredient answers for it. */
  characterIngredient?: CharacterIngredient;
  inventoryAtlas?: string;
  inventoryIcon?: string;
}

export interface RecipeSkin {
  id: string;
  name: string;
  inventoryAtlas?: string;
  inventoryIcon: string;
}

export interface Recipe {
  id: string;
  product?: string;
  station_tag?: string;
  force_hint?: boolean;
  builderTag?: string;
  name: string;
  description: string;
  color: string;
  asset?: string;
  inventoryAtlas?: string;
  inventoryIcon?: string;
  ingredients: readonly RecipeIngredient[];
  skins: readonly RecipeSkin[];
  locked?: boolean;
}

export interface CategoryConfig {
  id: string;
  name: string;
  icon: string;
  iconAtlas?: string;
  image_size?: number;
  recipes: readonly Recipe[];
}
