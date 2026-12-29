import bounds from './visualBounds.json' with { type: 'json' };
import type { PrefabInstance } from './prefabInstance';
import { TheSim } from './TheSim';

/** The bounding box height of each frame of a clip, in anim.bin pixels, by animation archive. */
const BOUNDS: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>> = bounds;
/** Animation pixels to a DST unit. */
const PIXELS_PER_UNIT = 150;

/**
 * `bby2 - bby1` of AnimState:GetVisualBB(), in DST units: the height of the frame the entity is on, from the imported
 * anim.bin, so it does not wait for art. An entity without a logical clip clock is taken at the first frame of the clip
 * it last played. The engine's box is taken to be scaled as the art is.
 */
export function GetVisualHeight(inst: PrefabInstance): number {
  const archive = TheSim.animationArchive(inst.prefab);
  const { name } = inst.sprite.sprite.value.clip;
  const heights = archive === undefined ? undefined : BOUNDS[archive]?.[name];
  if (heights === undefined) {
    throw new Error(`Missing visual bounds of ${inst.prefab} (${archive}: ${name}); see import-visual-bounds.py`);
  }
  const frame = inst.AnimState.GetCurrentAnimationFrameOrFirst();
  return (heights[Math.min(frame, heights.length - 1)] / PIXELS_PER_UNIT) * inst.scale.y;
}
