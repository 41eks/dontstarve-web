import type { PlayerInstance } from '@dontstarve-web/prefab/player_common';
import { AssetElement } from './assets';
import { categories, type Recipe, type RecipeIngredient } from './categories';
import { initializeCraftingControls, recipeIcon } from './crafting-controls';
import {
  CraftingMenuProfile,
  CraftingMenuWidget,
  type RecipeMeta,
  type CraftingStation,
  widgetStyles,
} from '@dontstarve-web/widget';
import { proportionalHudScale } from './hud-scale';
import styles from './styles/crafting-ui.css?inline';
import type { InventoryMaterialSummary } from '@dontstarve-web/inventory';
import { createSignal } from '@dontstarve-web/signals';

// recipes.lua PROTOTYPER_DEFS for the ported is_crafting_station prefabs.
const celestial = { filter_text: '天体', icon_image: 'station_celestial.tex' };
const PROTOTYPER_DEFS: Readonly<Record<string, Pick<CraftingStation, 'filter_text' | 'icon_image'>>> = {
  moon_altar: celestial,
  moon_altar_cosmic: celestial,
  moon_altar_astral: celestial,
  sculptingtable: { filter_text: '雕像', icon_image: 'station_sculpt.tex' },
  shadow_forge: { filter_text: '暗影术', icon_image: 'station_shadow_forge.tex' },
};

export interface CraftRequestDetail {
  recipeId: string;
  skinId?: string;
}

let resolveCraftingUiReady: () => void;
/** Resolves after the first mounted crafting menu creates all groups, buttons and initial effects. */
export const craftingUiReady: Promise<void> = new Promise(resolve => {
  resolveCraftingUiReady = resolve;
});

export class DstCraftingUiElement extends AssetElement {
  private owner?: PlayerInstance;
  private bufferedRecipeIds = new Set<string>();
  private collapsed = true;
  private materialSummary?: InventoryMaterialSummary;
  private readonly selectedRecipeState = createSignal<Recipe | undefined>(undefined);
  private readonly selectedSkinIds = new Map<string, string>();
  private readonly profile = new CraftingMenuProfile();
  private widget?: CraftingMenuWidget<Recipe>;
  private readonly controlEffects: Array<() => void> = [];
  private collapseListeners?: AbortController;
  private disposeControls?: () => void;
  private refreshMaterials?: () => void;

  constructor() {
    super();
    this.profile.Load();
    this.attachShadow({ mode: 'open' });
  }

  setOwner(owner: PlayerInstance | undefined): void {
    this.owner = owner;
    this.onTechTreeChange();
  }

  onTechTreeChange(): void {
    this.widget?.Refresh(true);
    this.refreshMaterials?.();
  }

  private getCurrentStation(): CraftingStation | undefined {
    const station = this.owner?.components.builder?.current_prototyper;
    if (station && 'prefab' in station && typeof station.prefab === 'string') {
      const def = PROTOTYPER_DEFS[station.prefab];
      if (def) {
        return { ...def, icon_atlas: 'images/crafting_menu_icons.xml', hasTag: tag => station.hasTag(tag) };
      }
    }
    return undefined;
  }

  setMaterialSummary(summary: InventoryMaterialSummary): void {
    const next = { ...summary };
    const previous = this.materialSummary;
    if (
      previous &&
      Object.keys(previous).length === Object.keys(next).length &&
      Object.entries(next).every(([itemId, count]) => previous[itemId] === count)
    ) {
      return;
    }
    this.materialSummary = next;
    this.widget?.Refresh();
    if (this.isConnected) {
      this.refreshMaterials?.();
    }
  }

  setBufferedRecipes(recipeIds: Iterable<string>): void {
    const next = new Set(recipeIds);
    if (
      next.size === this.bufferedRecipeIds.size &&
      [...next].every(recipeId => this.bufferedRecipeIds.has(recipeId))
    ) {
      return;
    }
    this.bufferedRecipeIds = next;
    this.widget?.Refresh();
    this.refreshMaterials?.();
  }

  disconnectedCallback(): void {
    this.disposeEffects();
  }

