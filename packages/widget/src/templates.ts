import { AccountItemFrame } from './accountitemframe';
import { GetUniquePotentialCharacterStartingInventoryItems, type CharacterTunings } from './characterutil';
import { Image } from './image';
import { ImageButton } from './imagebutton';
import { Menu, type MenuItem, type MenuStyle } from './menu';
import { NineSlice } from './nineslice';
import { STRINGS } from './skinsutils';
import { PORTAL_TEXT_COLOUR, Text, UICOLOURS, type Colour, type Font } from './text';
import { TextEdit } from './textedit';
import { Widget } from './widget';

// widgets/redux/templates.lua, the templates the wardrobe screens build from.

// Lua 225. constants.lua RESOLUTION_X = 1280.
const lcol = -1280 / 2 + 200;
// Lua 227
const titleX = lcol + 65;
// Lua 228
const titleY = 310;
// Lua 229
const menuX = lcol - 5;
// Lua 230
const menuY = -130;
// Lua 231
const leftSideBarEdge = -290;

/**
 * Lua 30-36. The root's CSS anchors it in the middle of the screen and scales it proportionally
 * (SCALEMODE_PROPORTIONAL), with the screen's --ui-scale.
 */
export function ScreenRoot(name?: string): Widget {
  // Lua 31
  const root = new Widget(name ?? 'root', document.createElement('div'));
  // Lua 32-34
  root.element.className = 'widget-screen-root';
  // Lua 35
  return root;
}

/**
 * Lua 62-67. Not ported (Lua 65): SetCanFadeAlpha: the front end's fades are not ported.
 */
function ReduxBackground(variation: string): Widget {
  // Lua 63
  const bg = new Widget('background', document.createElement('div'));
  // Lua 64
  bg.AddChild(_CreateBackgroundPlate(new Image(`images/bg_redux_${variation}.xml`, `${variation}.tex`)));
  // Lua 66
  return bg;
}

/**
 * Lua 105-121. The plate sits in the screen root, which already anchors and scales it (Lua 107-109).
 */
function _CreateBackgroundPlate(image: Image): Widget {
  // Lua 106
  const root = new Widget('bg_plate_root', document.createElement('div'));
  // Lua 111
  const plate = root.AddChild(image);
  // Lua 112-113: the image is centred on its position.
  // Lua 115-116: the plate spans the screen's width once its texture's size is known.
  void plate.GetSize().then(([w]) => {
    if (w > 0) {
      plate.SetScale(1280 / w);
    }
  }, console.error);
  // Lua 120
  return root;
}

/**
 * Lua 87-103. The sidebar root sits in the screen root, which already anchors and scales it (Lua 91-93). Not ported
 * (Lua 96): SetCanFadeAlpha: the front end's fades are not ported.
 */
export function LeftSideBarBackground(): Widget {
  // Lua 88
  const bg = ReduxBackground('dark_right');
  // Lua 90
  const sidebar_root = bg.AddChild(new Widget('sidebar_root', document.createElement('div')));
  // Lua 95
  const sidebar = sidebar_root.AddChild(new Image('images/bg_redux_dark_sidebar.xml', 'dark_sidebar.tex'));
  // Lua 97
  sidebar.SetVRegPoint('middle');
  // Lua 98
  sidebar.SetHRegPoint('right');
  // Lua 99
  sidebar.SetPosition(-300, 0);
  // Lua 100
  sidebar.SetScale(0.68, 1);
  // Lua 102
  return bg;
}

/**
 * A title for the current screen, drawn in the top left corner (Lua 236-262). Not ported (Lua 243-253): the subtitle,
 * which no ported screen passes.
 */
export function ScreenTitle(title_text?: string): Text {
  // Lua 237
  const title = new Text('headerfont', 28, title_text ?? '');
  // Lua 238
  title.SetColour(UICOLOURS.GOLD_SELECTED);
  // Lua 239
  title.SetRegionSize(400, 50);
  // Lua 240
  title.SetHAlign('left');
  // Lua 255
  title.SetPosition(titleX, titleY);
  // Lua 261
  return title;
}

/** A title to be used with LeftSideBarBackground (Lua 265-269). */
export function ScreenTitle_BesideLeftSideBar(title_text?: string): Text {
  // Lua 266
  const title = ScreenTitle(title_text);
  // Lua 267
  title.SetPosition(leftSideBarEdge + 200, 310);
  // Lua 268
  return title;
}

