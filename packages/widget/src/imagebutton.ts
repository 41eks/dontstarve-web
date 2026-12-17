import { Image } from './image';
import { Widget } from './widget';

/** widgets/imagebutton.lua: the button's image changes with focus and selection. */
export class ImageButton extends Widget<HTMLButtonElement> {
  private readonly normal: Image;
  private readonly highlight: Image;
  private readonly selected?: Image;

  constructor(atlas: string, normal: string, highlight: string, selected?: string) {
    super('ImageButton', document.createElement('button'));
    this.element.type = 'button';
    this.element.className = 'widget-image-button';
    this.normal = this.AddChild(new Image(atlas, normal, 'widget-button-normal'));
    this.highlight = this.AddChild(new Image(atlas, highlight, 'widget-button-highlight'));
    if (selected) {
      this.selected = this.AddChild(new Image(atlas, selected, 'widget-button-selected'));
    }
  }

  SetTextures(atlas: string, normal: string, highlight: string): void {
    this.normal.SetTexture(atlas, normal);
    this.highlight.SetTexture(atlas, highlight);
  }

  Select(): void {
    this.element.setAttribute('aria-pressed', 'true');
    this.selected?.Show();
  }

  Unselect(): void {
    this.element.setAttribute('aria-pressed', 'false');
    this.selected?.Hide();
  }
}
