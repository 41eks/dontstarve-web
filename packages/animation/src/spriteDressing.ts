import * as THREE from 'three';
import { isPremultipliedSrgbAtlas, PREMULTIPLIED_SRGB_TEXEL } from './atlasFormat';
import {
  findImage,
  type AnimElement,
  type Animation,
  type BuildImage,
  type Matrix2D,
  type ParsedBuild,
  type ResolvedSprite,
} from './animationAssets';
import { hasOceanShading, injectOceanShading } from './oceanShading';
import { SpriteStyle, styleFragment, type SpriteStyleValues } from './spriteStyle';
import { animStateVisible, drawOrder, resolveAnimStateSymbol, type ResolvedAnimState } from './animState';

/**
 * Per-entity appearance drawn over an animation frame: AnimState declarations, OverrideSymbol / AddOverrideBuild,
 * follower composites, tint and bloom. Factory controllers and shared archive sprites resolve their frames through it,
 * so both accept the same AnimState calls.
 */

/** AnimState:OverrideSymbol with a loaded build; the caller owns its materials. */
export interface SymbolOverride {
  build: ParsedBuild;
  materials: THREE.MeshBasicMaterial[];
  symbolHash: number;
}

/** A whole build drawn by AnimState:AddOverrideBuild; the caller owns its materials. */
export interface BuildOverride {
  readonly build: ParsedBuild;
  readonly materials: THREE.MeshBasicMaterial[];
}

/**
 * An effect's frame drawn as a part of its owner's art. A layered follower's (Follower:FollowSymbol's `layered`) is drawn
 * right after the `symbol`'s own art, in the symbol's full transform; a child's is drawn at `child`, before or after all
 * of the owner's art.
 */
export type CompositeSpriteFrame = FollowerFrame | ChildFrame;

interface ChildFrame {
  readonly sprites: readonly ResolvedSprite[];
  readonly child: ChildPlacement;
  readonly lightOverride?: number;
  readonly symbol?: undefined;
}

/** Where a child entity stands on its owner's billboard, drawn in its own scale and facing. */
export interface ChildPlacement {
  readonly behind: boolean;
  /** From the owner root's origin, or from `symbol`, in the owner root's frame. */
  readonly position: readonly [x: number, y: number, z: number];
  /** World units per animation pixel of its art: negative along y, and along x while it is mirrored. */
  readonly scale: readonly [x: number, y: number];
  /** The symbol it stands at, in none of its transform; the child is not drawn while the frame has no such symbol. */
  readonly symbol?: FollowedPoint;
}

interface FollowedPoint {
  readonly symbol: number;
  readonly x: number;
  readonly y: number;
  readonly frames?: SymbolFrames;
}

/** A followed symbol's point among the elements of a frame; undefined when the frame has no such symbol. */
export function symbolPoint(
  elements: readonly AnimElement[],
  { symbol, x, y, frames }: FollowedPoint,
): readonly [number, number] | undefined {
  const element = elements.findLast(element => element.imageHash === symbol && inSymbolFrames(element, frames));
  if (!element) {
    return undefined;
  }
  const [a, b, c, d, tx, ty] = element.matrix;
  return [a * x + c * y + tx, b * x + d * y + ty];
}

interface FollowerFrame {
  readonly sprites: readonly ResolvedSprite[];
  readonly symbol: number;
  readonly child?: undefined;
  /** FollowSymbol's frameBegin and frameEnd: it is drawn only on the symbol's frames from the first up to, not including, the second. */
  readonly symbolFrames?: SymbolFrames;
  /** The follower keeps its own orientation (FollowSymbol's `ownFacing`, or SetNoFaced): the owner's facing does not mirror it. */
  readonly ownFacing?: boolean;
  /** Follower:FollowSymbol's x/y offset, in the followed symbol's space. */
  readonly offset?: readonly [number, number];
  /** The follower's AnimState:SetScale(x, y): its own art scaled about its origin. */
  readonly scale?: readonly [number, number];
  /** The follower's AnimState:SetLightOverride: the minimum light of the parts without a symbol light override. */
  readonly lightOverride?: number;
}

