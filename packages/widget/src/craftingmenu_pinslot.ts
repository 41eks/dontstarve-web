import { Widget } from './widget';
import { Image } from './image';
import { slotAppearance, type CraftingRecipe, type RecipeData } from './craftingmenu_widget';
import type { CraftingMenuProfile, PinnedRecipe } from './craftingmenuprofile';

const atlas = 'images/crafting_menu.xml';

export interface PinRecipe extends CraftingRecipe {
  readonly skins: readonly { readonly id: string }[];
}

export interface CraftingPinHUD<R extends PinRecipe> {
  readonly profile: CraftingMenuProfile;
  readonly is_left_aligned: boolean;
  IsCraftingOpen(): boolean;
  OpenCrafting(): void;
  CloseCrafting(): void;
  GetRecipeState(name: string | undefined): RecipeData<R> | undefined;
  GetCurrentRecipeName(): readonly [string | undefined, string | undefined];
  PopulateRecipeDetailPanel(recipe: R, skin_name?: string): void;
  DoRecipeClick(recipe: R, skin_name?: string): boolean;
  GetPrototyperIcon(): string;
  createRecipeIcon(recipe: R, skin_name?: string): HTMLElement;
  createIngredients(recipe: R): HTMLElement[];
  PlaySound(event: 'click_move' | 'click_negative' | 'recipe_ready' | 'research_available', volume?: number): void;
}

// skinsutils.lua 1563-1613. The HUD's skin list is in selectable order. Undefined is the default item.
function GetNextOwnedSkin(skins: PinRecipe['skins'], cur_skin?: string) {
  const found = skins.findIndex(s => s.id === cur_skin);
  return skins[found + 1]?.id;
}

function GetPrevOwnedSkin(skins: PinRecipe['skins'], cur_skin?: string) {
  const found = skins.findLastIndex(s => s.id === cur_skin);
  return skins[(found === -1 ? skins.length : found) - 1]?.id;
}

/** widgets/redux/craftingmenu_pinslot.lua */
export class PinSlot<R extends PinRecipe> extends Widget {
  readonly slot_num: number;
  readonly craft_button: HTMLButtonElement;
  readonly unpin_button: HTMLButtonElement;
  private readonly craftingmenu: CraftingPinHUD<R>;
  private readonly bg: Image;
  private readonly item_img: HTMLElement;
  private readonly fg: Image;
  private readonly fgcount: HTMLElement;
  private readonly recipe_popup: Widget;
  private readonly listeners = new AbortController();
  private last_recipe_click?: number;
  private recipe_held = false;
  private repeat?: number;
  private pressed = false;
  private hovering = false;
  private focus = false;
  private controller = false;
  private readonly unpin_controllerhint = document.createElement('span');
  private iconRecipe?: R;
  private iconSkin?: string;
  private readonly base_scale = 0.6;

