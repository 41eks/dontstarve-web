import { NO_OCEAN_SHADING } from '@dontstarve-web/animation/oceanShading';
import type { DisplayEngine } from './displayEngine';
import type { SpriteJson } from './spriteState';

/** One effect of the json on the drawn sprite: the fields it reads, and what it gives the sprite for them. */
export interface SpriteLookEffect {
  readonly on: readonly (keyof SpriteJson)[];
  /** Covers a field that is cleared too: the sprite then gets the value it was built with. */
  apply(engine: DisplayEngine, json: SpriteJson): void;
}

/**
 * How the json looks apart from its art, clip and named appearance. An effect runs when a field it reads changes, and for
 * every newly drawn sprite, which starts with none of it. They run in this order.
 */
export const SPRITE_LOOK: readonly SpriteLookEffect[] = [
  { on: ['colour'], apply: (engine, { colour }) => engine.setColour(colour ?? [1, 1, 1]) },
  // The fade multiplies this every frame.
  { on: ['opacity', 'distanceFade'], apply: (engine, { opacity }) => engine.setOpacity(opacity ?? 1) },
  { on: ['tint'], apply: (engine, { tint }) => engine.setTint?.(tint ?? { colour: [1, 1, 1], amount: 0 }) },
  { on: ['playbackRate'], apply: (engine, { playbackRate }) => engine.setPlaybackRate?.(playbackRate ?? 1) },
  { on: ['erosion'], apply: (engine, { erosion }) => engine.setErosion?.(erosion ?? 0) },
  { on: ['animScale'], apply: (engine, { animScale }) => engine.setAnimScale?.(...(animScale ?? ([1, 1] as const))) },
  {
    on: ['oceanShading'],
    apply: (engine, { oceanShading }) => engine.setOceanShading?.(oceanShading ?? NO_OCEAN_SHADING),
  },
  { on: ['lightOverride'], apply: (engine, { lightOverride }) => engine.setLightOverride?.(lightOverride ?? 0) },
  // Ground art and its mesh order are declared for good: SpriteState has no call that clears them.
  { on: ['ground'], apply: (engine, { ground }) => ground && engine.setGround?.(ground.renderOrder, ground.flat) },
  {
    on: ['meshOrder'],
    apply: (engine, { meshOrder }) => meshOrder !== undefined && engine.setMeshOrder?.(meshOrder),
  },
  { on: ['depthOffset'], apply: (engine, { depthOffset }) => engine.setDepthOffset?.(depthOffset ?? false) },
  { on: ['visualHeight'], apply: (engine, { visualHeight }) => engine.setVisualHeight(visualHeight ?? 0) },
];

/** Every json write passes here for every effect, so it allocates nothing. */
function concerns({ on }: SpriteLookEffect, json: SpriteJson, last: SpriteJson | undefined, fresh: boolean): boolean {
  for (const field of on) {
    if (json[field] !== last?.[field] || (fresh && json[field] !== undefined)) {
      return true;
    }
  }
  return false;
}

/** Applies what changed since `last`, or for a newly drawn sprite everything `json` declares. */
export function applySpriteLook(
  engine: DisplayEngine,
  json: SpriteJson,
  last: SpriteJson | undefined,
  fresh: boolean,
): void {
  for (const effect of SPRITE_LOOK) {
    if (concerns(effect, json, last, fresh)) {
      effect.apply(engine, json);
    }
  }
}