/** A range of a symbol's frames: begin <= frame < end. */
export type SymbolFrames = readonly [begin: number, end: number];

export const inSymbolFrames = (element: Pick<AnimElement, 'imageIndex'>, frames: SymbolFrames | undefined): boolean =>
  !frames || (element.imageIndex >= frames[0] && element.imageIndex < frames[1]);

/**
 * `colour` / `amount` blend the art towards a colour (Wortox's portal tint); `add` is AnimState:SetAddColour's rgb. They are
 * the `tint` and `add` of the sprite's style.
 */
export interface SpriteTint {
  readonly colour: readonly number[];
  readonly amount: number;
  readonly add?: readonly number[];
}

export function sameComposites(a: readonly CompositeSpriteFrame[], b: readonly CompositeSpriteFrame[]): boolean {
  return a.length === b.length && a.every((frame, i) => sameComposite(frame, b[i]));
}

function sameComposite(a: CompositeSpriteFrame, b: CompositeSpriteFrame): boolean {
  if (a.sprites !== b.sprites || a.lightOverride !== b.lightOverride) {
    return false;
  }
  if (a.child || b.child) {
    return (
      a.child !== undefined &&
      b.child !== undefined &&
      a.child.behind === b.child.behind &&
      a.child.position.every((value, axis) => value === b.child!.position[axis]) &&
      a.child.scale.every((value, axis) => value === b.child!.scale[axis]) &&
      samePoint(a.child.symbol, b.child.symbol)
    );
  }
  return (
    a.symbol === b.symbol &&
    a.symbolFrames?.[0] === b.symbolFrames?.[0] &&
    a.symbolFrames?.[1] === b.symbolFrames?.[1] &&
    a.ownFacing === b.ownFacing &&
    a.offset?.[0] === b.offset?.[0] &&
    a.offset?.[1] === b.offset?.[1] &&
    a.scale?.[0] === b.scale?.[0] &&
    a.scale?.[1] === b.scale?.[1]
  );
}

const samePoint = (a: FollowedPoint | undefined, b: FollowedPoint | undefined): boolean =>
  a?.symbol === b?.symbol &&
  a?.x === b?.x &&
  a?.y === b?.y &&
  a?.frames?.[0] === b?.frames?.[0] &&
  a?.frames?.[1] === b?.frames?.[1];

/** OverrideSymbol first, then the override builds from the last added; undefined leaves the symbol to the sprite's builds. */
export function resolveOverrideArt(
  element: AnimElement,
  overrides: ReadonlyMap<number, SymbolOverride>,
  buildOverrides: ReadonlyMap<string, BuildOverride>,
): ResolvedSprite | null | undefined {
  const override = overrides.get(element.imageHash);
  if (override) {
    const image = findImage(override.build, override.symbolHash, element.imageIndex);
    return image ? { element, image, materials: override.materials } : null;
  }
  for (const build of [...buildOverrides.values()].reverse()) {
    const image = findImage(build.build, element.imageHash, element.imageIndex);
    if (image) {
      return { element, image, materials: build.materials };
    }
  }
  return undefined;
}

/** A private material of one sprite: its source, and the uniforms its program reads the style from. */
interface StyledMaterial {
  readonly material: THREE.MeshBasicMaterial;
  readonly source: THREE.MeshBasicMaterial;
  /** The alpha that is the material's own, which the style's opacity multiplies: a halo's. */
  readonly alpha: number;
}

interface StyleUniforms {
  readonly spriteAdd: { readonly value: THREE.Color };
  readonly spriteTintColour: { readonly value: THREE.Color };
  readonly spriteTintAmount: THREE.IUniform<number>;
  readonly spriteErosion: THREE.IUniform<number>;
  readonly spriteLight: THREE.IUniform<number>;
  readonly dstFloatParams: { readonly value: THREE.Vector3 };
  readonly dstOceanBlend: THREE.IUniform<number>;
}

/**
 * How a sprite's own materials take each field of its style; `InstancedSpriteBatches` has the same table for a batch.
 * `plain` is the value the source materials already show.
 */
