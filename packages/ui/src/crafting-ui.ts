import type { PlayerInstance } from '@dontstarve-web/prefab/player_common';
import { PlaySound } from '@dontstarve-web/prefab/sound';
import { AssetElement } from './assets';
import { INVENTORY_RECIPES } from './categories/shared';
import { categories, type Recipe, type RecipeIngredient } from './categories';
import { initializeCraftingControls, recipeIcon, skinIcon } from './crafting-controls';
import {
  CraftingMenuProfile,
  CraftingMenuPinBar,
  CraftingMenuWidget,
  type PinControl,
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

// recipes.lua PROTOTYPER_DEFS. Research machines also update the tab, without a station filter.
const RESEARCH_ICONS: Readonly<Record<string, string>> = {
  researchlab: 'station_science.tex',
  researchlab2: 'station_science.tex',
  researchlab3: 'station_arcane.tex',
  researchlab4: 'station_arcane.tex',
  bookstation: 'station_books.tex',
};

/** Every health ingredient the recipes take. */
const HEALTH_COSTS = Object.values(INVENTORY_RECIPES).flatMap(recipe => recipe.characterIngredients ?? []);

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
  private stopHealth?: () => void;
  /** How many of HEALTH_COSTS the owner's health covers; costs are nested, so the count tells which. */
  private payableHealthCosts?: number;
  private readonly selectedRecipeState = createSignal<Recipe | undefined>(undefined);
  private readonly selectedSkinIds = new Map<string, string>();
  private readonly profile = new CraftingMenuProfile();
  private pinbar?: CraftingMenuPinBar<Recipe>;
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
    this.stopHealth?.();
    this.owner = owner;
    this.stopHealth = owner?.ListenForEvent('healthdelta', () => this.refreshHealthIngredients());
    this.payableHealthCosts = undefined;
    this.refreshHealthIngredients();
  }

  onTechTreeChange(): void {
    this.widget?.Refresh(true);
    this.pinbar?.Refresh();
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
    this.pinbar?.Refresh();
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
    this.pinbar?.Refresh();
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
      </section>
    `;

    const listeners = new AbortController();
    this.collapseListeners = listeners;
    const panel = root.querySelector<HTMLElement>('.craft-panel')!;
    const setCollapsed = (collapsed: boolean) => {
      this.collapsed = collapsed;
      panel.classList.toggle('is-collapsed', collapsed);
      root.querySelectorAll<HTMLElement>('.craft-filter-panel, .craft-recipes-area, .craft-detail').forEach(section => {
        section.inert = collapsed;
        section.setAttribute('aria-hidden', String(collapsed));
      });
      if (collapsed) {
        this.widget?.OnCraftingMenuClose();
        pinbar.OnCraftingMenuClose();
        // craftingmenu_hud.lua 212
        this.profile.Save();
      } else {
        this.widget?.OnCraftingMenuOpen(true);
        pinbar.OnCraftingMenuOpen();
      }
    };

    const controls = initializeCraftingControls(root, {
      selectedRecipeState: this.selectedRecipeState,
      selectedSkinIds: this.selectedSkinIds,
      controlEffects: this.controlEffects,
      availableCount: ingredient => this.availableCount(ingredient),
      hasIngredient: ingredient => this.hasIngredient(ingredient),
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
    const pinbar = new CraftingMenuPinBar<Recipe>({
      profile: this.profile,
      is_left_aligned: true,
      IsCraftingOpen: () => !this.collapsed,
      OpenCrafting: () => setCollapsed(false),
      CloseCrafting: () => setCollapsed(true),
      GetRecipeState: name => this.widget?.GetRecipeState(name),
      // craftingmenu_hud.lua 230-238
      GetCurrentRecipeName: () => {
        const name = this.selectedRecipeState.get()?.id;
        return [name, name ? this.selectedSkinIds.get(name) : undefined];
      },
      PopulateRecipeDetailPanel: (recipe, skin) => {
        const same = this.selectedRecipeState.get() === recipe;
        if (skin === undefined) {
          this.selectedSkinIds.delete(recipe.id);
        } else {
          this.selectedSkinIds.set(recipe.id, skin);
        }
        this.widget?.PopulateRecipeDetailPanel(recipe);
        if (same) {
          controls.updateSkinSelection(recipe);
        }
      },
      DoRecipeClick: (recipe, skin) => this.DoRecipeClick(recipe, skin),
      GetPrototyperIcon: () => {
        const current = this.owner?.components.builder?.current_prototyper;
        if (current && 'prefab' in current && typeof current.prefab === 'string') {
          return PROTOTYPER_DEFS[current.prefab]?.icon_image ?? RESEARCH_ICONS[current.prefab] ?? 'station_none.tex';
        }
        return 'station_none.tex';
      },
      createRecipeIcon: (recipe, skin_name) => {
        const skin = recipe.skins.find(s => s.id === skin_name);
        return skin ? skinIcon(recipe, skin) : recipeIcon(recipe);
      },
      createIngredients: controls.createIngredients,
      PlaySound: (event, volume = 1) => PlaySound(`dontstarve/HUD/${event}`).setVolume(volume),
    });
    this.pinbar = pinbar;
    this.widget = new CraftingMenuWidget(panel, {
      filters: categories,
      getOwner: () => this.owner,
      getCurrentStation: () => this.getCurrentStation(),
      getRecipeMeta: recipe => this.GetRecipeMeta(recipe),
      createRecipeIcon: recipeIcon,
      getSelectedRecipe: () => this.selectedRecipeState.get(),
      populateRecipeDetailPanel: recipe => this.selectedRecipeState.set(recipe),
      doRecipeClick: recipe => this.emitCraftRequest(recipe.id, this.selectedSkinIds.get(recipe.id)),
      pinbar,
      profile: this.profile,
      closeCrafting: () => setCollapsed(true),
    });
    panel.append(pinbar.element);
    pinbar.Refresh();
    setCollapsed(this.collapsed);
    window.addEventListener(
      'blur',
      () => {
        for (const pin of pinbar.pin_slots) {
          pin.OnLoseFocus();
        }
      },
      { signal: listeners.signal },
    );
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
    if (builder && !builder.CanLearn(recipe.id)) {
      return { build_state: 'hide', can_build: false };
    }
    if (this.bufferedRecipeIds.has(recipe.id)) {
      return { build_state: 'buffered', can_build: true };
    }
    if (recipe.locked) {
      return { build_state: 'hint', can_build: false };
    }
    const can_build = recipe.ingredients.every(ingredient => this.hasIngredient(ingredient));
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
    this.pinbar?.dispose();
    this.pinbar = undefined;
    this.widget?.dispose();
    this.widget = undefined;
    this.collapseListeners?.abort();
    this.collapseListeners = undefined;
    this.disposeControls?.();
    this.disposeControls = undefined;
    this.controlEffects.splice(0).forEach(dispose => dispose());
    this.refreshMaterials = undefined;
  }

  private hasIngredient(ingredient: RecipeIngredient): boolean {
    const { characterIngredient } = ingredient;
    return characterIngredient
      ? this.owner?.components.builder?.HasCharacterIngredient(characterIngredient) === true
      : this.availableCount(ingredient) >= ingredient.required;
  }

  /** craftingmenu_hud.lua refreshes on healthdelta; here only when a health ingredient becomes payable or stops being so. */
  private refreshHealthIngredients(): void {
    const builder = this.owner?.components.builder;
    const payable = HEALTH_COSTS.filter(cost => builder?.HasCharacterIngredient(cost)).length;
    if (payable !== this.payableHealthCosts) {
      this.payableHealthCosts = payable;
      this.onTechTreeChange();
    }
  }

  private availableCount(ingredient: RecipeIngredient): number {
    return this.materialSummary?.[ingredient.id] ?? ingredient.available;
  }

  cancelPinInput(): void {
    this.pinbar?.RefreshControllers(false);
    for (const pin of this.pinbar?.pin_slots ?? []) {
      pin.OnLoseFocus();
    }
  }

  OnPinControl(control: PinControl, down: boolean): void {
    const pinbar = this.pinbar;
    if (!pinbar) {
      return;
    }
    pinbar.RefreshControllers(true);
    const active = this.shadowRoot?.activeElement;
    if (down && !this.collapsed && active instanceof HTMLButtonElement) {
      if (control === 'MENU_MISC_1' && active.matches('.craft-recipe')) {
        pinbar.PinSelectedRecipe();
        return;
      }
      const x = Number(control === 'INVENTORY_RIGHT') - Number(control === 'INVENTORY_LEFT');
      const y = Number(control === 'INVENTORY_UP') - Number(control === 'INVENTORY_DOWN');
      if ((x || y) && this.widget?.MoveFocus(active, x, y)) {
        return;
      }
      if (control === 'ACCEPT' && active.matches('.craft-recipe, .craft-category')) {
        active.click();
        return;
      }
    }
    pinbar.OnControl(control, down);
  }

  SelectPin(slot: number): void {
    this.pinbar?.SelectPin(slot);
  }

  // widgetutil.lua 54-108. The inventory publishes the paid buffer synchronously during a craft request.
  private DoRecipeClick(recipe: Recipe, skin?: string): boolean {
    if (this.owner?.hasTag('busy') || this.owner?.sg.hasStateTag('busy')) {
      return true;
    }
    if (this.isRecipeLocked(recipe)) {
      // Not ported (Lua 109-165): the local builder cannot recursively craft ingredients.
      // if CanCraftIngredient(owner, ing, tech_level) then builder:MakeRecipeFromMenu(recipe, skin) end
      return true;
    }
    this.emitCraftRequest(recipe.id, skin === recipe.id ? undefined : skin);
    return !this.isRecipeBuffered(recipe);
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
