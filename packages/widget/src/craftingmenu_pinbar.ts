import { Widget } from './widget';
import { Image } from './image';
import { ImageButton } from './imagebutton';
import { MAX_PINNED_RECIPES } from './craftingmenuprofile';
import { PinSlot, type CraftingPinHUD, type PinRecipe } from './craftingmenu_pinslot';

const atlas = 'images/crafting_menu.xml';

export type PinControl =
  | 'OPEN_CRAFTING'
  | 'CANCEL'
  | 'ACCEPT'
  | 'MENU_MISC_1'
  | 'INVENTORY_UP'
  | 'INVENTORY_DOWN'
  | 'INVENTORY_LEFT'
  | 'INVENTORY_RIGHT'
  | 'INV_ACTION_LEFT'
  | 'INV_ACTION_RIGHT'
  | 'INV_ACTION_DOWN';

/** widgets/redux/craftingmenu_pinbar.lua */
export class CraftingMenuPinBar<R extends PinRecipe> extends Widget<HTMLElement> {
  readonly pin_slots: PinSlot<R>[] = [];
  readonly open_menu_button: Widget<HTMLButtonElement>;
  readonly page_spinner: Widget;
  private readonly page_text = document.createElement('span');
  private readonly crafting_hud: CraftingPinHUD<R>;
  private readonly listeners = new AbortController();
  private readonly glow: Image;
  private readonly icon: Image;
  private readonly prototype: Image;
  private can_prototype?: boolean;
  private animation?: Animation;
  private controllerMode = false;
  get controller(): boolean {
    return this.controllerMode;
  }
  private readonly leftHint = document.createElement('span');
  private readonly rightHint = document.createElement('span');