const MESH_STYLE: {
  readonly [K in keyof SpriteStyleValues]: {
    plain(value: SpriteStyleValues[K]): boolean;
    uniform?(value: SpriteStyleValues[K], uniforms: StyleUniforms): void;
    material?(value: SpriteStyleValues[K], styled: StyledMaterial): void;
  };
} = {
  colour: {
    plain: ([r, g, b]) => r === 1 && g === 1 && b === 1,
    material: ([r, g, b], { material, source }) => {
      material.color.setRGB(source.color.r * r, source.color.g * g, source.color.b * b);
    },
  },
  opacity: {
    // Only a sprite with materials of its own changes it; the source's is the build's.
    plain: () => true,
    material: (opacity, { material, alpha }) => {
      material.opacity = opacity * alpha;
    },
  },
  add: {
    plain: ([r, g, b]) => r === 0 && g === 0 && b === 0,
    uniform: (add, { spriteAdd }) => spriteAdd.value.setRGB(...add),
  },
  tint: {
    plain: ({ amount }) => amount === 0,
    uniform: ({ colour, amount }, { spriteTintColour, spriteTintAmount }) => {
      spriteTintColour.value.setRGB(...colour);
      spriteTintAmount.value = amount;
    },
  },
  erosion: {
    plain: erosion => erosion === 0,
    uniform: (erosion, { spriteErosion }) => {
      spriteErosion.value = erosion;
    },
  },
  ocean: {
    plain: ocean => !hasOceanShading(ocean),
    uniform: ({ float, blend }, { dstFloatParams, dstOceanBlend }) => {
      dstFloatParams.value.set(...float);
      dstOceanBlend.value = blend;
    },
  },
  light: {
    plain: light => light === 0,
    uniform: (light, { spriteLight }) => {
      spriteLight.value = light;
    },
  },
};
const STYLE_FIELDS = Object.keys(MESH_STYLE) as (keyof SpriteStyleValues)[];
const plainField = <K extends keyof SpriteStyleValues>(style: SpriteStyleValues, field: K): boolean =>
  MESH_STYLE[field].plain(style[field]);

/**
 * The materials one sprite's own mesh draws with: the shared sources while its style is plain, else private copies that
 * take the style, whichever build, skin or override a part's art is of. Bloom halos are always the sprite's own.
 */
export class SpriteMaterialDresser {
  private readonly style: SpriteStyle;
  private readonly owned: boolean;
  private readonly uniforms: StyleUniforms = {
    spriteAdd: { value: new THREE.Color(0, 0, 0) },
    spriteTintColour: { value: new THREE.Color() },
    spriteTintAmount: { value: 0 },
    spriteErosion: { value: 0 },
    spriteLight: { value: 0 },
    dstFloatParams: { value: new THREE.Vector3() },
    dstOceanBlend: { value: 0 },
  };
  private readonly copies = new Map<THREE.MeshBasicMaterial, StyledMaterial>();
  private readonly halos = new Map<THREE.MeshBasicMaterial, Map<BuildImage, StyledMaterial>>();
  /** The styled list of each source list, so that a frame's parts keep sharing theirs. */
  private lists = new WeakMap<readonly THREE.MeshBasicMaterial[], THREE.MeshBasicMaterial[]>();
  private plain = true;

  /** `owned`: the sprite draws with materials of its own even while its style is plain. */
  constructor(style: SpriteStyle = new SpriteStyle(), owned = false) {
    this.style = style;
    this.owned = owned;
    this.refresh();
  }

  /** Gives the style's values to the materials; returns whether the sprite now draws with other ones. */
  refresh(): boolean {
    for (const field of STYLE_FIELDS) {
      this.writeUniforms(field);
    }
    for (const styled of this.copies.values()) {
      this.writeMaterial(styled);
    }
    for (const halos of this.halos.values()) {
      for (const styled of halos.values()) {
        this.writeMaterial(styled);
      }
    }
    const plain = !this.owned && STYLE_FIELDS.every(field => plainField(this.style, field));
    if (plain === this.plain) {
      return false;
    }
    this.plain = plain;
    this.lists = new WeakMap();
    return true;
  }