/** templates.lua's BackButton: the arrow with its text beside it. */
export class BackButtonButton extends ImageButton {
  /** Lua btn.scale */
  scale = 1;
  /** lobbyscreen.lua back_button._onclick_goback */
  _onclick_goback?: () => void;

  /**
   * Lua 503-521: the text sits right of the arrow. Not ported: the drop shadow and the click region behind the text:
   * the text is part of the button.
   */
  override SetText(msg?: string): void {
    // Lua 506
    super.SetText(msg);
    // Lua 508-519: align the left of the text region against the image.
    this.text.element.classList.add('widget-back-button-text');
  }
}

/**
 * Lua 489-539. Not ported (Lua 497-498): the disabled font and colour, which are the enabled ones.
 */
export function BackButton(onclick: () => void, txt?: string, scale?: number): BackButtonButton {
  // Lua 490
  const btn = new BackButtonButton('images/frontend.xml', 'turnarrow_icon.tex', 'turnarrow_icon_over.tex');
  btn.element.classList.add('widget-back-button');
  // Lua 491
  btn.scale = scale ?? 1;
  // Lua 492: the arrow is 77x95.
  btn.ForceImageSize(77 * 0.7, 95 * 0.7);
  // Lua 494
  btn.SetTextColour(UICOLOURS.GOLD);
  // Lua 495
  btn.SetTextFocusColour(PORTAL_TEXT_COLOUR);
  // Lua 496
  btn.SetFont('newfont');
  btn.text.element.classList.add('widget-text-outline');
  // Lua 523
  btn.SetText(txt ?? STRINGS.UI.LOBBYSCREEN.BACK);
  // Lua 526-528
  btn.ongainfocus = () => {
    btn.SetScale(btn.scale + 0.05);
  };
  // Lua 529-531
  btn.onlosefocus = () => {
    btn.SetScale(btn.scale);
  };
  // Lua 533
  btn.SetOnClick(onclick);
  // Lua 535
  btn.SetScale(btn.scale);
  // Lua 537
  btn.SetPosition(-572, -310);
  // Lua 538
  return btn;
}

/** Lua 543-549 */
export function BackButton_BesideLeftSidebar(onclick: () => void, txt?: string, scale?: number): BackButtonButton {
  // Lua 544
  const btn = BackButton(onclick, txt, scale ?? 0.8);
  // BackButton is offset by 100 from plain text because of the image and we want to push a bit more left.
  // Lua 547
  btn.SetPosition(leftSideBarEdge + 15, -310);
  // Lua 548
  return btn;
}

/** templates.lua MakeUIStatusBadge's widget. */
export class UIStatusBadge extends Widget {
  status_icon!: Image;
  status_image!: Image;
  status_value!: Text;
  private readonly status_name: string;
  private readonly tuning: CharacterTunings;

  constructor(status_name: string, tuning: CharacterTunings) {
    super(`${status_name}_status`, document.createElement('div'));
    this.status_name = status_name;
    this.tuning = tuning;
  }

  /**
   * Lua 2085-2091. Not ported (Lua 2086): TUNING.CHARACTER_DETAILS_OVERRIDE, which names no imported character.
   */
  ChangeCharacter(character: string): void {
    // Lua 2086
    const status_name = this.status_name;
    // Lua 2088
    this.status_icon.SetTexture('images/global_redux.xml', `status_${status_name}.tex`);
    // Lua 2090
    const v = String(
      this.tuning[character]?.[status_name as 'health' | 'hunger' | 'sanity'] ?? STRINGS.CHARACTER_DETAILS.STAT_UNKNOW,
    );
    // Lua 2091
    this.status_value.SetString(v);
  }
}

/**
 * Lua 2071-2099: a stat's icon over its value. `tuning` holds the TUNING the game owns.
 */
