import {
  atlasPixels,
  findImage,
  loadAnimationArchive,
  loadBuild,
  type Animation,
  type BuildPackage,
} from './animationAssets';

/** UIAnim art: one build with its atlases as canvases, and the bank's animations when the archive has them. */
export interface UiAnimAsset {
  readonly buildPackage: BuildPackage;
  readonly atlases: HTMLCanvasElement[];
  readonly animations: Map<string, Animation>;
  /** AnimState:SetMultColour, baked into cached copies of the atlases. */
  readonly tinted: Map<string, HTMLCanvasElement[]>;
}

export type Rgb = readonly [number, number, number];

const requests = new Map<string, Promise<UiAnimAsset>>();

function atlasCanvas(width: number, height: number, pixels: Uint8Array): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(width, height);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  return canvas;
}

export function uiAnimAsset(buildPackage: BuildPackage, animations: Animation[] = []): UiAnimAsset {
  return {
    buildPackage,
    atlases: buildPackage.atlases.map(atlas => atlasCanvas(atlas.width, atlas.height, atlasPixels(atlas))),
    animations: new Map(animations.map(animation => [animation.name, animation])),
    tinted: new Map(),
  };
}

/** Loads `anim/<name>.zip`; a build-only archive (an icon build) has no animations. */
export function loadUiAnim(animRoot: string, name: string, withAnimation = true): Promise<UiAnimAsset> {
  const key = `${animRoot}/${name}`;
  let request = requests.get(key);
  if (!request) {
    request = withAnimation
      ? loadAnimationArchive(`${name}.zip`, animRoot).then(archive =>
          uiAnimAsset(archive.buildPackage, archive.animations.animations),
        )
      : loadBuild(`${name}.zip`, animRoot).then(buildPackage => uiAnimAsset(buildPackage));
    requests.set(key, request);
    void request.catch(() => requests.delete(key));
  }
  return request;
}

function tintedAtlases(asset: UiAnimAsset, color: Rgb): HTMLCanvasElement[] {
  const key = color.join(',');
  let atlases = asset.tinted.get(key);
  if (atlases) {
    return atlases;
  }
  atlases = asset.atlases.map(source => {
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(source, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let pixel = 0; pixel < image.data.length; pixel += 4) {
      for (let channel = 0; channel < 3; channel++) {
        image.data[pixel + channel] *= color[channel];
      }
    }
    context.putImageData(image, 0, 0);
    return canvas;
  });
  asset.tinted.set(key, atlases);
  return atlases;
}

export function requireAnimation(asset: UiAnimAsset, name: string): Animation {
  const animation = asset.animations.get(name);
  if (!animation) {
    throw new Error(`${asset.buildPackage.build.name} has no animation ${name}`);
  }
  return animation;
}

export interface SymbolOverride {
  readonly asset: UiAnimAsset;
  readonly symbol: number;
}

export interface DrawOptions {
  /** AnimState:SetMultColour (rgb) */
  readonly tint?: Rgb;
  /** AnimState:SetMultColour (alpha) */
  readonly alpha?: number;
  /** AnimState:OverrideSymbol, keyed by the original symbol hash. */
  readonly overrides?: ReadonlyMap<number, SymbolOverride>;
  /** AnimState:Hide(layer), by layer hash. */
  readonly hiddenLayers?: ReadonlySet<number>;
  /** AnimState:HideSymbol(symbol), by symbol hash. */
  readonly hiddenSymbols?: ReadonlySet<number>;
  /** AnimState:AddOverrideBuild: whole builds beneath `overrides`, the last added on top. */
  readonly overrideBuilds?: readonly UiAnimAsset[];
  /** Widget:SetScale */
  readonly scale?: readonly [number, number];
  /** Widget:SetRotation, in clockwise degrees. */
  readonly rotation?: number;
}

/**
 * Atlas texels per build unit. An image's rectangle is in build units, which a downscaled atlas (ui_krampusbag_2x8)
 * holds in fewer texels. The build's size is inferred from UVs, so a full-size atlas comes out up to 0.04% off 1;
 * it is sampled on whole texels.
 */
function texelDensity(atlasSize: number, buildSize: number): number {
  const density = atlasSize / buildSize;
  return Math.abs(density - 1) < 0.001 ? 1 : density;
}