  private writeUniforms<K extends keyof SpriteStyleValues>(field: K): void {
    MESH_STYLE[field].uniform?.(this.style[field], this.uniforms);
  }
  private writeMaterial(styled: StyledMaterial): void {
    const write = <K extends keyof SpriteStyleValues>(field: K) =>
      MESH_STYLE[field].material?.(this.style[field], styled);
    STYLE_FIELDS.forEach(field => write(field));
  }

  /** What to draw a part's `materials` with. */
  dress(materials: THREE.MeshBasicMaterial[]): THREE.MeshBasicMaterial[] {
    if (this.plain) {
      return materials;
    }
    let list = this.lists.get(materials);
    if (!list) {
      this.lists.set(materials, (list = materials.map(source => this.copy(source))));
    }
    return list;
  }

  /** What to draw the bloom halo of a part with `image` with. */
  bloom(materials: readonly THREE.MeshBasicMaterial[], image: BuildImage): THREE.MeshBasicMaterial[] {
    return materials.map(source => {
      let halos = this.halos.get(source);
      if (!halos) {
        this.halos.set(source, (halos = new Map()));
      }
      let styled = halos.get(image);
      if (!styled) {
        const material = createBloomMaterial(source, image);
        halos.set(image, (styled = this.adopt({ material, source, alpha: material.opacity })));
      }
      return styled.material;
    });
  }

  private copy(source: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
    let styled = this.copies.get(source);
    if (!styled) {
      // clone() keeps the authored material properties and compile method, but omits the hooks a renderer installs on the
      // source: copying its lighting hook would install world lighting twice when this private material is drawn.
      this.copies.set(source, (styled = this.adopt({ material: source.clone(), source, alpha: 1 })));
    }
    return styled.material;
  }

  /** Makes the material's program read the style. */
  private adopt(styled: StyledMaterial): StyledMaterial {
    const { material } = styled;
    const compile = material.onBeforeCompile.bind(material),
      key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      for (const [name, uniform] of Object.entries(this.uniforms)) {
        shader.uniforms[name] = uniform;
      }
      // The world lighting reads each part's least light from this varying, as it does from a batch's instances.
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float spriteLightOverride;\nvarying float vSpriteLightOverride;\nuniform float spriteLight;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvSpriteLightOverride = max(spriteLightOverride, spriteLight);',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vSpriteLightOverride;\nuniform vec3 spriteAdd;\nuniform vec3 spriteTintColour;\nuniform float spriteTintAmount;\nuniform float spriteErosion;',
        )
        .replace('#include <color_fragment>', `#include <color_fragment>${STYLE_UNIFORM_FRAGMENT}`);
      const { dstFloatParams, dstOceanBlend } = this.uniforms;
      injectOceanShading(shader, { kind: 'uniforms', float: dstFloatParams, blend: dstOceanBlend });
    };
    material.customProgramCacheKey = () => `${key}:sprite-style`;
    this.writeMaterial(styled);
    return styled;
  }

  dispose(): void {
    for (const { material } of this.copies.values()) {
      material.dispose();
    }
    this.copies.clear();
    for (const halos of this.halos.values()) {
      for (const { material } of halos.values()) {
        material.dispose();
      }
    }
    this.halos.clear();
  }
}

const STYLE_UNIFORM_FRAGMENT = styleFragment({
  add: 'spriteAdd',
  erosion: 'spriteErosion',
  tint: { colour: 'spriteTintColour', amount: 'spriteTintAmount' },
});

/** What one sprite draws over its frame elements. */
export interface FrameDressing {
  readonly animState?: ResolvedAnimState;
  readonly composites: readonly CompositeSpriteFrame[];
  /** The drawn frame is mirrored by the sprite's facing. */
  readonly mirrored: boolean;
  /** AnimState:SetBloomEffectHandle, of the sprite's own parts alone. */
  readonly bloom?: boolean;
  readonly materials: SpriteMaterialDresser;
  /** A child's placement as a matrix among the sprite's elements; undefined while it is not drawn. */
  childMatrix?(child: ChildPlacement, elements: readonly AnimElement[]): Matrix2D | undefined;
  /** The sprite's own hidden layers and symbols, besides the AnimState's. */
  visible(element: AnimElement): boolean;
  /** The sprite's own art for a symbol that no follower or AnimState declaration replaces. */
  resolveArt(element: AnimElement): ResolvedSprite | undefined;
}

