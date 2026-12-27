import {
  BackgroundTint,
  ControllerFunctionsFromButtons,
  CurlyWindow,
  ScreenRoot,
  type CurlyWindowWidget,
  type DialogButton,
  type DialogControl,
} from './templates';
import type { Colour } from './text';
import { Widget } from './widget';

// screens/redux/popupdialog.lua

/** TheFrontEnd's screen stack, as the dialogs reach it. */
export interface FrontEnd {
  /** TheFrontEnd:PushScreen(screen): the screen goes on top and takes the input. */
  PushScreen(screen: PopupDialogScreen): void;
  /** TheFrontEnd:PopScreen(screen): removes the screen, or the top screen without one. */
  PopScreen(screen?: PopupDialogScreen): void;
}

interface Style {
  bgconstructor(
    root: Widget,
    title: string | undefined,
    buttons: readonly DialogButton[] | undefined,
    button_spacing: number | undefined,
    longness: { readonly height: number },
    body_text: string | undefined,
  ): CurlyWindowWidget;
  readonly text: { readonly colour: Colour };
}

/** Lua 7-33. Not ported (Lua 10-20): the light style, which no ported caller uses. */
const STYLES = {
  // Lua 21-26
  dark: {
    bgconstructor: (root, title, buttons, button_spacing, longness, body_text) =>
      root.AddChild(CurlyWindow(600, longness.height, title, buttons, button_spacing, body_text)),
    text: { colour: [1, 1, 1, 1] },
  },
  // Lua 27-32
  dark_wide: {
    bgconstructor: (root, title, buttons, button_spacing, longness, body_text) =>
      root.AddChild(CurlyWindow(750, longness.height, title, buttons, button_spacing, body_text)),
    text: { colour: [1, 1, 1, 1] },
  },
} as const satisfies Record<string, Style>;

/** Lua 35-49 */
const LENGTHS = {
  small: { height: 150 },
  medium: { height: 200 },
  big: { height: 250 },
  bigger: { height: 300 },
} as const;

/**
 * Lua 52-74: a dialog with a title, a body and a row of buttons, over a tint that takes the clicks meant for the
 * screens under it. Lua's TheFrontEnd is `frontend`. Not ported (Lua 73, 89-91): the default focus and the help text.
 */
export class PopupDialogScreen extends Widget {
  readonly longness: { readonly height: number };
  readonly style: Style;
  readonly black: Widget;
  readonly proot: Widget;
  readonly dialog: CurlyWindowWidget;
  readonly buttons: DialogButton[];
  private readonly oncontrol_fn: (control: DialogControl, down: boolean) => boolean;
  private readonly frontend: FrontEnd;

  // buttons and all following arguments are optional.
  constructor(
    frontend: FrontEnd,
    title: string | undefined,
    text: string | undefined,
    buttons?: DialogButton[],
    spacing_override?: number,
    longness?: keyof typeof LENGTHS,
    style?: keyof typeof STYLES,
  ) {
    // Lua 53
    super('PopupDialogScreen', document.createElement('div'));
    this.element.className = 'widget-screen widget-popupdialog';
    this.element.setAttribute('role', 'alertdialog');
    if (title !== undefined) {
      this.element.setAttribute('aria-label', title);
    }
    this.frontend = frontend;
    // Lua 55-56
    this.longness = LENGTHS[longness ?? 'small'];
    // Lua 57-58
    this.style = STYLES[style ?? 'dark'];
    // Lua 60
    this.black = this.AddChild(BackgroundTint());
    // Lua 62
    this.proot = this.AddChild(ScreenRoot());
    // Lua 63
    this.dialog = this.style.bgconstructor(this.proot, title, buttons, spacing_override, this.longness, text);
    // We don't have a body if `text` was nil.
    // Lua 66
    if (this.dialog.body) {
      // Lua 67
      this.dialog.body.SetColour(this.style.text.colour);
    }
    // Lua 70
    this.buttons = buttons ?? [];
    // Lua 71
    this.oncontrol_fn = ControllerFunctionsFromButtons(this.buttons);
  }

  /** Lua 77-81. Not ported (Lua 78): Screen's OnControl, which passes the control to the focused widget. */
  OnControl(control: DialogControl, down: boolean): boolean {
    // Lua 80
    return this.oncontrol_fn(control, down);
  }

  /** Lua 85-87 */
  Close(): void {
    // Lua 86
    this.frontend.PopScreen(this);
  }
}