  // Lua 15-47. Pins use one-based, stable slot numbers. The profile owns the recipe and skin.
  constructor(craftingmenu: CraftingPinHUD<R>, slot_num: number) {
    super('PinSlot', document.createElement('div'));
    this.craftingmenu = craftingmenu;
    this.slot_num = slot_num;
    this.element.className = 'craft-pin-slot';
    this.SetScale(this.base_scale);
    const signal = this.listeners.signal;
    const craft = this.AddChild(new Widget('craft_button', document.createElement('button')));
    this.craft_button = craft.element;
    craft.element.type = 'button';
    craft.element.className = 'craft-quick-item';
    craft.SetPosition(craftingmenu.is_left_aligned ? -5 : 5, 0);
    this.bg = craft.AddChild(new Image(atlas, 'pinslot_bg.tex', 'craft-pin-bg'));

    // Lua 48-61 and button.lua 97-100
    craft.element.addEventListener(
      'pointerdown',
      event => {
        if (event.button !== 0) {
          return;
        }
        this.onDown();
      },
      { signal },
    );
    craft.element.addEventListener('pointerup', () => this.stopRepeat(), { signal });
    craft.element.addEventListener('pointercancel', () => this.cancelPress(), { signal });
    craft.element.addEventListener('pointerleave', () => this.cancelPress(), { signal });
    craft.element.addEventListener(
      'click',
      event => {
        if (event.detail && !this.pressed) {
          return;
        }
        craftingmenu.PlaySound('click_move');
        this.OnClick();
        this.cancelPress();
      },
      { signal },
    );
    // Lua 205-228. The wheel over a recipe changes its pinned skin, even with the menu closed.
    craft.element.addEventListener(
      'wheel',
      event => {
        if (event.deltaY && this.HasRecipe()) {
          event.preventDefault();
          event.stopPropagation();
          this.ChangeSkin(event.deltaY < 0 ? -1 : 1);
        }
      },
      { signal, passive: false },
    );

    // Lua 233-253. Use a separate hit target so unpin cannot bubble into a build.
    const unpin = this.AddChild(new Widget('unpin_button', document.createElement('button')));
    this.unpin_button = unpin.element;
    unpin.element.className = 'craft-pin-unpin';
    unpin.element.type = 'button';
    unpin.SetPosition(craftingmenu.is_left_aligned ? 71 : -71, 0);
    unpin.AddChild(new Image(atlas, 'pinslot_unpin_backing.tex', 'craft-pin-unpin-bg')).SetPosition(-4, 0);
    unpin.AddChild(new Image(atlas, 'pinslot_unpin_button.tex', 'craft-pin-unpin-icon')).SetPosition(0, 0);
    unpin.Hide();
    this.unpin_controllerhint.className = 'craft-pin-control';
    this.unpin_controllerhint.hidden = true;
    this.element.append(this.unpin_controllerhint);
    unpin.element.addEventListener(
      'click',
      () => {
        if (craftingmenu.IsCraftingOpen() && this.HasRecipe()) {
          craftingmenu.PlaySound('click_move');
          this.SetRecipe();
          this.craft_button.focus({ preventScroll: true });
        }
      },
      { signal },
    );

    // Lua 256-270
    this.recipe_popup = this.AddChild(new Widget('RecipePopupRoot', document.createElement('div')));
    this.recipe_popup.element.className = 'craft-pin-popup';
    this.recipe_popup.Hide();
    this.recipe_popup.MoveToBack();
    this.item_img = document.createElement('span');
    this.item_img.className = 'craft-pin-item';
    craft.element.append(this.item_img);
    this.fg = craft.AddChild(new Image(atlas, 'pinslot_fg_lock.tex', 'craft-pin-fg'));
    this.fg.SetScale(0.92);
    this.fg.Hide();
    this.fgcount = document.createElement('span');
    this.fgcount.className = 'craft-pin-count';
    craft.element.append(this.fgcount);
    this.fgcount.hidden = true;
    this.Hide();
    this.element.addEventListener(
      'pointerenter',
      () => {
        this.hovering = true;
        this.OnGainFocus();
      },
      { signal },
    );
    this.element.addEventListener(
      'pointerleave',
      () => {
        this.hovering = false;
        this.OnLoseFocus();
      },
      { signal },
    );
    this.element.addEventListener(
      'focusin',
      () => {
        if (!this.hovering) {
          this.OnGainFocus();
        }
      },
      { signal },
    );
    this.element.addEventListener(
      'focusout',
      event => {
        if (!this.hovering && !this.element.contains(event.relatedTarget as Node | null)) {
          this.OnLoseFocus();
        }
      },
      { signal },
    );
  }

  private get pin(): Readonly<PinnedRecipe> | undefined {
    return this.craftingmenu.profile.GetPinnedRecipes().get(this.slot_num);
  }

  private onDown(): void {
    this.pressed = true;
    if (this.last_recipe_click !== undefined && performance.now() - this.last_recipe_click < 1000) {
      this.last_recipe_click = undefined;
      this.repeat = requestAnimationFrame(() => this.OnUpdate());
    }
  }