  // Lua 13-45. craftingmenu_hud.lua 35-43 puts the pinbar origin 255 units from the frame centre.
  constructor(crafting_hud: CraftingPinHUD<R>) {
    super('slot_root', document.createElement('aside'));
    this.crafting_hud = crafting_hud;
    const is_left = crafting_hud.is_left_aligned;
    this.element.className = 'craft-quickbar';
    this.element.setAttribute('aria-label', '快捷制作');
    this.SetScale(0.73);
    this.element.addEventListener(
      'pointermove',
      () => {
        if (this.controller) {
          this.RefreshControllers(false);
        }
      },
      { signal: this.listeners.signal },
    );
    this.SetPosition(is_left ? 255 + 30 : -255 - 30, 0);
    let y = 378;
    const buttonsize = 64;
    const signal = this.listeners.signal;
    const open = this.AddChild(new Widget('open_menu_button', document.createElement('button')));
    this.open_menu_button = open;
    open.element.className = 'craft-quick-toggle';
    open.element.type = 'button';
    open.SetPosition(is_left ? 9 : -9, y);
    open.AddChild(new Image(atlas, 'crafting_tab.tex', 'craft-pin-tab'));
    this.glow = open.AddChild(new Image('images/global_redux.xml', 'shop_glow.tex', 'craft-pin-glow'));
    this.glow.SetPosition(2, 0);
    this.glow.Hide();
    this.icon = open.AddChild(new Image('images/crafting_menu_icons.xml', 'station_none.tex', 'craft-pin-station'));
    this.icon.SetPosition(2, 0);
    this.icon.ScaleToSize(is_left ? 192 : -192, 192);
    this.prototype = open.AddChild(new Image(atlas, 'pinslot_fg_prototype.tex', 'craft-pin-prototype'));
    this.prototype.SetPosition(-6, 0);
    this.prototype.SetScale(1.5);
    this.prototype.Hide();
    // Lua 68-74
    open.element.addEventListener(
      'click',
      () => {
        crafting_hud.PlaySound('click_move');
        if (crafting_hud.IsCraftingOpen()) {
          crafting_hud.CloseCrafting();
        } else {
          crafting_hud.OpenCrafting();
        }
      },
      { signal },
    );
    // Lua 98-117
    open.element.addEventListener('wheel', this.onWheel, { signal, passive: false });
    y -= 76;
    this.page_spinner = this.AddChild(this.MakePageSpinner());
    this.page_spinner.SetPosition(0, y);
    y -= 61;
    // Lua 120-165
    for (let i = 1; i <= MAX_PINNED_RECIPES; i++) {
      const slot = this.AddChild(new PinSlot(crafting_hud, i));
      slot.SetPosition(0, y);
      this.pin_slots.push(slot);
      y -= buttonsize + 13;
    }
    this.element.addEventListener(
      'keydown',
      event => {
        if (event.defaultPrevented || !(event.target instanceof HTMLElement)) {
          return;
        }
        const slot = this.pin_slots.find(pin => pin.element.contains(event.target as Node));
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          const first = this.page_spinner.element.querySelector('button')!;
          const buttons = [
            open.element,
            first,
            ...this.pin_slots.filter(pin => !pin.element.hidden).map(pin => pin.craft_button),
          ];
          const current = slot?.craft_button ?? (event.target === open.element ? open.element : first);
          buttons[buttons.indexOf(current) + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
        } else if (
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
          (!crafting_hud.IsCraftingOpen() || this.page_spinner.element.contains(event.target))
        ) {
          if (event.key === 'ArrowLeft') {
            this.GoToPrevPage();
          } else {
            this.GoToNextPage();
          }
        } else if (slot && crafting_hud.IsCraftingOpen() && event.key === 'Delete' && slot.HasRecipe()) {
          slot.TogglePin();
        } else {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      },
      { signal },
    );
  }

  // Lua 47-66
  private animate_glow(): void {
    const glow = this.glow.element;
    this.animation?.cancel();
    this.glow.Show();
    const t = Math.random() * 360;
    this.animation = glow.animate(
      [
        { scale: 0, rotate: t + 'deg', opacity: 0.4 },
        { scale: 1.5, rotate: t - 120 + 'deg', opacity: 0.4, offset: 0.5 },
        { scale: 1.5, rotate: t - 240 + 'deg', opacity: 0 },
      ],
      { duration: 1000 },
    );
    this.animation.onfinish = () => this.glow.Hide();
  }

  // Lua 75-96. UpdateFilterButtons calls this once after visiting every filter.
  SetCraftingState(can_prototype: boolean, new_recipe_available: boolean): void {
    let animate = false;
    if (this.can_prototype !== can_prototype) {
      if (can_prototype) {
        this.prototype.Show();
        this.crafting_hud.PlaySound('research_available');
        animate = true;
      } else {
        this.prototype.Hide();
      }
      this.can_prototype = can_prototype;
    } else if (new_recipe_available) {
      this.crafting_hud.PlaySound('recipe_ready');
      animate = true;
    }
    if (animate) {
      this.animate_glow();
    }
  }

  private readonly onWheel = (event: WheelEvent) => {
    if (event.deltaY === 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.deltaY < 0) {
      this.GoToPrevPage();
    } else {
      this.GoToNextPage();
    }
  };

  // Lua 187-271
  private MakePageSpinner(): Widget {
    const page_x = 3;
    const w = new Widget('page_spinner_root', document.createElement('div'));
    w.element.className = 'craft-quick-page';
    const bg = w.AddChild(new Image(atlas, 'page_bg.tex', 'craft-pin-page-bg'));
    bg.SetScale(0.65);
    bg.SetPosition(this.crafting_hud.is_left_aligned ? -1 : 1, 1);
    for (const left of [true, false]) {
      const button = w.AddChild(new ImageButton(atlas, 'page_arrow.tex', 'page_arrow_hl.tex'));
      button.element.classList.add('craft-quick-page-arrow');
      button.element.setAttribute('aria-label', left ? '上一页' : '下一页');
      button.SetPosition(page_x + (left ? -20 : 15), 1);
      button.element.style.scale = left ? '-.5 .5' : '.5';
      button.element.addEventListener(
        'click',
        () => {
          this.crafting_hud.PlaySound('click_move');
          if (left) {
            this.GoToPrevPage(true);
          } else {
            this.GoToNextPage(true);
          }
        },
        { signal: this.listeners.signal },
      );
    }
    // Lua 211-219
    for (const [hint, x, text] of [
      [this.leftHint, page_x - 20, '←'],
      [this.rightHint, page_x + 15, '→'],
    ] as const) {
      hint.className = 'craft-pin-page-hint';
      hint.textContent = text;
      hint.hidden = true;
      w.AddChild(new Widget('page_control', hint)).SetPosition(x, 1);
    }
    this.page_text.className = 'craft-pin-page-number';
    this.page_text.setAttribute('aria-live', 'polite');
    w.AddChild(new Widget('page_text', this.page_text)).SetPosition(page_x, 1);
    w.element.addEventListener('focusin', () => this.RefreshPageControls(), { signal: this.listeners.signal });
    w.element.addEventListener('focusout', () => this.HidePageControls(), { signal: this.listeners.signal });
    w.element.addEventListener('wheel', this.onWheel, { signal: this.listeners.signal, passive: false });
    return w;
  }

  // Lua 273-280
  RefreshPinnedRecipes(): void {
    const profile = this.crafting_hud.profile;
    this.page_text.textContent = String(profile.GetCurrentPage());
    const pinned_recipes = profile.GetPinnedRecipes();
    for (const pin of this.pin_slots) {
      pin.OnPageChanged(pinned_recipes.get(pin.slot_num));
    }
  }

  // Lua 282-342. The virtual controls in the standard layout use the D-pad.
  private RefreshPageControls(): void {
    if (
      this.controller &&
      (!this.crafting_hud.IsCraftingOpen() || this.page_spinner.element.matches(':focus-within'))
    ) {
      this.leftHint.hidden = this.rightHint.hidden = false;
      this.page_spinner.element.dataset.controls = 'true';
    } else {
      this.HidePageControls();
    }
  }

  private HidePageControls(): void {
    this.leftHint.hidden = this.rightHint.hidden = true;
    delete this.page_spinner.element.dataset.controls;
  }

  RefreshControllers(controller_mode: boolean): void {
    if (this.controller === controller_mode) {
      return;
    }
    this.controllerMode = controller_mode;
    this.RefreshPageControls();
    for (const pin of this.pin_slots) {
      pin.RefreshControllers(controller_mode);
    }
  }

  // Lua 344-390
  GoToNextPage(silent = false): void {
    this.crafting_hud.profile.NextPage();
    this.RefreshPinnedRecipes();
    this.afterPageChange(silent);
  }

  GoToPrevPage(silent = false): void {
    this.crafting_hud.profile.PrevPage();
    this.RefreshPinnedRecipes();
    this.afterPageChange(silent);
  }

  private afterPageChange(silent: boolean): void {
    const focused = this.GetFocusSlot();
    if (this.controller && this.page_spinner.element.matches(':focus-within')) {
      this.GetFirstButton()?.craft_button.focus();
    }
    if (focused?.element.hidden) {
      const visible = this.pin_slots.filter(pin => !pin.element.hidden);
      const next = visible.find(pin => pin.slot_num > focused.slot_num) ?? visible.at(-1);
      (next?.craft_button ?? this.page_spinner.element.querySelector('button'))?.focus();
    }
    if (!silent) {
      this.crafting_hud.PlaySound('click_move');
    }
    if (!this.crafting_hud.IsCraftingOpen()) {
      this.crafting_hud.profile.Save();
    }
  }

  // Lua 392-428
  StartControllerNav(): PinSlot<R> | undefined {
    return this.pin_slots.findLast(pin => !pin.element.hidden);
  }

  GetFirstButton(): PinSlot<R> | undefined {
    return this.pin_slots.find(pin => !pin.element.hidden);
  }

  FindFirstUnpinnedSlot(): PinSlot<R> | undefined {
    return this.pin_slots.find(pin => !pin.HasRecipe());
  }

  // craftingmenu_widget.lua 1004-1018
  PinSelectedRecipe(): void {
    const slot = this.FindFirstUnpinnedSlot();
    if (slot) {
      slot.craft_button.focus();
      slot.TogglePin();
    } else {
      this.crafting_hud.PlaySound('click_move');
      this.GetFirstButton()?.craft_button.focus();
    }
  }

  GetFocusSlot(): PinSlot<R> | undefined {
    return this.pin_slots.find(pin => pin.element.matches(':focus-within'));
  }

  // Lua 430-443
  Refresh(): void {
    this.icon.SetTexture('images/crafting_menu_icons.xml', this.crafting_hud.GetPrototyperIcon());
    this.page_text.textContent = String(this.crafting_hud.profile.GetCurrentPage());
    for (const pin of this.pin_slots) {
      pin.Refresh();
    }
  }

  // Lua 126-146, 222-269 and 445-460. Inventorybar.lua 636-642, 727-755.
  OnControl(control: PinControl, down: boolean): boolean {
    this.RefreshControllers(true);
    const hud = this.crafting_hud;
    const slot = this.GetFocusSlot();
    const spinner = this.page_spinner.element;
    const onPage = spinner.matches(':focus-within');
    const open = hud.IsCraftingOpen();
    if ((control === 'ACCEPT' && open) || (control === 'INV_ACTION_DOWN' && !open)) {
      if (slot) {
        slot.OnControl(down);
        return true;
      }
    }
    if (!down) {
      return false;
    }
    if (control === 'OPEN_CRAFTING') {
      if (open) {
        hud.CloseCrafting();
      } else {
        hud.OpenCrafting();
        if (!slot) {
          this.GetFirstButton()?.craft_button.focus();
        }
      }
      return true;
    }
    if (control === 'CANCEL' && open) {
      hud.CloseCrafting();
      return true;
    }
    if (control === 'INV_ACTION_LEFT' || control === 'INV_ACTION_RIGHT') {
      const prev = control === 'INV_ACTION_LEFT';
      if (!open || onPage) {
        if (prev) {
          this.GoToPrevPage();
        } else {
          this.GoToNextPage();
        }
        return true;
      }
      if (slot?.HasRecipe()) {
        slot.ChangeSkin(prev ? -1 : 1, true);
        return true;
      }
    }
    if (control === 'MENU_MISC_1' && open && slot) {
      slot.TogglePin();
      return true;
    }
    if (control === 'INVENTORY_UP' || control === 'INVENTORY_DOWN') {
      const up = control === 'INVENTORY_UP';
      const visible = this.pin_slots.filter(pin => !pin.element.hidden);
      if (slot) {
        const next = visible[visible.indexOf(slot) + (up ? -1 : 1)];
        if (next) {
          next.craft_button.focus();
        } else if (up && open) {
          spinner.querySelector('button')?.focus();
        } else if (!up) {
          slot.craft_button.blur();
        }
      } else if (onPage && !up) {
        this.GetFirstButton()?.craft_button.focus();
      } else if (!onPage && up) {
        const target = this.StartControllerNav();
        (target?.craft_button ?? spinner.querySelector('button'))?.focus();
      }
      return true;
    }
    return false;
  }

  // Lua 462-476
  OnCraftingMenuOpen(): void {
    this.RefreshPageControls();
    this.open_menu_button.element.setAttribute('aria-expanded', 'true');
    this.open_menu_button.element.setAttribute('aria-label', '收起制作菜单');
    for (const pin of this.pin_slots) {
      pin.OnCraftingMenuOpen();
    }
  }

  OnCraftingMenuClose(): void {
    this.RefreshPageControls();
    this.open_menu_button.element.setAttribute('aria-expanded', 'false');
    this.open_menu_button.element.setAttribute('aria-label', '展开制作菜单');
    for (const pin of this.pin_slots) {
      pin.OnCraftingMenuClose();
    }
  }

  // craftingmenu_hud.lua 481-489
  SelectPin(pin_slot: number): void {
    if (!this.crafting_hud.IsCraftingOpen()) {
      const pin_button = this.pin_slots[pin_slot - 1];
      if (pin_button?.HasRecipe()) {
        this.crafting_hud.PlaySound('click_move');
        pin_button.OnClick();
      }
    }
  }

  dispose(): void {
    this.animation?.cancel();
    this.listeners.abort();
    for (const pin of this.pin_slots) {
      pin.dispose();
    }
    this.element.remove();
  }
}