export function MakeUIStatusBadge(_status_name: string, tuning: CharacterTunings, c?: string): UIStatusBadge {
  // Lua 2072
  const status = new UIStatusBadge(_status_name, tuning);
  // Lua 2074
  status.status_icon = status.AddChild(new Image());
  // Lua 2075
  status.status_icon.SetTexture('images/global_redux.xml', `status_${_status_name}.tex`);
  // Lua 2076
  status.status_icon.SetScale(0.55);
  // Lua 2078
  status.status_image = status.AddChild(new Image('images/global_redux.xml', 'value_gold.tex'));
  // Lua 2079
  status.status_image.SetScale(0.66);
  // Lua 2080
  status.status_image.SetPosition(0, -33);
  // Lua 2082
  status.status_value = status.AddChild(new Text('headerfont', 20, '', UICOLOURS.BLACK));
  // Lua 2083
  status.status_value.SetPosition(0, -34);
  // Lua 2094
  if (c !== undefined) {
    // Lua 2095
    status.ChangeCharacter(c);
  }
  // Lua 2098
  return status;
}

/** templates.lua MakeStartingInventoryWidget's widget. */
export class StartingInventoryWidget extends Widget {
  _invitems!: Widget;
  private readonly title: Text;
  private readonly left_align?: boolean;
  private readonly tuning: CharacterTunings;

  constructor(title: Text, left_align: boolean | undefined, tuning: CharacterTunings) {
    super('starting_inv_root', document.createElement('div'));
    this.title = title;
    this.left_align = left_align;
    this.tuning = tuning;
  }

  /**
   * Lua 2111-2148. Not ported (Lua 2125-2128): TUNING.STARTING_ITEM_IMAGE_OVERRIDE, which names no imported item: each
   * item's image is in the tuning the game passes.
   */
  ChangeCharacter(character: string): void {
    const left_align = this.left_align;
    const [title_w, title_h] = this.title.GetRegionSize();
    // Lua 2112
    character = character.toUpperCase();
    // Lua 2113
    this._invitems.element.replaceChildren();
    // Lua 2115
    const inv_item_list = GetUniquePotentialCharacterStartingInventoryItems(this.tuning, character);
    // Lua 2116
    if (inv_item_list[0] !== undefined) {
      // Lua 2118
      const scale = 0.85;
      // Lua 2119
      const spacing = 5;
      // Lua 2120
      let slot_width: number | undefined;
      let total_width: number;
      let x = 0;
      // Lua 2122
      for (const item of inv_item_list) {
        // Lua 2123
        const slot = this._invitems.AddChild(new Image('images/hud.xml', 'inv_slot.tex'));
        // Lua 2129
        slot.AddChild(new Image(item.atlas, item.image)).SetScale(0.9);
        // Lua 2131
        slot.SetScale(scale);
        // Lua 2132
        if (slot_width === undefined) {
          // Lua 2133
          slot_width = 68 * scale;
          // Lua 2134
          total_width = slot_width * inv_item_list.length + spacing * (inv_item_list.length - 1);
          // Lua 2135
          x = left_align ? slot_width / 2 : -total_width / 2 + slot_width / 2;
        }
        // Lua 2137
        slot.SetPosition(x, -(title_h + spacing + slot_width / 2));
        // Lua 2139
        x = x + slot_width + spacing;
      }
    } else {
      // no gear
      // Lua 2143
      const label = this._invitems.AddChild(
        new Text('headerfont', 21, STRINGS.CHARACTER_DETAILS.STARTING_ITEMS_NONE, UICOLOURS.GREY),
      );
      // Lua 2144
      const [w] = label.GetRegionSize();
      // Lua 2145
      label.SetPosition(left_align ? title_w / 2 - (title_w / 2 - w / 2) : 1, -35);
      // Lua 2146
      label.SetHAlign(left_align ? 'left' : 'middle');
    }
  }
}

/**
 * Lua 2101-2155: the items a character starts with, under a title. `tuning` holds the TUNING the game owns.
 */
export function MakeStartingInventoryWidget(
  tuning: CharacterTunings,
  c?: string,
  left_align?: boolean,
): StartingInventoryWidget {
  // Lua 2104
  const title = new Text('headerfont', 25, STRINGS.CHARACTER_DETAILS.STARTING_ITEMS_TITLE, UICOLOURS.GOLD_UNIMPORTANT);
  // Lua 2102
  const root = new StartingInventoryWidget(title, left_align, tuning);
  root.AddChild(title);
  // Lua 2105-2106. The title is placed by its region once laid out: its top left at the root.
  title.element.classList.add(left_align ? 'widget-title-topleft' : 'widget-title-top');
  // Lua 2107
  title.SetHAlign(left_align ? 'left' : 'middle');
  // Lua 2109
  root._invitems = root.AddChild(new Widget('items_root', document.createElement('div')));
  // Lua 2150
  if (c !== undefined) {
    // Lua 2151
    root.ChangeCharacter(c);
  }
  // Lua 2154
  return root;
}

