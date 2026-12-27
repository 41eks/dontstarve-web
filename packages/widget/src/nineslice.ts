import { Image } from './image';
import { Widget } from './widget';

// widgets/nineslice.lua

type HAnchor = 'left' | 'middle' | 'right';
type VAnchor = 'top' | 'middle' | 'bottom';

/** A sub-element and how the nine-slice lays it out (Lua 24-39). */
interface SubElement {
  readonly image: Image;
  offsetX: number;
  offsetY: number;
  halign: HAnchor;
  valign: VAnchor;
  resizew: boolean;
  resizeh: boolean;
}

// Lua 8-14
const OPPOSITE_H: Readonly<Record<HAnchor, HAnchor>> = { left: 'right', right: 'left', middle: 'middle' };
const OPPOSITE_V: Readonly<Record<VAnchor, VAnchor>> = { bottom: 'top', top: 'bottom', middle: 'middle' };

/** Lua 16-41 */
function SetupSubElement(
  element: Image,
  halign: HAnchor,
  valign: VAnchor,
  resizew?: boolean,
  resizeh?: boolean,
  offsetX?: number,
  offsetY?: number,
): SubElement {
  // Not ported (Lua 17-19): SetTexture: CreateSubElement already made the image with its texture.
  // Lua 21
  element.SetHRegPoint(OPPOSITE_H[halign]);
  // Lua 22
  element.SetVRegPoint(OPPOSITE_V[valign]);
  // Lua 24-39
  return {
    image: element,
    offsetX: offsetX ?? 0,
    offsetY: offsetY ?? 0,
    halign,
    valign,
    resizew: resizew ?? halign === 'middle',
    resizeh: resizeh ?? valign === 'middle',
  };
}

/** Lua 43-50 */
function CreateSubElement(
  self: NineSlice,
  atlas: string,
  tex: string,
  halign: HAnchor,
  valign: VAnchor,
  resizew?: boolean,
  resizeh?: boolean,
  offsetX?: number,
  offsetY?: number,
): SubElement {
  // Not ported (Lua 44-46): a nil texture: every caller names one.
  // Lua 47
  const element = self.AddChild(new Image(atlas, tex));
  // Lua 48-49
  return SetupSubElement(element, halign, valign, resizew, resizeh, offsetX, offsetY);
}

/** Lua 113-120. The texture's own size is known once its atlas loads. */
function ResizeSubElement(element: SubElement, w: number, h: number): void {
  // Lua 118-119
  void element.image.GetSize().then(([origw, origh]) => {
    element.image.SetSize(element.resizew ? w : origw, element.resizeh ? h : origh);
  });
}

/** Lua 122-143 */
function RepositionSubElement(element: SubElement, w: number, h: number): void {
  // Lua 126-127
  let xpos = 0;
  let ypos = 0;
  // Lua 128-134
  if (element.halign === 'left') {
    xpos = -w / 2 + element.offsetX;
  } else if (element.halign === 'middle') {
    xpos = element.offsetX;
  } else if (element.halign === 'right') {
    xpos = w / 2 + element.offsetX;
  }
  // Lua 135-141
  if (element.valign === 'bottom') {
    ypos = -h / 2 + element.offsetY;
  } else if (element.valign === 'middle') {
    ypos = element.offsetY;
  } else if (element.valign === 'top') {
    ypos = h / 2 + element.offsetY;
  }
  // Lua 142
  element.image.SetPosition(xpos, ypos);
}

/** Lua 145-152 */
function RescaleSubElement(element: SubElement, w: number, h: number): void {
  // Lua 151
  element.image.SetScale(!element.resizew ? w : 1, !element.resizeh ? h : 1);
}

/**
 * Lua 52-95: an image stretched to a size by its middle, with its edges and corners kept at their texture's size.
 * Not ported: AddTail, UpdateTail, SetTint and the debug panel (Lua 97-111, 180-196), which no ported caller uses.
 */
export class NineSlice extends Widget {
  readonly atlas: string;
  readonly mid_center: Image;
  private readonly elements: SubElement[];
  /** Counts SetSize calls, so the texture's own size applies only if nothing set a size before it loaded. */
  private sizes = 0;

  constructor(
    atlas: string,
    top_left = 'topleft.tex',
    top_center = 'top.tex',
    top_right = 'topright.tex',
    mid_left = 'left.tex',
    mid_center = 'center.tex',
    mid_right = 'right.tex',
    bottom_left = 'bottomleft.tex',
    bottom_center = 'bottom.tex',
    bottom_right = 'bottomright.tex',
  ) {
    // Lua 55
    super('NineSlice', document.createElement('div'));
    // Lua 57-65: the parameters' defaults.
    // Lua 67
    this.atlas = atlas;
    // The mid_center element is treated as the actual "widget" for sizing and alignment, the other
    // elements are "stuck on" to it.
    // Lua 72. Not ported (Lua 73-74): a nil mid_center, which no caller passes.
    this.mid_center = this.AddChild(new Image(atlas, mid_center));
    // Lua 77-88
    this.elements = [
      CreateSubElement(this, atlas, top_left, 'left', 'top'),
      CreateSubElement(this, atlas, top_center, 'middle', 'top'),
      CreateSubElement(this, atlas, top_right, 'right', 'top'),

      CreateSubElement(this, atlas, mid_left, 'left', 'middle'),
      CreateSubElement(this, atlas, mid_right, 'right', 'middle'),

      CreateSubElement(this, atlas, bottom_left, 'left', 'bottom'),
      CreateSubElement(this, atlas, bottom_center, 'middle', 'bottom'),
      CreateSubElement(this, atlas, bottom_right, 'right', 'bottom'),
    ];
    // Lua 91
    const sizes = this.sizes;
    void this.mid_center.GetSize().then(([w, h]) => {
      if (this.sizes === sizes) {
        this.SetSize(w, h);
      }
    });
  }

  /** Lua 154-160: scales the edges and corners, not the middle. */
  override SetScale(w: number, h = w): void {
    // Lua 156-159
    for (const element of this.elements) {
      RescaleSubElement(element, w, h);
    }
  }

  /** Lua 162-168 */
  SetSize(w: number, h: number): void {
    this.sizes++;
    // Lua 163
    this.mid_center.SetSize(w, h);
    // Lua 164-167
    for (const element of this.elements) {
      ResizeSubElement(element, w, h);
      RepositionSubElement(element, w, h);
    }
  }

  /** Lua 174-178 */
  AddCrown(image: string, hanchor: HAnchor, vanchor: VAnchor, offsetX: number, offsetY: number): Image {
    // Lua 175
    const crown = CreateSubElement(this, this.atlas, image, hanchor, vanchor, false, false, offsetX, offsetY);
    // Lua 176
    this.elements.push(crown);
    // Lua 177
    return crown.image;
  }
}
