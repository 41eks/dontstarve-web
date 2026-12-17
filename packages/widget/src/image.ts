import { createAtlasImage } from '@dontstarve-web/animation/atlasImage';
import { Widget } from './widget';

/** widgets/image.lua, displaying an indexed atlas element through the shared image cache. */
export class Image extends Widget<HTMLSpanElement> {
  private atlas?: string;
  private texture?: string;
  private region?: HTMLSpanElement;

  constructor(atlas: string, texture: string, className: string) {
    super('Image', document.createElement('span'));
    this.element.className = `widget-image ${className}`;
    this.SetTexture(atlas, texture);
  }

  SetTexture(atlas: string, texture: string): void {
    if (this.atlas === atlas && this.texture === texture) {
      return;
    }
    this.atlas = atlas;
    this.texture = texture;
    const region = createAtlasImage('widget-image-region', atlas, texture);
    if (this.region) {
      this.region.replaceWith(region);
    } else {
      this.element.prepend(region);
    }
    this.region = region;
  }

  ScaleToSize(width: number, height: number): void {
    this.element.style.width = `${Math.abs(width)}px`;
    this.element.style.height = `${Math.abs(height)}px`;
    this.element.style.scale = `${Math.sign(width)} ${Math.sign(height)}`;
  }
}