/** The standard menu. Drawn on the left size and aligned to the bottom of the screen. */
export function StandardMenu(
  menuitems: readonly MenuItem[] | undefined,
  offset: number,
  horizontal: boolean,
  style?: MenuStyle,
  wrap?: boolean,
): Menu {
  // Lua 274
  const menu = new Menu(menuitems, offset, horizontal, style, wrap);
  // Lua 275
  menu.SetPosition(menuX, menuY);
  // Menus should start from the top as far as users are concerned.
  // Lua 277
  menu.reverse = true;
  // Lua 278
  return menu;
}

/** The ImageButton WardrobeButtonMinimal makes: the fields and method the template adds to it. */
export class WardrobeButtonMinimalButton extends ImageButton {
  icon!: AccountItemFrame;

  // Lua 458-460
  SetItem(item_id: string): void {
    this.icon.SetItem(item_id);
  }
}

export function WardrobeButtonMinimal(onclick: () => void): WardrobeButtonMinimalButton {
  // Lua 425-433. Not ported: image_scale {0.6} and image_offset {-10,1}, which only place the hidden texture.
  const btn = new WardrobeButtonMinimalButton(
    'images/global_redux.xml',
    'blank.tex', // never used, hidden
    undefined,
    undefined,
    undefined,
    'blank.tex',
  );
  btn.element.classList.add('widget-wardrobe-button-minimal');
  // Not ported (Lua 434): scale_on_focus = false: the DOM button does not scale on focus.
  // Lua 435
  btn.SetImageNormalColour(0); // we don't want anything shown for normal.
  // Lua 436
  btn.SetImageFocusColour(0); // use focus overlay instead.
  // Lua 437
  btn.SetImageSelectedColour(1);
  // Lua 439
  btn.ongainfocus = () => {
    // Lua 440
    btn.icon.ShowFocus(true);
  };
  // Lua 442
  btn.onlosefocus = () => {
    // Lua 443
    btn.icon.ShowFocus(false);
  };
  // Lua 445
  btn.onselect = () => {
    // Lua 446
    btn.icon.ShowSelect(true);
  };
  // Lua 448
  btn.onunselect = () => {
    // Lua 449
    btn.icon.ShowSelect(false);
  };
  // Lua 451
  btn.SetOnClick(onclick);
  // Lua 453
  btn.icon = btn.AddChild(new AccountItemFrame());
  // Lua 454
  btn.icon.SetStyle_Normal();
  // Lua 455
  btn.icon.SetScale(0.4);
  // Lua 456
  btn.icon.SetPosition(-114, 2);
  // Lua 462
  return btn;
}

/** The ImageButton StandardButton and IconButton make: the fields the templates add to it. */
export class StandardImageButton extends ImageButton {
  icon?: Image;
  label?: Text;
}

/** Common button. icon_data allows a square button that's sized relative to label. */
export function StandardButton(
  onclick: (() => void) | undefined,
  txt: string | undefined,
  size?: readonly [number, number],
  icon_data?: readonly [string, string],
): StandardImageButton {
  // Lua 555
  let prefix = 'button_carny_long';
  // Lua 556
  if (size && size.length === 2) {
    // Lua 557
    const ratio = size[0] / size[1];
    // Lua 558
    if (ratio > 4) {
      // Longer texture will look better at this aspect ratio.
      // Lua 560
      prefix = 'button_carny_xlong';
      // Lua 561
    } else if (ratio < 1.1) {
      // The closest we have to a tall button.
      // Lua 563
      prefix = 'button_carny_square';
    }
  }
  // Lua 566-570
  const btn = new StandardImageButton(
    'images/global_redux.xml',
    `${prefix}_normal.tex`,
    `${prefix}_hover.tex`,
    `${prefix}_disabled.tex`,
    `${prefix}_down.tex`,
  );
  btn.element.classList.add('widget-standard-button');
  // Lua 571
  if (onclick) {
    btn.SetOnClick(onclick);
  }
  // Lua 572
  btn.SetText(txt);
  // Lua 573
  btn.SetFont('chatfont');
  // Not ported (Lua 574): SetDisabledFont(CHATFONT): the disabled font is the font.
  // Lua 575
  if (size) {
    // Lua 576
    btn.ForceImageSize(size[0], size[1]);
    // Lua 577
    btn.SetTextSize(Math.ceil(size[1] * 0.45));
  }
  // Lua 579
  if (icon_data) {
    // Lua 580
    const width = btn.text.size;
    // Lua 581
    btn.icon = btn.text.AddChild(new Image(icon_data[0], icon_data[1]));
    // Lua 582
    btn.icon.ScaleToSize(width, width);
    // Lua 583
    let icon_x = 1;
    // Lua 584
    if (btn.text.GetString().length > 0) {
      // Lua 585
      const offset = width / 2;
      // Lua 586
      const padding = 5;
      // Lua 587
      icon_x = -btn.text.GetRegionSize()[0] / 2 - offset - padding;
      // Lua 588
      btn.text.SetPosition(offset, 0);
    } else {
      // If there's no text, btn.text is probably hidden. Parent to button instead.
      // Lua 594
      btn.icon = btn.AddChild(btn.icon);
    }
    // Lua 596
    btn.icon.SetPosition(icon_x, 0);
  }
  // Lua 598
  return btn;
}

