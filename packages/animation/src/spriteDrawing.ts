/** What decides how a sprite's frame is drawn, apart from the frame itself. */
export interface SpriteDrawingInputs {
  /** The clip playing is one the shared batches draw. */
  readonly clipInBatch: boolean;
  /** Clips of the skin's own banks are drawn over the frame. */
  readonly skinLayers: boolean;
  readonly animState: boolean;
  /** Followers are merged into the frame. */
  readonly composites: boolean;
  readonly symbolOverrides: boolean;
  readonly hiddenLayers: boolean;
  readonly buildOverrides: boolean;
}

/**
 * `batch`: an instance in the shared batches. `mesh`: its own mesh of the appearance every such sprite has, for a clip the
 * batches do not hold. `own`: frames resolved for it alone. A sprite's style decides none of it: both pipelines draw it all.
 */
export type SpriteDrawing =
  | { readonly by: 'batch' }
  | { readonly by: 'mesh' }
  | { readonly by: 'own'; readonly because: Exclude<keyof SpriteDrawingInputs, 'clipInBatch'> };

const BATCH: SpriteDrawing = { by: 'batch' };
const MESH: SpriteDrawing = { by: 'mesh' };
const DRESSING = (
  ['skinLayers', 'animState', 'composites', 'symbolOverrides', 'hiddenLayers', 'buildOverrides'] as const
).map(because => ({ because, drawing: { by: 'own', because } as SpriteDrawing }));

/** The one place that decides whether a sprite stays in the shared batches, and what takes it out of them. */
export function spriteDrawing(inputs: SpriteDrawingInputs): SpriteDrawing {
  for (const { because, drawing } of DRESSING) {
    if (inputs[because]) {
      return drawing;
    }
  }
  return inputs.clipInBatch ? BATCH : MESH;
}
