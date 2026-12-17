import { getAtlasImage, type AtlasImageRegion } from '@dontstarve-web/animation/atlasImage';

const atlasPath = 'images/crafting_menu.xml';

/** craftingmenu_hud.lua HEIGHT and craftingmenu_widget.lua MakeFrame(500, HEIGHT): the menu's content box in UI units. */
export const CRAFTING_FRAME = { width: 500, height: 600 } as const;

// constants.lua BROWN, the tint of the filter panel's line_horizontal_white divider.
const BROWN = 'rgb(97 73 46)';

/**
 * MakeFrame's images in their draw order, centred at (x, y) with +y up from the frame centre and sized by ScaleToSize
 * (a negative size mirrors the image). The two horizontal_bar dividers sit at the recipe grid's top and bottom.
 */
export function MakeFramePieces(width: number, height: number, filters_height: number, grid_h: number) {
  return [
    // Lua 563-583
    { name: 'backing.tex', x: 0, y: 0, width: width + 10, height: height + 18, alpha: 0.5 },
    { name: 'side.tex', x: -width / 2 - 8, y: 1, width: -26, height: -(height - 20) },
    { name: 'side.tex', x: width / 2 + 8, y: 1, width: 26, height: height - 20 },
    { name: 'top.tex', x: 0, y: height / 2 + 10, width: 534, height: 38 },
    { name: 'bottom.tex', x: 0, y: -height / 2 - 8, width: 534, height: 38 },
    // Lua 599-605
    { name: 'horizontal_bar.tex', x: 0, y: height / 2 - filters_height, width: 502, height: 15 },
    { name: 'horizontal_bar.tex', x: 0, y: height / 2 - filters_height - grid_h - 2, width: 502, height: 15 },
  ];
}

/** Paint MakeFrame's images into one CSS background around the 500 × 600 content box. */
export function createCraftingBackground(
  background: HTMLElement,
  width: number,
  height: number,
  filters_height: number,
  grid_h: number,
): { setScale(scale: number): void; dispose(): void } {
  const PIECES = MakeFramePieces(width, height, filters_height, grid_h);
  const BOUNDS = { left: -width / 2 - 21, right: width / 2 + 21, top: height / 2 + 29, bottom: -height / 2 - 27 };
  // Lua MakeFilterPanel 879-882: divider below the top row.
  const FILTER_LINE = { x: 0, y: height / 2 - 48, width: width - 40, height: 4 };
  background.style.left = `${BOUNDS.left + width / 2}px`;
  background.style.top = `${height / 2 - BOUNDS.top}px`;
  background.style.width = `${BOUNDS.right - BOUNDS.left}px`;
  background.style.height = `${BOUNDS.top - BOUNDS.bottom}px`;
  let disposed = false;
  let version = 0;
  let ratio = 0;
  let imageUrl: string | undefined;

  const names = [...new Set(PIECES.map(({ name }) => name))];
  const assets = Promise.all([
    Promise.all(names.map(name => getAtlasImage(atlasPath, name))),
    getAtlasImage('images/ui.xml', 'line_horizontal_white.tex'),
  ]).then(async ([list, line]) => {
    const image = new Image();
    image.src = list[0].imageUrl;
    const source = new Image();
    source.src = line.imageUrl;
    await Promise.all([image.decode(), source.decode()]);
    const divider = document.createElement('canvas');
    divider.width = line.width;
    divider.height = line.height;
    const mask = divider.getContext('2d')!;
    mask.drawImage(source, line.x, line.y, line.width, line.height, 0, 0, line.width, line.height);
    mask.globalCompositeOperation = 'source-in';
    mask.fillStyle = BROWN;
    mask.fillRect(0, 0, line.width, line.height);
    return {
      image,
      divider,
      regions: new Map<string, AtlasImageRegion>(names.map((name, index) => [name, list[index]])),
    };
  });

  const render = async (pixelRatio: number, requestVersion: number) => {
    const { image, divider, regions } = await assets;
    if (disposed || requestVersion !== version) {
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((BOUNDS.right - BOUNDS.left) * pixelRatio);
    canvas.height = Math.ceil((BOUNDS.top - BOUNDS.bottom) * pixelRatio);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D context is unavailable');
    }
    // UI units about the frame centre, +y up.
    context.setTransform(pixelRatio, 0, 0, -pixelRatio, -BOUNDS.left * pixelRatio, BOUNDS.top * pixelRatio);
    for (const { name, x, y, width, height, alpha = 1 } of PIECES) {
      const region = regions.get(name)!;
      context.save();
      context.globalAlpha = alpha;
      context.translate(x, y);
      // Image rows run downwards: flip back so the texture is upright, then mirror by the size's signs.
      context.scale(Math.sign(width), -Math.sign(height));
      const w = Math.abs(width),
        h = Math.abs(height);
      context.drawImage(image, region.x, region.y, region.width, region.height, -w / 2, -h / 2, w, h);
      context.restore();
    }
    context.drawImage(
      divider,
      FILTER_LINE.x - FILTER_LINE.width / 2,
      FILTER_LINE.y - FILTER_LINE.height / 2,
      FILTER_LINE.width,
      FILTER_LINE.height,
    );

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(value => (value ? resolve(value) : reject(new Error('Unable to encode crafting background'))));
    });
    if (disposed || requestVersion !== version) {
      return;
    }
    const nextUrl = URL.createObjectURL(blob);
    try {
      const composed = new Image();
      composed.src = nextUrl;
      await composed.decode();
      if (disposed || requestVersion !== version) {
        URL.revokeObjectURL(nextUrl);
        return;
      }
      const previousUrl = imageUrl;
      imageUrl = nextUrl;
      background.style.backgroundImage = `url("${nextUrl}")`;
      background.dataset.loaded = 'true';
      delete background.dataset.error;
      if (previousUrl) {
        URL.revokeObjectURL(previousUrl);
      }
    } catch (error) {
      URL.revokeObjectURL(nextUrl);
      throw error;
    }
  };

  // Handle a failed source decode even while the panel remains collapsed.
  void assets.catch((error: unknown) => {
    if (!disposed) {
      background.dataset.error = error instanceof Error ? error.message : String(error);
    }
  });

  return {
    /** Repaint for the menu's on-screen scale, so the frame stays sharp at every HUD size. */
    setScale(scale: number) {
      const next = Math.max(scale * (window.devicePixelRatio || 1), 0.25);
      if (disposed || next === ratio) {
        return;
      }
      ratio = next;
      delete background.dataset.loaded;
      const requestVersion = ++version;
      void render(next, requestVersion).catch((error: unknown) => {
        if (disposed || requestVersion !== version) {
          return;
        }
        ratio = 0;
        background.dataset.error = error instanceof Error ? error.message : String(error);
      });
    },
    dispose() {
      disposed = true;
      version++;
      if (imageUrl) {
        URL.revokeObjectURL(imageUrl);
      }
    },
  };
}