/** How IconButton's label looks. */
export interface IconButtonTextInfo {
  readonly font?: Font;
  readonly size?: number;
  readonly colour?: Colour;
  readonly focus_colour?: Colour;
}

/** Standard-style square button with a custom icon on the button. Text label is not intended to be on the button! */
export function IconButton(
  iconAtlas: string,
  iconTexture: string,
  labelText: string,
  sideLabel: boolean,
  alwaysShowLabel: boolean,
  onclick: () => void,
  textinfo: IconButtonTextInfo = {},
): StandardImageButton {
  // Lua 606
  const btn = StandardButton(onclick, undefined, [70, 70], [iconAtlas, iconTexture]);
  // Lua 608-610: the parameter's default.
  // Lua 612
  if (sideLabel) {
    // A label to the left of the button.
    // Lua 614
    btn.label = btn.AddChild(
      new Text(textinfo.font ?? 'newfont', textinfo.size ?? 25, labelText, textinfo.colour ?? UICOLOURS.GOLD_CLICKABLE),
    );
    // Lua 615
    btn.label.SetRegionSize(150, 70);
    // Lua 616
    btn.label.EnableWordWrap(true);
    // Lua 617
    btn.label.SetHAlign('right');
    // Lua 618
    btn.label.SetPosition(-115, 2);
    // Lua 620
  } else if (alwaysShowLabel) {
    // A label below the button.
    // Lua 622
    btn.SetTextSize(25);
    // Lua 623
    btn.SetText(labelText);
    // Lua 624
    btn.text.SetPosition(1, -38);
    // Not ported (Lua 625): the drop shadow, which SetText does not make.
    // Lua 626
    btn.SetFont(textinfo.font ?? 'newfont');
    // Lua 627
    btn.SetTextColour(textinfo.colour ?? UICOLOURS.GOLD_CLICKABLE);
    // Lua 628
    btn.SetTextFocusColour(textinfo.focus_colour ?? UICOLOURS.GOLD_FOCUS);
  } else {
    // Only show hovertext.
    // Lua 632-638. The browser's tooltip shows the hover text: its font, offset, colour and background are not ported.
    btn.SetHoverText(labelText);
  }
  // Lua 641
  return btn;
}

/** The widget StandardSingleLineTextEntry makes. */
export class SingleLineTextEntry extends Widget {
  textbox_bg!: Image;
  textbox!: TextEdit;
}

