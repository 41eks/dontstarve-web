import { Text, type Colour, type Font } from './text';
import { Widget } from './widget';

/** widgets/button.lua: a DOM button with the Lua button's text, click and selection. */
export class Button extends Widget<HTMLButtonElement> {
  /** Lua self.text, hidden until SetText. */
  readonly text: Text;
  /** Lua self.selected */
  private selected = false;
  onclick?: () => void;
  onselect?: () => void;
  onunselect?: () => void;
  ongainfocus?: (is_enabled: boolean) => void;
  onlosefocus?: (is_enabled: boolean) => void;
  /** widget.lua self.focus: the pointer is over the button or it has the keyboard focus. */
  focus = false;
  private textfocuscolour: Colour = [0, 0, 0, 1];
  private textcolour: Colour = [0, 0, 0, 1];
  private textselectedcolour: Colour = [0, 0, 0, 1];

  // Lua 5-28. Not ported: controls and help messages, which only controllers use.
  constructor(name = 'BUTTON') {
    super(name, document.createElement('button'));
    this.element.type = 'button';
    // Lua 16-19
    this.text = this.AddChild(new Text('newfont', 40));
    this.text.element.classList.add('widget-button-text');
    this.text.SetVAlign('middle');
    this.text.SetColour(this.textcolour);
    this.text.Hide();
    this.element.addEventListener('click', () => {
      // Lua 56-95: a disabled or selected button ignores the click.
      if (this.enabled && !this.selected) {
        this.onclick?.();
      }
    });
    // The pointer and the keyboard focus stand in for the front end's focus.
    const gain = (): void => {
      if (!this.focus) {
        this.focus = true;
        this.OnGainFocus();
      }
    };
    const lose = (): void => {
      if (this.focus && !this.element.matches(':hover, :focus-visible')) {
        this.focus = false;
        this.OnLoseFocus();
      }
    };
    this.element.addEventListener('pointerenter', gain);
    this.element.addEventListener('focus', gain);
    this.element.addEventListener('pointerleave', lose);
    this.element.addEventListener('blur', lose);
  }

  /** widget.lua SetFocus: the button takes the front end's focus, and with it the keyboard focus. */
  SetFocus(): void {
    this.element.focus({ preventScroll: true });
    if (!this.focus) {
      this.focus = true;
      this.OnGainFocus();
    }
  }

  /** Lua 103-116. Not ported (Lua 108-110): the mouseover sound. */
  protected OnGainFocus(): void {
    if (this.IsEnabled() && !this.IsSelected()) {
      this.text.SetColour(this.textfocuscolour);
    }
    this.ongainfocus?.(this.IsEnabled());
  }

  /** Lua 125-141 */
  protected OnLoseFocus(): void {
    if (!(!this.IsEnabled() || this.IsSelected())) {
      this.text.SetColour(this.textcolour);
    }
    this.onlosefocus?.(this.IsEnabled());
  }

  /** Lua 172-175 and OnSelect (Lua 184-198) */
  Select(): void {
    this.selected = true;
    this.element.setAttribute('aria-pressed', 'true');
    this.text.SetColour(this.textselectedcolour);
    this.onselect?.();
  }

  /** Lua 178-181 and OnUnselect (Lua 200-215) */
  Unselect(): void {
    this.selected = false;
    this.element.setAttribute('aria-pressed', 'false');
    this.text.SetColour(this.textcolour);
    this.onunselect?.();
  }

  /** Lua 217-219 */
  IsSelected(): boolean {
    return this.selected;
  }

  override Enable(): void {
    super.Enable();
    this.element.disabled = false;
  }

  override Disable(): void {
    super.Disable();
    this.element.disabled = true;
    this.OnDisable();
  }

  /** Lua 154-164 */
  protected OnDisable(): void {}

  /** Lua 235-237 */
  SetOnClick(fn: () => void): void {
    this.onclick = fn;
  }

  /** Lua 259-267 */
  SetFont(font: Font): void {
    this.text.SetFont(font);
  }

  /** Lua 279-289 */
  SetTextColour(colour: Colour): void {
    this.textcolour = colour;
    if (!this.selected) {
      this.text.SetColour(colour);
    }
  }

  /** Lua 291-301 */
  SetTextFocusColour(colour: Colour): void {
    this.textfocuscolour = colour;
    if (this.focus && !this.selected) {
      this.text.SetColour(colour);
    }
  }

  /** Lua 315-325 */
  SetTextSelectedColour(colour: Colour): void {
    this.textselectedcolour = colour;
    if (this.selected) {
      this.text.SetColour(colour);
    }
  }

  /** Lua 327-331 */
  SetTextSize(sz: number): void {
    this.text.SetSize(sz);
  }

  /** Lua 333-335 */
  GetText(): string {
    return this.text.GetString();
  }

  /** Lua 337-367. Not ported (Lua 355-364): the drop shadow, which no wardrobe button asks for. */
  SetText(msg?: string): void {
    if (msg) {
      this.text.SetString(msg);
      this.text.Show();
      this.element.setAttribute('aria-label', msg);
    } else {
      this.text.Hide();
    }
  }
}
