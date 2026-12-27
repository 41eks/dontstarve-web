import type { Colour, Font } from './text';
import { Widget } from './widget';

/**
 * widgets/textedit.lua over a DOM input, which does the editing, the cursor and the IME. Not ported: the engine's
 * edit window, help text, validation and controller input.
 */
export class TextEdit extends Widget<HTMLInputElement> {
  /** Lua 246-248: called with the string when Enter is pressed. */
  OnTextEntered?: (str: string) => void;
  /** Lua 321-323: called after each character is typed. */
  OnTextInputted?: () => void;

  constructor(font: Font, size: number, text: string | undefined, colour: Colour) {
    super('TextEdit', document.createElement('input'));
    this.element.type = 'text';
    this.element.className = `widget-textedit widget-font-${font}`;
    this.element.style.fontSize = `${size}px`;
    this.element.style.color = `rgba(${colour[0] * 255}, ${colour[1] * 255}, ${colour[2] * 255}, ${colour[3]})`;
    this.element.value = text ?? '';
    this.element.addEventListener('input', () => this.OnTextInputted?.());
    this.element.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        this.OnTextEntered?.(this.GetString());
      }
      // The typed keys belong to the box, not to the game's controls.
      event.stopPropagation();
    });
  }

  /** Lua 75-90 */
  SetString(str: string): void {
    this.element.value = str;
  }

  GetString(): string {
    return this.element.value;
  }

  /** Lua 92-122: editing is the input's focus. */
  SetEditing(editing: boolean): void {
    if (editing) {
      this.element.focus();
    } else {
      this.element.blur();
    }
  }

  /** Lua 480-482 */
  SetTextLengthLimit(limit: number): void {
    this.element.maxLength = limit;
  }

  /** Lua 602-612: the input's placeholder. Not ported: the prompt's colour, which CSS gives. */
  SetTextPrompt(prompt_text: string, _colour: Colour): void {
    this.element.placeholder = prompt_text;
  }

  SetRegionSize(w: number, h: number): void {
    this.element.style.width = `${w}px`;
    this.element.style.height = `${h}px`;
  }
}