export function drawFrame(
  context: CanvasRenderingContext2D,
  asset: UiAnimAsset,
  animation: Animation,
  frame: number,
  options: DrawOptions = {},
): void {
  context.save();
  if (options.rotation) {
    context.rotate((options.rotation * Math.PI) / 180);
  }
  if (options.scale) {
    context.scale(options.scale[0], options.scale[1]);
  }
  if (options.alpha !== undefined) {
    context.globalAlpha *= options.alpha;
  }
  for (const element of [...animation.frames[frame].elements].sort((a, b) => b.z - a.z)) {
    if (options.hiddenLayers?.has(element.layerHash) || options.hiddenSymbols?.has(element.imageHash)) {
      continue;
    }
    const override = options.overrides?.get(element.imageHash);
    const source =
      override?.asset ??
      options.overrideBuilds?.findLast(build => build.buildPackage.build.symbols.has(element.imageHash)) ??
      asset;
    const image = findImage(source.buildPackage.build, override?.symbol ?? element.imageHash, element.imageIndex);
    if (!image) {
      continue;
    }
    const atlases = options.tint ? tintedAtlases(source, options.tint) : source.atlases;
    const atlas = atlases[image.sampler ?? 0];
    const sx = texelDensity(atlas.width, image.canvasWidth!),
      sy = texelDensity(atlas.height, image.canvasHeight!);
    context.save();
    context.transform(...element.matrix);
    context.drawImage(
      atlas,
      image.bbx! * sx,
      image.bby! * sy,
      image.width * sx,
      image.height * sy,
      image.x - image.width / 2,
      image.y - image.height / 2,
      image.width,
      image.height,
    );
    context.restore();
  }
  context.restore();
}

export interface UiAnimBounds {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

/** The union of every clip's frame bounds, in whole build units, so that one canvas and origin fit all clips. */
export function uiAnimBounds(asset: UiAnimAsset): UiAnimBounds {
  const { build } = asset.buildPackage;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const animation of asset.animations.values()) {
    for (const { imageHash, imageIndex, matrix } of animation.frames.flatMap(frame => frame.elements)) {
      const image = findImage(build, imageHash, imageIndex);
      if (!image) {
        continue;
      }
      const [a, b, c, d, tx, ty] = matrix;
      for (const x of [image.x - image.width / 2, image.x + image.width / 2]) {
        for (const y of [image.y - image.height / 2, image.y + image.height / 2]) {
          minX = Math.min(minX, a * x + c * y + tx);
          minY = Math.min(minY, b * x + d * y + ty);
          maxX = Math.max(maxX, a * x + c * y + tx);
          maxY = Math.max(maxY, b * x + d * y + ty);
        }
      }
    }
  }
  if (!Number.isFinite(minX)) {
    throw new Error(`${build.name} has no drawable frames`);
  }
  minX = Math.floor(minX);
  minY = Math.floor(minY);
  return { minX, minY, width: Math.ceil(maxX) - minX, height: Math.ceil(maxY) - minY };
}

/** AnimState:SetPercent(anim, percent). */
export function percentFrame(animation: Animation, percent: number): number {
  return Math.max(0, Math.min(animation.frames.length - 1, Math.floor(percent * animation.frames.length)));
}

/** GetCurrentAnimationLength, in milliseconds. */
export function animationLength(asset: UiAnimAsset, name: string): number {
  const animation = requireAnimation(asset, name);
  return (animation.frames.length / animation.frameRate) * 1000;
}

const canonical = new WeakMap<Animation, readonly number[]>();

/**
 * Each frame's first frame with the same elements. A clip whose frames are identical, like sanity_arrow's four empty
 * "neutral" frames, draws one picture while it loops.
 */
export function canonicalFrames(animation: Animation): readonly number[] {
  let frames = canonical.get(animation);
  if (!frames) {
    const first = new Map<string, number>();
    frames = animation.frames.map((frame, index) => {
      const key = JSON.stringify(frame.elements);
      if (!first.has(key)) {
        first.set(key, index);
      }
      return first.get(key)!;
    });
    canonical.set(animation, frames);
  }
  return frames;
}