/** Unlabelled text entry box. height and following arguments are optional. */
export function StandardSingleLineTextEntry(
  fieldtext: string | undefined,
  width_field: number,
  height = 40,
  font: Font = 'chatfont',
  font_size = 25,
  prompt_text?: string,
): SingleLineTextEntry {
  // Lua 1078: the parameter's default.
  // Lua 1079
  const textbox_font_ratio = 0.8;
  // Lua 1080
  const wdg = new SingleLineTextEntry('singleline textentry', document.createElement('div'));
  wdg.element.className = 'widget-textentry';
  // Lua 1081
  wdg.textbox_bg = wdg.AddChild(new Image('images/global_redux.xml', 'textbox3_gold_normal.tex'));
  // Lua 1082
  wdg.textbox_bg.ScaleToSize(width_field, height);
  // Lua 1083
  wdg.textbox = wdg.AddChild(new TextEdit(font, font_size * textbox_font_ratio, fieldtext, UICOLOURS.BLACK));
  // Not ported (Lua 1084): SetForceEdit: the input is edited as soon as it has the focus.
  // Lua 1085
  wdg.textbox.SetRegionSize(width_field - 30, height); // this needs to be slightly narrower than the BG because we don't have margins
  // Lua 1086: the input's text starts on the left.
  // Not ported (Lua 1087): SetFocusedImage: CSS swaps the box's look on hover and focus.
  // Lua 1089
  if (prompt_text) {
    // Lua 1090
    wdg.textbox.SetTextPrompt(prompt_text, UICOLOURS.GREY);
  }
  // Not ported (Lua 1093-1108): the focus forwarding and help text, which the input's own focus replaces.
  // Lua 1109
  return wdg;
}

/**
 * Lua 123-125, which is widgets/templates.lua 163-177 (TEMPLATES.old.BackgroundTint): a full-screen tint behind a
 * dialog, which also takes the clicks meant for the screens under it. The engine draws square.tex, a white square,
 * scaled to fill the screen (SCALEMODE_FILLSCREEN) and tinted; a box of the tint's colour draws the same.
 */
export function BackgroundTint(a?: number, rgb?: readonly [number, number, number]): Widget {
  // templates.lua 164-169
  const bg = new Widget('background_tint', document.createElement('div'));
  bg.element.className = 'widget-background-tint';
  // templates.lua 171-172
  a = a !== undefined ? a : 0.75;
  rgb = rgb !== undefined ? rgb : [0, 0, 0];
  // templates.lua 174
  bg.element.style.backgroundColor = `rgb(${rgb[0] * 255} ${rgb[1] * 255} ${rgb[2] * 255} / ${a})`;
  // templates.lua 176
  return bg;
}

/** A dialog's button: Menu's item, and the control that presses it (Lua 1907-1959). */
export interface DialogButton {
  readonly text: string;
  readonly cb: () => void;
  controller_control?: DialogControl;
}

/** The controls a dialog's buttons answer: CONTROL_CANCEL, and CONTROL_MENU_START that Esc also fires. */
export type DialogControl = 'cancel' | 'menu_start';

/** CurlyWindow's nine-slice, with the widgets it adds (Lua 1742, 1776, 1783). */
export type CurlyWindowWidget = NineSlice & { title?: Text; actions?: Menu; body?: Text };

/**
 * Lua 1725-1795: a curly-bordered dialog with a crown, its title in the top crown, its buttons in the bottom crown and
 * its body text in the middle. Not ported (Lua 1779): focus_forward: the buttons take the keyboard focus themselves.
 */
