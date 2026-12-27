import { Button } from './button';
import { Image } from './image';

/** widgets/imagebutton.lua: one image per state, which CSS picks from the button's hover, focus, press and selection. */
export class ImageButton extends Button {
  private readonly normal: Image;
  private readonly highlight: Image;
  private readonly image_selected?: Image;
  /** Lua self.image, which shows each state's texture: here an image per state. */
  private readonly images: Image[] = [];
  size_x?: number;
  size_y?: number;

  /** Lua 4-21 and SetTextures (Lua 43-77). Not ported: image_scale and image_offset, unused by these buttons. */
  constructor(atlas: string, normal: string, focus?: string, disabled?: string, down?: string, selected?: string) {
    super('ImageButton');
    this.element.classList.add('widget-image-button');
    this.normal = this.AddChild(new Image(atlas, normal, 'widget-button-normal'));
    this.highlight = this.AddChild(new Image(atlas, focus ?? normal, 'widget-button-highlight'));
    this.images.push(this.normal, this.highlight);
    if (disabled) {
      this.images.push(this.AddChild(new Image(atlas, disabled, 'widget-button-disabled')));
    }
    if (down) {
      this.images.push(this.AddChild(new Image(atlas, down, 'widget-button-down')));
    }
    // Lua 64: image_selected = selected or disabled
    const selectedTexture = selected ?? disabled;
    if (selectedTexture) {
      this.image_selected = this.AddChild(new Image(atlas, selectedTexture, 'widget-button-selected'));
      this.images.push(this.image_selected);
    }
    // The images are below the button's text.
    this.text.MoveToFront();
  }

  /** Lua self.image:SetTint(r, g, b, a): the image in every state. */
  SetImageTint(r: number, g: number, b: number, a: number): void {
    for (const image of this.images) {
      image.SetTint(r, g, b, a);
    }
  }

  SetTextures(atlas: string, normal: string, highlight: string): void {
    this.normal.SetTexture(atlas, normal);
    this.highlight.SetTexture(atlas, highlight);
  }

  /** Lua 37-41 */
  ForceImageSize(x: number, y: number): void {
    this.size_x = x;
    this.size_y = y;
    this.element.style.width = `${x}px`;
    this.element.style.height = `${y}px`;
  }

  /** Lua 307-353: the alpha of each state's image; every caller keeps the colour channels at 1. */
  SetImageNormalColour(alpha: number): void {
    this.normal.element.style.opacity = String(alpha);
  }

  SetImageFocusColour(alpha: number): void {
    this.highlight.element.style.opacity = String(alpha);
  }

  SetImageSelectedColour(alpha: number): void {
    if (this.image_selected) {
      this.image_selected.element.style.opacity = String(alpha);
    }
  }
}