  // ImageButton:OnControl 180-218, PinSlot 523-525
  OnControl(down: boolean): void {
    if (down) {
      this.onDown();
    } else if (this.pressed) {
      this.stopRepeat();
      this.craftingmenu.PlaySound('click_move');
      this.OnClick();
      this.cancelPress();
    }
  }

  private SelectRecipe(): void {
    const data = this.craftingmenu.GetRecipeState(this.pin?.recipe_name);
    if (data) {
      this.craftingmenu.PopulateRecipeDetailPanel(data.recipe, this.pin?.skin_name);
    }
  }

  private stopRepeat(): void {
    if (this.repeat !== undefined) {
      cancelAnimationFrame(this.repeat);
      this.repeat = undefined;
    }
  }

  cancelPress(): void {
    this.stopRepeat();
    this.recipe_held = false;
    this.pressed = false;
  }

  // Lua 48-55, 528-535. Cancellation never crafts a newly bound slot.
  private OnUpdate(): void {
    this.repeat = undefined;
    const pin = this.pin;
    if (!this.pressed || !pin) {
      return;
    }
    const data = this.craftingmenu.GetRecipeState(pin.recipe_name);
    if (data) {
      this.recipe_held = true;
      const stay_open = this.craftingmenu.DoRecipeClick(data.recipe, pin.skin_name);
      if (stay_open && this.pressed) {
        this.repeat = requestAnimationFrame(() => this.OnUpdate());
      }
    }
  }

  // Lua 62-140
  OnClick(): void {
    const hud = this.craftingmenu;
    const pin = this.pin;
    const data = hud.GetRecipeState(pin?.recipe_name);
    if (data?.meta.hide_due_to_missing_skin) {
      this.SetRecipe();
      if (!hud.IsCraftingOpen()) {
        this.OnCraftingMenuClose();
      }
      return;
    }
    if (hud.IsCraftingOpen()) {
      const [recipe_name, skin_name] = hud.GetCurrentRecipeName();
      if (pin) {
        if (recipe_name !== pin.recipe_name || skin_name !== pin.skin_name) {
          if (data) {
            hud.PopulateRecipeDetailPanel(data.recipe, pin.skin_name);
            this.last_recipe_click = performance.now();
          }
          this.recipe_held = false;
          return;
        }
      } else {
        if (recipe_name !== undefined) {
          this.SetRecipe(recipe_name, skin_name);
        }
        return;
      }
    }
    if (data && pin) {
      if (!this.recipe_held) {
        const already_buffered = data.meta.build_state === 'buffered';
        const stay_open = hud.DoRecipeClick(data.recipe, pin.skin_name);
        if (!stay_open) {
          // playerprofile.lua 995-1001 defaults buffered placement auto-close to true.
          if (hud.IsCraftingOpen()) {
            hud.CloseCrafting();
          }
        }
        // Not ported (Lua 126-128): this client has no server RPC.
        // SendRPCToServer(RPC.CannotBuild, error_msg)
        if (stay_open && !already_buffered) {
          this.last_recipe_click = performance.now();
        }
      }
      this.recipe_held = false;
    }
  }

  // Lua 150-228
  TogglePin(): void {
    if (this.craftingmenu.IsCraftingOpen()) {
      const [recipe, skin] = this.craftingmenu.GetCurrentRecipeName();
      if (this.HasRecipe() || recipe !== undefined) {
        this.SetRecipe(this.HasRecipe() ? undefined : recipe, skin);
        this.craftingmenu.PlaySound('click_move');
      }
    }
  }

