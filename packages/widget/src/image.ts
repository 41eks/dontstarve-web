import { createAtlasImage, getAtlasImage } from '@dontstarve-web/animation/atlasImage';
import { Widget } from './widget';

/**
 * widgets/image.lua, displaying an indexed atlas element through the shared image cache. Without a class name the
 * image takes its texture's size, as the engine draws it; a class name leaves the size to CSS.
 */
export class Image extends Widget<HTMLSpanElement> {
  private atlas?: string;
  private texture?: string;
  private region?: HTMLSpanElement;
  /** ScaleToSize fixed the size, so the texture's own size no longer applies. */
  private sized: boolean;
  private hreg: 'left' | 'middle' | 'right' = 'middle';
  private vreg: 'top' | 'middle' | 'bottom' = 'middle';
  /** Where children sit: the image's position, which the registration point keeps off its centre. */
  private origin?: HTMLSpanElement;

  /** image.lua Image(atlas, tex): without them the image shows nothing until SetTexture. */
  constructor(atlas?: string, texture?: string, className?: string) {
    super('Image', document.createElement('span'));
    this.element.className = className === undefined ? 'widget-image' : `widget-image ${className}`;
    this.sized = className !== undefined;
    if (atlas !== undefined && texture !== undefined) {
      this.SetTexture(atlas, texture);
    }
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
    if (!this.sized) {
      getAtlasImage(atlas, texture).then(({ width, height }) => {
        if (!this.sized && this.atlas === atlas && this.texture === texture) {
          this.element.style.width = `${width}px`;
          this.element.style.height = `${height}px`;
        }
      }, console.error);
    }
  }

  /** Image:SetHRegPoint(anchor): the image's position names its left edge, centre or right edge. */
  SetHRegPoint(anchor: 'left' | 'middle' | 'right'): void {
    this.hreg = anchor;
    this.ApplyRegPoint();
  }

  /** Image:SetVRegPoint(anchor): the image's position names its top edge, centre or bottom edge. */
  SetVRegPoint(anchor: 'top' | 'middle' | 'bottom'): void {
    this.vreg = anchor;
    this.ApplyRegPoint();
  }

  override SetPosition(x: number, y: number): void {
    super.SetPosition(x, y);
    this.ApplyRegPoint();
  }

  private ApplyRegPoint(): void {
    const x = this.hreg === 'left' ? '0%' : this.hreg === 'right' ? '-100%' : '-50%';
    const y = this.vreg === 'top' ? '0%' : this.vreg === 'bottom' ? '-100%' : '-50%';
    this.element.style.translate = `${x} ${y}`;
    // The image scales about its registration point.
    const ox = this.hreg === 'left' ? '0%' : this.hreg === 'right' ? '100%' : '50%';
    const oy = this.vreg === 'top' ? '0%' : this.vreg === 'bottom' ? '100%' : '50%';
    this.element.style.transformOrigin = `${ox} ${oy}`;
    if (this.origin) {
      this.origin.style.left = ox;
      this.origin.style.top = oy;
    }
  }

  /**
   * Children are placed from the image's position, as the engine places them. With the registration point in the
   * middle, that is the texture's centre, and children are the element's own, as CSS layouts of them expect.
   */
  override AddChild<T extends Widget<HTMLElement>>(child: T): T {
    if (this.hreg === 'middle' && this.vreg === 'middle') {
      return super.AddChild(child);
    }
    if (!this.origin) {
      this.origin = document.createElement('span');
      this.origin.className = 'widget-image-origin';
      this.element.append(this.origin);
      this.ApplyRegPoint();
    }
    this.origin.append(child.element);
    return child;
  }

  /** Image:GetSize(): the texture's size, once its atlas has loaded. */
  async GetSize(): Promise<readonly [number, number]> {
    if (this.atlas === undefined || this.texture === undefined) {
      return [0, 0];
    }
    const { width, height } = await getAtlasImage(this.atlas, this.texture);
    return [width, height];
  }

  /** Image:SetSize(w, h): the texture is drawn at this size; unlike ScaleToSize, the scale is kept. */
  SetSize(width: number, height: number): void {
    this.sized = true;
    this.element.style.width = `${width}px`;
    this.element.style.height = `${height}px`;
  }

  ScaleToSize(width: number, height: number): void {
    this.sized = true;
    this.element.style.width = `${Math.abs(width)}px`;
    this.element.style.height = `${Math.abs(height)}px`;
    this.element.style.scale = `${Math.sign(width)} ${Math.sign(height)}`;
  }

  /** Image:SetTint(r, g, b, a): the colour channels of these callers are 1, so the tint is the alpha. */
  SetTint(r: number, g: number, b: number, a: number): void {
    this.element.style.opacity = String(a);
    this.element.style.filter = r === 1 && g === 1 && b === 1 ? '' : `brightness(${(r + g + b) / 3})`;
  }
}
