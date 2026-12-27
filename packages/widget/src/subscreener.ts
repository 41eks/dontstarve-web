import type { Menu } from './menu';
import { WardrobeButtonMinimal, type WardrobeButtonMinimalButton } from './templates';
import type { Widget } from './widget';

/**
 * screens/redux/subscreener.lua: a menu whose buttons show one sub screen at a time. Not ported: MenuButton,
 * WardrobeButton and MenuContainer, which the wardrobe does not use, and controller focus (Lua 106-118).
 */
/** A screen with a title whose small line names the selected sub screen. */
interface TitledScreen {
  readonly title?: { readonly small?: { SetString(str: string): void } };
}

export class Subscreener<K extends string, S extends Widget = Widget> {
  /** Lua self.screen: the owner, which may have a title. */
  readonly screen: object;
  readonly buttons: Partial<Record<K, WardrobeButtonMinimalButton>> = {};
  readonly titles: Partial<Record<K, string>> = {};
  readonly sub_screens: Readonly<Record<K, S>>;
  readonly menu: Menu;
  active_key?: K;
  readonly ordered_keys: K[];
  private post_menu_selection_fn?: (selection: K) => void;

  constructor(
    owner: object,
    menu_ctor: (owner: object, subscreener: Subscreener<K, S>) => Menu,
    sub_screens: Readonly<Record<K, S>>,
  ) {
    // Lua 6
    this.screen = owner;
    // Lua 7-8: the fields' initialisers.
    // Lua 9
    this.sub_screens = sub_screens;
    // Lua 10
    this.menu = menu_ctor(owner, this);
    // Lua 11
    this.active_key = undefined;
    // Lua 13
    this.ordered_keys = this._CreatedOrderedKeyList();
  }

  WardrobeButtonMinimal(key: K): WardrobeButtonMinimalButton {
    // Lua 33
    const btn = WardrobeButtonMinimal(() => this.OnMenuButtonSelected(key));
    // Lua 35
    this.buttons[key] = btn;
    // Lua 36
    return btn;
  }

  SetPostMenuSelectionAction(fn: (selection: K) => void): void {
    // Lua 70
    this.post_menu_selection_fn = fn;
  }

  OnMenuButtonSelected(selection: K): void {
    // Lua 74
    this.menu.UnselectAll();
    // Lua 75
    this.buttons[selection]!.Select();
    // Lua 77
    for (const ss of Object.values<Widget>(this.sub_screens)) {
      // Lua 78
      ss.Hide();
    }
    // Lua 80
    this.sub_screens[selection].Show();
    // Lua 82
    const title = this.titles[selection];
    const small = (this.screen as TitledScreen).title?.small;
    if (small && title !== undefined) {
      // Lua 83
      small.SetString(title);
    }
    // Not ported (Lua 86): _DoFocusHookups, which only controllers use.
    // Anything may be triggering selection, so only change focus if it would go somewhere visible.
    // Lua 89
    if (this.buttons[selection]!.IsVisible()) {
      // Lua 90
      this.buttons[selection]!.element.focus({ preventScroll: true });
    }
    // Lua 93
    this.active_key = selection;
    // Lua 95
    if (this.post_menu_selection_fn) {
      // Lua 96
      this.post_menu_selection_fn(selection);
    }
  }

  GetActiveSubscreenFn(): () => Widget | undefined {
    // Lua 101
    return () => {
      // Lua 102
      return this.active_key === undefined ? undefined : this.sub_screens[this.active_key];
    };
  }

  private _CreatedOrderedKeyList(): K[] {
    // Lua 121
    const btn_indexes = new Map<Widget<HTMLElement>, number>();
    // Lua 122
    for (const [i, btn] of this.menu.items.entries()) {
      // Lua 123
      btn_indexes.set(btn, i + 1);
    }
    // Lua 125
    const ordered_keys = Object.keys(this.buttons) as K[];
    // Lua 126-130
    ordered_keys.sort((a, b) => btn_indexes.get(this.buttons[a]!)! - btn_indexes.get(this.buttons[b]!)!);
    // Lua 131
    return ordered_keys;
  }

  private _FindOrderedKeyIndex(current_key: K | undefined): number | undefined {
    // Lua 135
    for (const [i, key] of this.ordered_keys.entries()) {
      // Lua 136
      if (current_key === key) {
        // Lua 137
        return i + 1;
      }
    }
    // Lua 140
    return undefined;
  }

  /** Use this to emulate next/prev: subscreener.OnMenuButtonSelected(subscreener.GetKeyRelativeToCurrent(1)) */
  GetKeyRelativeToCurrent(increment: number): K {
    // Lua 146
    const current_index = this._FindOrderedKeyIndex(this.active_key) ?? 0;
    // Lua 147: util.lua circular_index, 1-based.
    const n = this.ordered_keys.length;
    return this.ordered_keys[(((current_index + increment - 1) % n) + n) % n];
  }
}