  ChangeSkin(direction: -1 | 1, controller = false): void {
    const pin = this.pin;
    if (!pin) {
      return;
    }
    // Lua 172-199. The active recipe cycles from the detail spinner, which can differ from the pin.
    const [name, selected] = this.craftingmenu.GetCurrentRecipeName();
    const updateDetails = controller && name === pin.recipe_name;
    const current = updateDetails ? selected : pin.skin_name;
    const new_skin = direction < 0 ? this.GetPrevSkin(current) : this.GetNextSkin(current);
    if (new_skin !== current) {
      this.SetRecipe(pin.recipe_name, new_skin);
      if (updateDetails) {
        const data = this.craftingmenu.GetRecipeState(pin.recipe_name);
        if (data) {
          this.craftingmenu.PopulateRecipeDetailPanel(data.recipe, new_skin);
        }
      }
      this.craftingmenu.PlaySound('click_move');
    } else {
      this.craftingmenu.PlaySound('click_negative', 0.1);
    }
  }

  // Lua 273-287
  GetPrevSkin(cur_skin?: string): string | undefined {
    return GetPrevOwnedSkin(this.craftingmenu.GetRecipeState(this.pin?.recipe_name)?.recipe.skins ?? [], cur_skin);
  }

  GetNextSkin(cur_skin?: string): string | undefined {
    return GetNextOwnedSkin(this.craftingmenu.GetRecipeState(this.pin?.recipe_name)?.recipe.skins ?? [], cur_skin);
  }

  HasSkins(): boolean {
    return this.HasRecipe() && this.GetNextSkin(this.pin?.skin_name) !== this.pin?.skin_name;
  }

  // Lua 299-354, ThreeSlice:ManualFlow (117-178), craftingmenu_ingredients.lua 59-77.
  private ShowPopup(recipe: R): void {
    const ingredients = this.craftingmenu.createIngredients(recipe);
    const max_ingredients_wide = 5;
    const count = Math.min(max_ingredients_wide, ingredients.length);
    const popup = this.recipe_popup;
    popup.element.replaceChildren();
    const end = popup.AddChild(new Image(atlas, 'popup_end.tex', 'craft-popup-end'));
    end.ScaleToSize(-16, 68);
    for (let i = 0; i < count; i++) {
      popup.AddChild(new Image(atlas, 'popup_short.tex', 'craft-popup-fill'));
    }
    popup.AddChild(new Image(atlas, 'popup_end.tex', 'craft-popup-end'));
    const row = document.createElement('div');
    row.className = 'craft-popup-ingredients';
    const scale = Math.min(1, max_ingredients_wide / ingredients.length);
    row.style.scale = String(scale);
    row.style.setProperty('--quantity-scale', String(Math.max(1, 1 / (scale * 1.125)) * 1.1));
    row.append(...ingredients);
    popup.element.append(row);
    if (this.controller) {
      const hint = document.createElement('span');
      hint.className = 'craft-pin-openhint';
      hint.textContent = '↓';
      popup.element.append(hint);
    }
    const popupScale = 1.2 / this.base_scale;
    const x = (56 * count) / 2 + 16 / 2;
    const popup_x = x * popupScale + 34 / this.base_scale;
    popup.SetScale(popupScale);
    popup.SetPosition(this.craftingmenu.is_left_aligned ? popup_x : -popup_x, 0);
    popup.Show();
  }

  // Lua 334-341
  private HidePopup(): void {
    this.recipe_popup.element.replaceChildren();
    this.recipe_popup.Hide();
  }

  // Lua 356-368
  HasRecipe(): boolean {
    return this.pin !== undefined;
  }

  SetRecipe(recipe_name?: string, skin_name?: string): void {
    this.cancelPress();
    this.last_recipe_click = undefined;
    this.craftingmenu.profile.SetPinnedRecipe(this.slot_num, recipe_name, skin_name);
    this.Refresh();
    this.OnGainFocus();
  }

  // Lua 370-386
  OnPageChanged(data: Readonly<PinnedRecipe> | undefined): void {
    this.cancelPress();
    this.last_recipe_click = undefined;
    if (data || this.craftingmenu.IsCraftingOpen()) {
      this.Show();
    } else {
      this.Hide();
      this.OnLoseFocus();
    }
    this.Refresh();
    if (this.focus) {
      this.OnGainFocus();
    }
  }

