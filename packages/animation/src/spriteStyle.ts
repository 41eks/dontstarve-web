import { NO_OCEAN_SHADING, sameOceanShading, type SpriteOceanShading } from './oceanShading';

type Rgb = readonly [number, number, number];

/**
 * What one entity's AnimState declares of the whole sprite's colouring, whichever pipeline draws it: a mesh of its own
 * writes it to its private materials (`SpriteMaterialDresser`), a shared batch to its instance's attributes
 * (`InstancedSpriteBatches`). Each has a table with a row a field, so a field added here does not compile until both
 * say what they do with it.
 */
export interface SpriteStyleValues {
  /** AnimState:SetMultColour's rgb. */
  readonly colour: Rgb;
  /** AnimState:SetMultColour's alpha, in place of the alpha the build was loaded with. */
  readonly opacity: number;
  /** AnimState:SetAddColour's rgb, added to the art in proportion to its alpha. */
  readonly add: Rgb;
  /** The art blended towards a colour by `amount` (Wortox's portal tint). */
  readonly tint: { readonly colour: Rgb; readonly amount: number };
  /** AnimState:SetErosionParams's amount, 0 (whole) to 1 (gone). */
  readonly erosion: number;
  /** AnimState:SetFloatParams and SetOceanBlendParams. */
  readonly ocean: SpriteOceanShading;
  /** AnimState:SetLightOverride: the least world light on the sprite; a symbol's own override is its parts'. */
  readonly light: number;
}

const sameRgb = (a: Rgb, b: Rgb): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const sameNumber = (a: number, b: number): boolean => a === b;

const FIELDS: {
  readonly [K in keyof SpriteStyleValues]: {
    readonly initial: SpriteStyleValues[K];
    same(a: SpriteStyleValues[K], b: SpriteStyleValues[K]): boolean;
  };
} = {
  colour: { initial: [1, 1, 1], same: sameRgb },
  opacity: { initial: 1, same: sameNumber },
  add: { initial: [0, 0, 0], same: sameRgb },
  tint: {
    initial: { colour: [1, 1, 1], amount: 0 },
    same: (a, b) => a.amount === b.amount && sameRgb(a.colour, b.colour),
  },
  erosion: { initial: 0, same: sameNumber },
  ocean: { initial: NO_OCEAN_SHADING, same: sameOceanShading },
  light: { initial: 0, same: sameNumber },
};

/** One sprite's style: the only copy of these values, which both pipelines read. */
export class SpriteStyle implements SpriteStyleValues {
  colour: Rgb;
  opacity: number;
  add = FIELDS.add.initial;
  tint = FIELDS.tint.initial;
  erosion = FIELDS.erosion.initial;
  ocean = FIELDS.ocean.initial;
  light = FIELDS.light.initial;
  private changes = 0;

  constructor(colour: Rgb = FIELDS.colour.initial, opacity = FIELDS.opacity.initial) {
    this.colour = colour;
    this.opacity = opacity;
  }

  /** Moves past its last value whenever a field changes. */
  get version(): number {
    return this.changes;
  }

  /** Returns whether the value is another one. */
  set<K extends keyof SpriteStyleValues>(field: K, value: SpriteStyleValues[K]): boolean {
    if (FIELDS[field].same(this[field], value)) {
      return false;
    }
    (this as SpriteStyleValues as { -readonly [F in K]: SpriteStyleValues[F] })[field] = value;
    this.changes++;
    return true;
  }
}

/** GLSL expressions of a sprite's style in a fragment shader: uniforms of its own material, or varyings of its instance. */
export interface StyleExpressions {
  readonly add: string;
  readonly erosion: string;
  /** The shared batches draw no tint, which `batchesDraw` keeps out of them. */
  readonly tint?: { readonly colour: string; readonly amount: string };
}

/**
 * What both pipelines do to a fragment after `color_fragment`, where the art is already multiplied by the colour and the
 * opacity: blend it to the tint, add the added colour, then cut it away in noise over its atlas texels.
 */
export const styleFragment = ({ add, erosion, tint }: StyleExpressions): string => `
      ${tint ? `diffuseColor.rgb = mix(diffuseColor.rgb, ${tint.colour}, ${tint.amount});` : ''}
      diffuseColor.rgb += ${add} * diffuseColor.a;
      if (${erosion} > 0.0) {
        float erosionNoise = fract(sin(dot(vMapUv * 1024.0, vec2(12.9898, 78.233))) * 43758.5453);
        if (erosionNoise < ${erosion}) discard;
      }
`;