const MIRROR: Matrix2D = [-1, 0, 0, 1, 0, 0];

/** A follower's parts under `matrix`, at its own scale and in its own light. */
function placed(fx: FollowerFrame, matrix: Matrix2D): ResolvedSprite[] {
  return fx.sprites.map(sprite => ({
    ...sprite,
    element: { ...sprite.element, matrix: composeSpriteMatrix(scaled(matrix, fx.scale), sprite.element.matrix) },
    lightOverride: sprite.lightOverride ?? fx.lightOverride,
  }));
}

/** The parts of the children before or after their owner's art: seen, and bloomed if they are, but not picked. */
function childParts(dressing: FrameDressing, elements: readonly AnimElement[], behind: boolean): ResolvedSprite[] {
  return dressing.composites.flatMap(({ child, sprites, lightOverride }) => {
    const matrix = child?.behind === behind ? dressing.childMatrix?.(child, elements) : undefined;
    return matrix
      ? sprites.map(sprite => ({
          ...sprite,
          element: { ...sprite.element, matrix: composeSpriteMatrix(matrix, sprite.element.matrix) },
          lightOverride: sprite.lightOverride ?? lightOverride,
          unpickable: true,
        }))
      : [];
  });
}

/** One drawn frame of `frames` (the clip's and any skin layers'), in DST layer order, with the sprite's dressing applied. */
export function resolveDressedFrame(
  frames: readonly Animation['frames'][number][],
  dressing: FrameDressing,
): ResolvedSprite[] {
  const { animState, composites } = dressing;
  const followers = new Map<number, FollowerFrame[]>();
  // Each halo part, with the unpadded image its blur is bounded to.
  const halos = new Map<ResolvedSprite, BuildImage>();
  // The followers' parts: other entities, which come in materials of their own style and take none of this sprite's.
  const foreign = new Set<ResolvedSprite>();
  for (const fx of composites) {
    if (fx.child) {
      continue;
    }
    const entries = followers.get(fx.symbol) ?? [];
    entries.push(fx);
    followers.set(fx.symbol, entries);
  }
  const sprites = frames.flatMap(frame =>
    drawOrder(frame.elements, animState?.exchanges)
      .filter(element => (!animState || animStateVisible(animState, element)) && dressing.visible(element))
      .flatMap(element => {
        // Layered followers are drawn after the symbol's own art, which the owner's build may not have. They are their
        // own entities; the owner's symbol light override and bloom are for its own art.
        const followed = (followers.get(element.imageHash) ?? [])
          .filter(fx => inSymbolFrames(element, fx.symbolFrames))
          .flatMap(fx => {
            const matrix = followMatrix(element.matrix, fx.offset);
            return placed(fx, fx.ownFacing && dressing.mirrored ? composeSpriteMatrix(matrix, MIRROR) : matrix);
          });
        const declared = animState && resolveAnimStateSymbol(animState, element);
        const own = declared ?? dressing.resolveArt(element);
        const parts = own === undefined ? [] : Array.isArray(own) ? own : [own];
        const light = animState?.symbolLightOverrides.get(element.imageHash);
        const colour = animState?.symbolMultColours.get(element.imageHash);
        const dressed =
          light === undefined && colour === undefined
            ? parts
            : parts.map(part => ({
                ...part,
                ...(light === undefined ? {} : { lightOverride: light }),
                ...(colour === undefined ? {} : { multColour: colour }),
              }));
        const bloomed = animState?.blooms.has(element.imageHash)
          ? dressed.flatMap(part => [bloomHalo(part, halos), part])
          : dressed;
        followed.forEach(part => foreign.add(part));
        return followed.length > 0 ? [...bloomed, ...followed] : bloomed;
      }),
  );
  const own = sprites.map(sprite => {
    if (foreign.has(sprite)) {
      return sprite;
    }
    const halo = halos.get(sprite);
    return {
      ...sprite,
      ...(dressing.bloom ? { bloom: true } : {}),
      materials: halo ? dressing.materials.bloom(sprite.materials, halo) : dressing.materials.dress(sprite.materials),
    };
  });
  const { elements } = frames[0];
  return [...childParts(dressing, elements, true), ...own, ...childParts(dressing, elements, false)];
}

