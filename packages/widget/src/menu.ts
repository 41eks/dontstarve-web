import { ImageButton } from './imagebutton';
import { Widget } from './widget';

/** A Menu entry: a button made from its text and callback, or a custom widget. */
export type MenuItem = { readonly text: string; readonly cb: () => void } | { readonly widget: MenuWidget };

/** The custom widgets a Menu holds answer Unselect, as buttons do. */
export type MenuWidget = Widget<HTMLElement> & { Unselect(): void };

/** The styles the wardrobe's menus and the popup dialogs use. */
export type MenuStyle = 'carny_long' | 'carny_xlong';

/** widgets/menu.lua. Not ported: controller focus hookups and help prompts (Lua 103-131, 233-250). */
export class Menu extends Widget {
  readonly offset: number;
  readonly style?: MenuStyle;
  readonly textSize?: number;
  readonly items: MenuWidget[] = [];
  readonly horizontal: boolean;
  /** templates.lua StandardMenu: menus start from the top as far as users are concerned. */
  reverse = false;

  // Lua 6-25
  constructor(
    menuitems: readonly MenuItem[] | undefined,
    offset: number,
    horizontal: boolean,
    style?: MenuStyle,
    _wrap?: boolean,
    text_size?: number,
  ) {
    super('MENU', document.createElement('div'));
    this.element.className = 'widget-menu';
    this.offset = offset;
    this.style = style;
    this.textSize = text_size;
    this.horizontal = horizontal;
    // Lua 15-24
    for (const v of menuitems ?? []) {
      if ('widget' in v) {
        this.AddCustomItem(v.widget);
      } else {
        this.AddItem(v.text, v.cb);
      }
    }
  }

  /** Lua 152-167 */
  AddCustomItem<T extends MenuWidget>(widget: T): T {
    const pos = this.offset * this.items.length;
    this.AddChild(widget);
    widget.SetPosition(this.horizontal ? pos : 0, this.horizontal ? 0 : pos);
    this.items.push(widget);
    return widget;
  }

  /** Lua 169-250, for the carny_long and carny_xlong styles. */
  AddItem(text: string, cb: () => void): ImageButton {
    const pos = this.offset * this.items.length;
    // Lua 203-210: the styles differ only in their textures; their CSS class sets the image's .7 scale.
    const long = this.style === 'carny_xlong' ? 'xlong' : 'long';
    const button = this.AddChild(
      new ImageButton(
        'images/global_redux.xml',
        `button_carny_${long}_normal.tex`,
        `button_carny_${long}_hover.tex`,
        `button_carny_${long}_disabled.tex`,
        `button_carny_${long}_down.tex`,
      ),
    );
    button.element.classList.add(`widget-button-carny-${long}`);
    button.SetFont('chatfont');
    // Lua 222-232
    button.SetPosition(this.horizontal ? pos : 0, this.horizontal ? 0 : pos);
    button.text.SetColour([0, 0, 0, 1]);
    button.SetOnClick(cb);
    button.SetTextSize(this.textSize ?? 40);
    button.SetText(text);
    this.items.push(button);
    return button;
  }

  /** Lua 331-335 */
  UnselectAll(): void {
    for (const widget of this.items) {
      widget.Unselect();
    }
  }
}