  // Lua 390-479
  Refresh(): void {
    const pin = this.pin;
    const data = this.craftingmenu.GetRecipeState(pin?.recipe_name);
    if (data && pin) {
      const { recipe, meta } = data;
      if (!this.recipe_popup.element.hidden) {
        this.ShowPopup(recipe);
      }
      const { bg, fg, tint, count } = slotAppearance(meta, 'pinslot');
      this.bg.SetTexture(atlas, bg);
      if (fg) {
        this.fg.SetTexture(atlas, fg);
      }
      this.fg.element.hidden = !fg;
      this.fgcount.hidden = count === undefined;
      this.fgcount.textContent = count === undefined ? '' : String(count);
      if (this.iconRecipe !== recipe || this.iconSkin !== pin.skin_name) {
        this.item_img.replaceChildren(this.craftingmenu.createRecipeIcon(recipe, pin.skin_name));
        this.iconRecipe = recipe;
        this.iconSkin = pin.skin_name;
      }
      this.item_img.style.filter = 'brightness(' + tint + ')';
      this.craft_button.setAttribute('aria-label', recipe.name);
      this.unpin_button.setAttribute('aria-label', '取消固定' + recipe.name);
      this.Show();
    } else {
      this.bg.SetTexture(atlas, 'pinslot_bg_missing_mats.tex');
      this.fg.Hide();
      this.fgcount.hidden = true;
      this.iconRecipe = undefined;
      this.iconSkin = undefined;
      this.item_img.style.filter = '';
      this.item_img.replaceChildren(new Image(atlas, 'pinslot_fg_pin.tex', 'craft-pin-empty').element);
      this.craft_button.setAttribute('aria-label', '固定当前配方到第' + this.slot_num + '格');
      this.unpin_button.setAttribute('aria-label', '取消固定');
    }
  }

  // Lua 481-521
  OnGainFocus(): void {
    if (!this.focus) {
      this.last_recipe_click = undefined;
    }
    this.focus = true;
    if (this.craftingmenu.IsCraftingOpen()) {
      this.RefreshControllers(this.controller);
    } else {
      this.ShowRecipe();
    }
  }

  OnLoseFocus(): void {
    this.focus = false;
    this.cancelPress();
    this.unpin_button.hidden = true;
    this.unpin_controllerhint.hidden = true;
    this.HideRecipe();
  }

  // Lua 537-582
  RefreshControllers(controller_mode: boolean): void {
    this.controller = controller_mode;
    const open = this.craftingmenu.IsCraftingOpen();
    this.unpin_button.hidden = controller_mode || !open || !this.focus || !this.HasRecipe();
    this.unpin_controllerhint.textContent = this.HasRecipe() ? 'X 取消固定' : 'X 固定';
    this.unpin_controllerhint.hidden = !controller_mode || !open || !this.focus;
    if (!open && this.focus) {
      this.ShowRecipe();
    }
  }

  // Lua 584-604
  OnCraftingMenuOpen(): void {
    this.cancelPress();
    this.HideRecipe();
    this.Show();
    if (this.focus) {
      this.OnGainFocus();
      if (this.controller && this.HasRecipe()) {
        this.SelectRecipe();
      }
    }
  }

  OnCraftingMenuClose(): void {
    this.cancelPress();
    this.RefreshControllers(this.controller);
    if (!this.HasRecipe()) {
      this.OnLoseFocus();
      this.Hide();
    }
  }

  // Lua 638-656
  private ShowRecipe(): void {
    this.craft_button.setAttribute('aria-pressed', 'true');
    const data = this.craftingmenu.GetRecipeState(this.pin?.recipe_name);
    if (data) {
      this.ShowPopup(data.recipe);
    }
  }

  private HideRecipe(): void {
    this.craft_button.setAttribute('aria-pressed', 'false');
    this.HidePopup();
  }

  dispose(): void {
    this.cancelPress();
    this.listeners.abort();
    this.HidePopup();
  }
}