const BLOOM_PADDING = 12;

/** The halo of a bloomed part: its image padded so the blur has room, drawn just behind it. */
function bloomHalo(part: ResolvedSprite, halos: Map<ResolvedSprite, BuildImage>): ResolvedSprite {
  const { image } = part;
  const halo = {
    ...part,
    image: {
      ...image,
      width: image.width + BLOOM_PADDING * 2,
      height: image.height + BLOOM_PADDING * 2,
      bbx: image.bbx! - BLOOM_PADDING,
      bby: image.bby! - BLOOM_PADDING,
    },
  };
  halos.set(halo, image);
  return halo;
}

/** Local approximation of SetBloomEffectHandle: an additive blur of the part's own atlas art, bounded to its image. */
function createBloomMaterial(base: THREE.MeshBasicMaterial, image: BuildImage): THREE.MeshBasicMaterial {
  const material = base.clone();
  material.name += ':bloom';
  material.blending = THREE.AdditiveBlending;
  material.opacity = 0.6;
  material.alphaTest = 0.001;
  const premultiplied = isPremultipliedSrgbAtlas(base.map);
  material.onBeforeCompile = shader => {
    shader.uniforms.hatBloomBounds = {
      value: new THREE.Vector4(
        image.bbx! / image.canvasWidth!,
        image.bby! / image.canvasHeight!,
        (image.bbx! + image.width) / image.canvasWidth!,
        (image.bby! + image.height) / image.canvasHeight!,
      ),
    };
    shader.uniforms.hatBloomStep = {
      value: new THREE.Vector2(BLOOM_PADDING / 2 / image.canvasWidth!, BLOOM_PADDING / 2 / image.canvasHeight!),
    };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `
      #include <common>
      uniform vec4 hatBloomBounds;
      uniform vec2 hatBloomStep;
      ${premultiplied ? `#define DST_PREMULTIPLIED_SRGB_MAP\n${PREMULTIPLIED_SRGB_TEXEL}` : ''}
    `,
      )
      .replace(
        '#include <map_fragment>',
        `
      vec4 halo = vec4(0.0);
      float weights = 0.0;
      for (int x = -2; x <= 2; x++) {
        for (int y = -2; y <= 2; y++) {
          vec2 delta = vec2(float(x), float(y));
          vec2 uv = vMapUv + delta * hatBloomStep;
          float weight = exp(-dot(delta, delta) * 0.5);
          weights += weight;
          if (all(greaterThanEqual(uv, hatBloomBounds.xy))
            && all(lessThanEqual(uv, hatBloomBounds.zw))) {
            vec4 texel = texture2D(map, uv);
            #ifdef DST_PREMULTIPLIED_SRGB_MAP
              texel = dstPremultipliedSrgbTexel(texel);
            #endif
            halo += vec4(texel.rgb * texel.a, texel.a) * weight;
          }
        }
      }
      diffuseColor *= vec4(halo.rgb / max(halo.a, 0.0001), halo.a / weights);
    `,
      );
  };
  material.customProgramCacheKey = () => `dst-hat-bloom-v1${premultiplied ? ':premultiplied-srgb' : ''}`;
  return material;
}

/** A follower's placement with its own AnimState scale applied to its art. */
function scaled(matrix: Matrix2D, scale: readonly [number, number] | undefined): Matrix2D {
  return scale ? composeSpriteMatrix(matrix, [scale[0], 0, 0, scale[1], 0, 0]) : matrix;
}

/** A followed symbol's transform moved by the follower's offset in that symbol's space. */
function followMatrix(matrix: Matrix2D, offset: readonly [number, number] | undefined): Matrix2D {
  return offset ? composeSpriteMatrix(matrix, [1, 0, 0, 1, offset[0], offset[1]]) : matrix;
}

export function composeSpriteMatrix(parent: Matrix2D, child: Matrix2D): Matrix2D {
  const [a, b, c, d, tx, ty] = parent,
    [e, f, g, h, ux, uy] = child;
  return [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h, a * ux + c * uy + tx, b * ux + d * uy + ty];
}