  protected render(): void {
    this.disposeEffects();
    const root = this.shadowRoot!;
    root.innerHTML = `
      <style>${styles}${widgetStyles}</style>
      <section class="craft-panel" aria-label="制作菜单">
        <div class="craft-scroll-marker" aria-hidden="true"></div>
        <article class="craft-detail" aria-live="polite">
          <div class="craft-copy">
            <div class="craft-detail-heading"><button class="craft-detail-favorite" type="button" aria-label="收藏配方"></button><h2></h2></div>
            <p></p>
          </div>
          <div class="craft-preview">
            <button class="craft-arrow craft-arrow-left" type="button" aria-label="上一个皮肤"><img src="${this.asset('crafting/crafting_inventory_arrow_l_idle.tex.png')}" alt="" /></button>
            <div class="craft-selected-icon"></div>
            <button class="craft-arrow craft-arrow-right" type="button" aria-label="下一个皮肤"><img src="${this.asset('crafting/crafting_inventory_arrow_r_idle.tex.png')}" alt="" /></button>
            <strong></strong>
          </div>
          <div class="craft-materials"></div>
          <button class="craft-build" type="button">建造</button>
        </article>
        <aside class="craft-quickbar" aria-label="快捷制作">
          <button class="craft-quick-toggle" type="button" aria-label="展开制作菜单">
            <img class="craft-quick-tab-background" src="${this.asset('crafting/crafting_tab.tex.png')}" alt="" />
            <img class="craft-quick-tab-mark" src="${this.asset('crafting/station_none.tex.png')}" alt="" />
          </button>
          <div class="craft-quick-page" aria-label="配方页码">
            <button class="craft-quick-page-arrow craft-quick-page-arrow-left" type="button" aria-label="上一页"></button>
            <b>1</b>
            <button class="craft-quick-page-arrow" type="button" aria-label="下一页"></button>
          </div>
          <div class="craft-quick-items"></div>
        </aside>
      </section>
    `;

    const listeners = new AbortController();
    this.collapseListeners = listeners;
    const panel = root.querySelector<HTMLElement>('.craft-panel')!;
    const quickToggle = root.querySelector<HTMLButtonElement>('.craft-quick-toggle')!;
    const setCollapsed = (collapsed: boolean) => {
      this.collapsed = collapsed;
      panel.classList.toggle('is-collapsed', collapsed);
      root.querySelectorAll<HTMLElement>('.craft-filter-panel, .craft-recipes-area, .craft-detail').forEach(section => {
        section.inert = collapsed;
        section.setAttribute('aria-hidden', String(collapsed));
      });
      if (collapsed) {
        this.widget?.OnCraftingMenuClose();
        // craftingmenu_hud.lua 212
        this.profile.Save();
      } else {
        this.widget?.OnCraftingMenuOpen(true);
      }
      quickToggle.setAttribute('aria-expanded', String(!collapsed));
      quickToggle.setAttribute('aria-label', collapsed ? '展开制作菜单' : '收起制作菜单');
    };
    quickToggle.addEventListener('click', () => setCollapsed(!this.collapsed), { signal: listeners.signal });

    const controls = initializeCraftingControls(root, {
      selectedRecipeState: this.selectedRecipeState,
      selectedSkinIds: this.selectedSkinIds,
      controlEffects: this.controlEffects,
      selectRecipe: recipe => this.widget?.PopulateRecipeDetailPanel(recipe),
      availableCount: ingredient => this.availableCount(ingredient),
      isRecipeLocked: recipe => this.isRecipeLocked(recipe),
      isRecipeBuffered: recipe => this.isRecipeBuffered(recipe),
      emitCraftRequest: (recipeId, skinId) => this.emitCraftRequest(recipeId, skinId),
      isFavorite: recipe => this.profile.IsFavorite(recipe.id),
      toggleFavorite: recipe => {
        if (this.profile.IsFavorite(recipe.id)) {
          this.profile.RemoveFavorite(recipe.id);
        } else {
          this.profile.AddFavorite(recipe.id);
        }
        this.widget?.OnFavoriteChanged(recipe.id, this.profile.IsFavorite(recipe.id));
      },
    });
    this.refreshMaterials = controls.refreshMaterials;
    this.disposeControls = controls.dispose;
    this.widget = new CraftingMenuWidget(panel, {
      filters: categories,
      getOwner: () => this.owner,
      getCurrentStation: () => this.getCurrentStation(),
      getRecipeMeta: recipe => this.GetRecipeMeta(recipe),
      createRecipeIcon: recipeIcon,
      getSelectedRecipe: () => this.selectedRecipeState.get(),
      populateRecipeDetailPanel: recipe => this.selectedRecipeState.set(recipe),
      doRecipeClick: recipe => this.emitCraftRequest(recipe.id, this.selectedSkinIds.get(recipe.id)),
      onFilterChanged: controls.updateQuickbar,
      profile: this.profile,
      closeCrafting: () => setCollapsed(true),
    });
    setCollapsed(this.collapsed);
    // controls.lua left_root: SCALEMODE_PROPORTIONAL, anchored left-middle.
    const applyScale = () => {
      const scale = proportionalHudScale(window.innerWidth, window.innerHeight);
      panel.style.setProperty('--craft-hud-scale', String(scale));
      this.widget?.setScale(scale);
    };
    window.addEventListener('resize', applyScale, { signal: listeners.signal });
    applyScale();
    resolveCraftingUiReady();
  }

  /** CraftingMenuHUD metadata from the application's current inventory/buffer snapshot. */
  private GetRecipeMeta(recipe: Recipe): RecipeMeta {
    // craftingmenu_hud.lua 313-322. Builder.CanLearn owns character restrictions.
    const builder = this.owner?.components.builder;
    if (builder && !builder.CanLearn(recipe)) {
      return { build_state: 'hide', can_build: false };
    }
    if (this.bufferedRecipeIds.has(recipe.id)) {
      return { build_state: 'buffered', can_build: true };
    }
    if (recipe.locked) {
      return { build_state: 'hint', can_build: false };
    }
    const can_build = recipe.ingredients.every(ingredient => this.availableCount(ingredient) >= ingredient.required);
    return { build_state: can_build ? 'has_ingredients' : 'no_ingredients', can_build };
  }

  private isRecipeLocked(recipe: Recipe): boolean {
    return !this.GetRecipeMeta(recipe).can_build;
  }

  private isRecipeBuffered(recipe: Recipe): boolean {
    return this.bufferedRecipeIds.has(recipe.id);
  }

  private disposeEffects(): void {
    this.profile.Save();
    this.widget?.dispose();
    this.widget = undefined;
    this.collapseListeners?.abort();
    this.collapseListeners = undefined;
    this.disposeControls?.();
    this.disposeControls = undefined;
    this.controlEffects.splice(0).forEach(dispose => dispose());
    this.refreshMaterials = undefined;
  }

  private availableCount(ingredient: RecipeIngredient): number {
    return this.materialSummary?.[ingredient.id] ?? ingredient.available;
  }

  private emitCraftRequest(recipeId: string, skinId?: string): void {
    this.dispatchEvent(
      new CustomEvent<CraftRequestDetail>('game:craft-request', {
        bubbles: true,
        composed: true,
        detail: { recipeId, ...(skinId === undefined ? {} : { skinId }) },
      }),
    );
  }
}