export function CurlyWindow(
  sizeX: number | undefined,
  sizeY: number | undefined,
  title_text: string | undefined,
  bottom_buttons: readonly DialogButton[] | undefined,
  button_spacing: number | undefined,
  body_text: string | undefined,
): CurlyWindowWidget {
  // Lua 1726
  const w: CurlyWindowWidget = new NineSlice('images/dialogcurly_9slice.xml');
  // Lua 1727
  const top = w.AddCrown('crown-top-fg.tex', 'middle', 'top', 0, 68);
  // Lua 1728
  const top_bg = w.AddCrown('crown-top.tex', 'middle', 'top', 0, 44);
  // Lua 1729
  top_bg.MoveToBack();
  // Background overlaps behind and foreground overlaps in front.
  // Lua 1732
  const bottom = w.AddCrown('crown-bottom-fg.tex', 'middle', 'bottom', 0, -14);
  // Lua 1733
  bottom.MoveToFront();
  // Ensure we're within the bounds of looking good and fitting on screen.
  // Lua 1736
  sizeX = Math.min(Math.max(sizeX ?? 200, 190), 1000);
  // Lua 1737
  sizeY = Math.min(Math.max(sizeY ?? 200, 90), 500);
  // Lua 1738
  w.SetSize(sizeX, sizeY);
  // Lua 1739
  w.SetScale(0.7, 0.7);
  // Lua 1741
  if (title_text) {
    // Lua 1742
    w.title = top.AddChild(new Text('headerfont', 40, title_text, UICOLOURS.GOLD_SELECTED));
    // Lua 1743
    w.title.SetPosition(0, -50);
    // Lua 1744
    w.title.SetRegionSize(600, 50);
    // Lua 1745
    w.title.SetHAlign('middle');
    // Not ported (Lua 1746-1748): JapaneseOnPS4, which never holds here.
  }
  // Lua 1751
  if (bottom_buttons) {
    // If plain text widgets are passed in, then Menu will use this style.
    // Otherwise, the style is ignored. Use appropriate style for the
    // amount of space for buttons. Different styles require different
    // spacing.
    // Lua 1756
    let style: MenuStyle = 'carny_long';
    // Lua 1757
    if (button_spacing === undefined) {
      // 1,2,3,4 buttons can be big at 210,420,630,840 widths.
      // Lua 1759
      const space_per_button = sizeX / bottom_buttons.length;
      // Lua 1760
      const has_space_for_big_buttons = space_per_button > 209;
      // Lua 1761
      if (has_space_for_big_buttons) {
        // Lua 1762
        style = 'carny_xlong';
        // Lua 1763
        button_spacing = 320;
      } else {
        // Lua 1765
        button_spacing = 230;
      }
    }
    // Lua 1768
    let button_height = 50;
    // Lua 1769
    const button_area_width = (button_spacing / 2) * bottom_buttons.length;
    // Lua 1770
    const is_tight_bottom_fit = button_area_width > (sizeX * 2) / 3;
    // Lua 1771
    if (is_tight_bottom_fit) {
      // Lua 1772
      button_height = 60;
    }
    // Does text need to be smaller than 30 for JapaneseOnPS4()?
    // Lua 1776
    w.actions = bottom.AddChild(new Menu(bottom_buttons, button_spacing, true, style, undefined, 30));
    // Lua 1777
    w.actions.SetPosition(-(button_spacing * (bottom_buttons.length - 1)) / 2, button_height);
  }
  // Lua 1782
  if (body_text) {
    // Lua 1783
    w.body = w.AddChild(new Text('chatfont', 28, body_text, UICOLOURS.WHITE));
    // Lua 1784
    w.body.EnableWordWrap(true);
    // Lua 1785
    w.body.SetPosition(0, 20);
    // Lua 1786
    let height_reduction = 0;
    // Lua 1787
    if (bottom_buttons) {
      // Lua 1788
      height_reduction = 30;
    }
    // Lua 1790
    w.body.SetRegionSize(sizeX, sizeY - height_reduction);
    // Lua 1791
    w.body.SetVAlign('middle');
  }
  // Lua 1794
  return w;
}

/**
 * Lua 1907-1959: the dialog's control handler, which presses the button bound to a control. Not ported (Lua 1937,
 * 1946-1956): the click sound and the help text, as the front end's sounds and controller prompts are not ported.
 */
export function ControllerFunctionsFromButtons(
  buttons: DialogButton[] | undefined,
): (control: DialogControl, down: boolean) => boolean {
  // Lua 1908
  if (!buttons || buttons.length === 0) {
    // Lua 1909
    return () => false;
  }
  // Lua 1912
  let has_controls_specified = false;
  // Lua 1913
  for (const v of buttons) {
    // Lua 1914
    if (v.controller_control) {
      // Lua 1915
      has_controls_specified = true;
      // Lua 1916
      break;
    }
  }
  // Lua 1919
  if (!has_controls_specified) {
    // If there are multiple options, assume the far right one is cancel.
    // If there's only one option, it's likely to have the focus so don't
    // create two inputs for the same option.
    // Lua 1923
    const last_button = buttons[buttons.length - 1];
    // Lua 1924
    if (buttons.length > 1 && last_button) {
      // Lua 1925
      last_button.controller_control = 'cancel';
    }
  }
  // Lua 1929
  function OnControl(control: DialogControl, down: boolean): boolean {
    // Lua 1930
    if (down) {
      // Lua 1931
      return false;
      // Hitting Esc fires both Pause and Cancel, so we can only handle pause
      // when coming from gamepads.
      // Lua 1934. Not ported: TheInput:ControllerAttached(): gamepads are not ported.
    } else if (control !== 'menu_start') {
      // Lua 1935
      for (const v of buttons!) {
        // Lua 1936
        if (control === v.controller_control) {
          // Lua 1938
          v.cb();
          // Lua 1939
          return true;
        }
      }
    }
    // Lua 1944
    return false;
  }
  // Lua 1958
  return OnControl;
}
