import { Widget } from './widget';

/** constants.lua RGB colours, components 0-1 and alpha. */
export type Colour = readonly [number, number, number, number];

/** constants.lua UICOLOURS used by the wardrobe screens. */
export const UICOLOURS = {
  WHITE: [1, 1, 1, 1],
  BLACK: [0, 0, 0, 1],
  IVORY: [236 / 255, 232 / 255, 223 / 255, 1],
  GREY: [0.57, 0.57, 0.57, 1],
  GOLD_UNIMPORTANT: [213 / 255, 213 / 255, 203 / 255, 1],
  GOLD_SELECTED: [245 / 255, 243 / 255, 222 / 255, 1],
  GOLD_CLICKABLE: [215 / 255, 210 / 255, 157 / 255, 1],
  GOLD_FOCUS: [251 / 255, 193 / 255, 92 / 255, 1],
  HIGHLIGHT_GOLD: [243 / 255, 217 / 255, 161 / 255, 1],
  GOLD: [202 / 255, 174 / 255, 118 / 255, 1],
} as const satisfies Record<string, Colour>;

/** constants.lua ANCHOR_* for SetHAlign / SetVAlign. */
export type Anchor = 'middle' | 'left' | 'right' | 'top' | 'bottom';

/** fonts.lua names; each is a CSS class that picks the font. */
export type Font = 'talkingfont' | 'headerfont' | 'chatfont' | 'newfont' | 'bodytextfont' | 'titlefont';

/** constants.lua PORTAL_TEXT_COLOUR */
export const PORTAL_TEXT_COLOUR: Colour = [243 / 255, 244 / 255, 243 / 255, 1];

function css([r, g, b, a]: Colour): string {
  return `rgb(${r * 255} ${g * 255} ${b * 255} / ${a})`;
}

/** widgets/text.lua: the engine TextWidget is a DOM span sized in UI units. */
export class Text extends Widget<HTMLSpanElement> {
  font!: Font;
  size!: number;
  colour!: Colour;
  string?: string;

  // Lua 3-18
  constructor(font: Font, size: number, text?: string, colour?: Colour) {
    // Lua 4-6
    super('Text', document.createElement('span'));
    this.element.className = 'widget-text';
    // Lua 8-9
    this.SetFont(font);
    // Lua 11
    this.SetSize(size);
    // Lua 13
    this.SetColour(colour ?? [1, 1, 1, 1]);
    // Lua 15-17
    if (text !== undefined) {
      this.SetString(text);
    }
  }

  /** Lua 56-59 */
  SetColour(colour: Colour): void {
    this.colour = colour;
    this.element.style.color = css(colour);
  }

  GetColour(): Colour {
    return this.colour;
  }

  /** Lua 85-88 */
  SetFont(font: Font): void {
    this.element.classList.remove(`widget-font-${this.font}`);
    this.font = font;
    this.element.classList.add(`widget-font-${font}`);
  }

  /** Lua 90-96. Not ported (Lua 91-93): LOC.GetTextScale, 1 for the Chinese strings. */
  SetSize(sz: number): void {
    this.element.style.fontSize = `${sz}px`;
    this.size = sz;
  }

  /** Lua 102-104 */
  SetRegionSize(w: number, h: number): void {
    this.element.style.width = `${w}px`;
    this.element.style.height = `${h}px`;
  }

  /** Lua 106-108 */
  GetRegionSize(): readonly [number, number] {
    return [this.element.offsetWidth, this.element.offsetHeight];
  }

  /** Lua 114-117 */
  SetString(str?: string): void {
    this.string = str;
    this.element.textContent = str ?? '';
  }

  /** Lua 119-121 */
  GetString(): string {
    return this.string ?? '';
  }

  /**
   * Lua 260-303: the string wrapped to `maxwidth` on at most `maxlines` lines, the last one cut with an ellipsis. The
   * browser wraps and cuts the lines the engine measures. Not ported: maxcharsperline, shrink_to_fit and
   * linebreak_string, which the ported callers do not pass.
   */
  SetMultilineTruncatedString(str: string | undefined, maxlines: number, maxwidth: number): void {
    this.SetString(str);
    this.element.style.whiteSpace = 'pre-wrap';
    this.element.style.width = 'max-content';
    this.element.style.maxWidth = `${maxwidth}px`;
    this.element.style.display = '-webkit-box';
    this.element.style.setProperty('-webkit-box-orient', 'vertical');
    this.element.style.setProperty('-webkit-line-clamp', String(maxlines));
    this.element.style.overflow = 'hidden';
  }

  /** Lua 305-307 */
  SetVAlign(anchor: Anchor): void {
    this.element.style.alignContent = anchor === 'top' ? 'start' : anchor === 'bottom' ? 'end' : 'center';
  }

  /** Lua 309-311 */
  SetHAlign(anchor: Anchor): void {
    this.element.style.textAlign = anchor === 'left' ? 'left' : anchor === 'right' ? 'right' : 'center';
  }

  /** Lua 313-315 */
  EnableWordWrap(enable: boolean): void {
    this.element.style.whiteSpace = enable ? 'pre-wrap' : 'pre';
  }

  /** text.lua's rotation through inst.UITransform:SetRotation. */
  SetRotation(degrees: number): void {
    this.element.style.rotate = `${-degrees}deg`;
  }
}
