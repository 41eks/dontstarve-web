import type { Recipe, RecipeIngredient, RecipeSkin } from './categories';
import { createAtlasImage as atlasImage } from '@dontstarve-web/animation/atlasImage';
import { createEffect, type createSignal } from '@dontstarve-web/signals';
import { urlString } from './utils';

interface CraftingControlsOptions {
  selectedRecipeState: ReturnType<typeof createSignal<Recipe | undefined>>;
  selectedSkinIds: Map<string, string>;
  controlEffects: Array<() => void>;
  availableCount: (ingredient: RecipeIngredient) => number;
  isRecipeLocked: (recipe: Recipe) => boolean;
  isRecipeBuffered: (recipe: Recipe) => boolean;
  emitCraftRequest: (recipeId: string, skinId?: string) => void;
  isFavorite: (recipe: Recipe) => boolean;
  selectRecipe: (recipe: Recipe) => void;
  toggleFavorite: (recipe: Recipe) => void;
}

const baseUrl = import.meta.env.BASE_URL;
const assetBaseUrl = new URL(`${baseUrl}dst/data/ui/`, document.baseURI).href;

function placeholder(color: string, label: string, className = ''): HTMLSpanElement {
  const icon = document.createElement('span');
  icon.className = `craft-placeholder ${className}`.trim();
  icon.style.setProperty('--placeholder-color', color);
  icon.textContent = label.slice(0, 1);
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

export function recipeIcon(recipe: Recipe): HTMLElement {
  if (recipe.asset) {
    const icon = document.createElement('img');
    icon.className = 'craft-recipe-asset';
    icon.src = urlString`${assetBaseUrl}/${recipe.asset}`;
    icon.alt = '';
    return icon;
  }

  if (recipe.inventoryIcon) {
    const icon = atlasImage(
      'craft-recipe-asset',
      recipe.inventoryAtlas ?? 'images/inventoryimages.xml',
      recipe.inventoryIcon,
    );
    icon.addEventListener(
      'error',
      () => {
        icon.replaceWith(placeholder(recipe.color, recipe.name));
      },
      { once: true },
    );
    return icon;
  }

  return placeholder(recipe.color, recipe.name);
}

function skinIcon(recipe: Recipe, skin: RecipeSkin): HTMLElement {
  const icon = atlasImage(
    'craft-recipe-asset',
    skin.inventoryAtlas ?? 'images/inventoryimages.xml',
    skin.inventoryIcon,
  );
  icon.addEventListener(
    'error',
    () => {
      icon.replaceWith(recipeIcon(recipe));
    },
    { once: true },
  );
  return icon;
}

export function initializeCraftingControls(
  root: ShadowRoot,
  {
    selectedRecipeState,
    selectedSkinIds,
    controlEffects,
    availableCount,
    isRecipeLocked,
    isRecipeBuffered,
    emitCraftRequest,
    isFavorite,
    toggleFavorite,
    selectRecipe,
  }: CraftingControlsOptions,
) {
  const listeners = new AbortController();
  const quickbar = root.querySelector<HTMLElement>('.craft-quick-items')!;
  root.querySelectorAll('.craft-quick-page-arrow').forEach(arrow => {
    arrow.append(
      atlasImage('craft-quick-page-arrow-normal', 'images/crafting_menu.xml', 'page_arrow.tex'),
      atlasImage('craft-quick-page-arrow-highlight', 'images/crafting_menu.xml', 'page_arrow_hl.tex'),
    );
  });
  const title = root.querySelector<HTMLHeadingElement>('.craft-detail h2')!;
  const description = root.querySelector<HTMLParagraphElement>('.craft-copy p')!;
  const selectedIcon = root.querySelector<HTMLElement>('.craft-selected-icon')!;
  const selectedName = root.querySelector<HTMLElement>('.craft-preview strong')!;
  const previousSkinButton = root.querySelector<HTMLButtonElement>('.craft-arrow-left')!;
  const nextSkinButton = root.querySelector<HTMLButtonElement>('.craft-arrow-right')!;
  const materials = root.querySelector<HTMLElement>('.craft-materials')!;
  const buildButton = root.querySelector<HTMLButtonElement>('.craft-build')!;
  const favoriteButton = root.querySelector<HTMLButtonElement>('.craft-detail-favorite')!;
  favoriteButton.append(
    atlasImage('craft-detail-favorite-unchecked', 'images/crafting_menu.xml', 'favorite_unchecked.tex'),
    atlasImage('craft-detail-favorite-checked', 'images/crafting_menu.xml', 'favorite_checked.tex'),
  );
  let renderedIngredients: readonly RecipeIngredient[] = [];
  const refreshFavorite = () => {
    const recipe = selectedRecipeState.get();
    favoriteButton.disabled = !recipe;
    favoriteButton.setAttribute('aria-pressed', String(recipe !== undefined && isFavorite(recipe)));
  };
  favoriteButton.addEventListener(
    'click',
    () => {
      const recipe = selectedRecipeState.get();
      if (recipe) {
        toggleFavorite(recipe);
        refreshFavorite();
      }
    },
    { signal: listeners.signal },
  );

  const refreshMaterials = () => {
    renderedIngredients.forEach((ingredient, index) => {
      updateIngredient(materials.children[index] as HTMLSpanElement, ingredient);
    });
    refreshBuildButton();
  };
  const refreshBuildButton = () => {
    const recipe = selectedRecipeState.get();
    if (!recipe) {
      buildButton.disabled = true;
      buildButton.textContent = '暂无配方';
      return;
    }
    buildButton.disabled = isRecipeLocked(recipe);
    buildButton.textContent = isRecipeBuffered(recipe) ? '放置' : recipe.locked ? '尚未解锁' : '建造';
  };

  const updateSkinSelection = (recipe: Recipe) => {
    const selectedSkinId = selectedSkinIds.get(recipe.id);
    const skinIndex = recipe.skins.findIndex(({ id }) => id === selectedSkinId) + 1;
    if (skinIndex === 0 && selectedSkinId !== undefined) {
      selectedSkinIds.delete(recipe.id);
    }
    const skin = skinIndex === 0 ? undefined : recipe.skins[skinIndex - 1];
    selectedIcon.replaceChildren(skin ? skinIcon(recipe, skin) : recipeIcon(recipe));
    selectedName.textContent = skin?.name ?? '默认';
    const hasSkins = recipe.skins.length > 0;
    previousSkinButton.disabled = !hasSkins;
    nextSkinButton.disabled = !hasSkins;
    previousSkinButton.title = hasSkins ? '上一个皮肤' : '没有可用皮肤';
    nextSkinButton.title = hasSkins ? '下一个皮肤' : '没有可用皮肤';
  };

  const changeSkin = (offset: number) => {
    const recipe = selectedRecipeState.get();
    if (!recipe || recipe.skins.length === 0) {
      return;
    }
    const selectedSkinId = selectedSkinIds.get(recipe.id);
    const currentIndex =
      selectedSkinId === undefined ? 0 : recipe.skins.findIndex(({ id }) => id === selectedSkinId) + 1;
    const optionCount = recipe.skins.length + 1;
    const nextIndex = (currentIndex + offset + optionCount) % optionCount;
    if (nextIndex === 0) {
      selectedSkinIds.delete(recipe.id);
    } else {
      selectedSkinIds.set(recipe.id, recipe.skins[nextIndex - 1].id);
    }
    updateSkinSelection(recipe);
  };

  // The pin bar is a separate HUD widget. Keep its existing item preview until it is ported.
  const updateQuickbar = (recipes: readonly Recipe[]) => {
    const quickGroup = document.createElement('div');
    quickGroup.className = 'craft-quick-category';
    for (const recipe of recipes.slice(0, 10)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'craft-quick-item';
      button.setAttribute('aria-label', recipe.name);
      button.dataset.label = recipe.name;
      button.append(
        atlasImage('craft-quick-item-bg', 'images/crafting_menu.xml', 'pinslot_bg.tex'),
        recipeIcon(recipe),
      );
      button.onclick = () => selectRecipe(recipe);
      quickGroup.append(button);
    }
    quickbar.replaceChildren(quickGroup);
  };

  controlEffects.push(
    createEffect(() => {
      const recipe = selectedRecipeState.get();
      renderedIngredients = recipe?.ingredients ?? [];
      refreshFavorite();
      if (!recipe) {
        title.textContent = '暂无配方';
        description.textContent = '';
        selectedIcon.replaceChildren();
        selectedName.textContent = '';
        previousSkinButton.disabled = true;
        nextSkinButton.disabled = true;
        materials.replaceChildren();
        return;
      }
      title.textContent = recipe.name;
      description.textContent = recipe.description;
      updateSkinSelection(recipe);
      materials.replaceChildren(...recipe.ingredients.map(ingredient));
    }),
  );

  previousSkinButton.addEventListener('click', () => changeSkin(-1), { signal: listeners.signal });
  nextSkinButton.addEventListener('click', () => changeSkin(1), { signal: listeners.signal });
  buildButton.addEventListener(
    'click',
    () => {
      const recipe = selectedRecipeState.get();
      // craftingmenu_details.lua's build button only asks: the builder decides whether to buffer or start BUILD.
      if (!recipe || isRecipeLocked(recipe)) {
        return;
      }
      emitCraftRequest(recipe.id, selectedSkinIds.get(recipe.id));
    },
    { signal: listeners.signal },
  );
  controlEffects.push(createEffect(refreshBuildButton));

  function ingredient(ingredient: RecipeIngredient): HTMLSpanElement {
    const item = document.createElement('span');

    if (ingredient.inventoryIcon) {
      item.append(
        atlasImage(
          'craft-material-asset',
          ingredient.inventoryAtlas ?? 'images/inventoryimages.xml',
          ingredient.inventoryIcon,
        ),
      );
    } else {
      item.append(placeholder(ingredient.color, ingredient.name, 'craft-placeholder-material'));
    }

    const count = document.createElement('span');
    count.className = 'craft-material-count';
    item.append(count);
    updateIngredient(item, ingredient);
    return item;
  }

  function updateIngredient(item: HTMLSpanElement, ingredient: RecipeIngredient): void {
    const available = availableCount(ingredient);
    item.className = `craft-material ${available >= ingredient.required ? 'has-materials' : 'missing-materials'}`;
    const required = ingredient.requiredLabel ?? String(ingredient.required);
    item.setAttribute('aria-label', `${ingredient.name} ${available}/${required}`);
    item.querySelector('.craft-material-count')!.textContent =
      ingredient.requiredLabel ?? `${available}/${ingredient.required}`;
  }

  return {
    refreshMaterials,
    updateQuickbar,
    dispose: () => {
      listeners.abort();
    },
  };
}
