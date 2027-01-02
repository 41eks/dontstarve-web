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
  /** A batch instance can carry the sprite's style (`batchDrawsStyle`). */
  readonly styleInBatch: boolean;
}

/**
 * `batch`: an instance in the shared batches. `mesh`: its own mesh of the appearance every such sprite has, kept out of the
 * batches by its `style` if they would otherwise draw the clip. `own`: frames resolved for it alone.
 */
export type SpriteDrawing =
  | { readonly by: 'batch' }
  | { readonly by: 'mesh'; readonly because?: 'style' }
  | { readonly by: 'own'; readonly because: Exclude<keyof SpriteDrawingInputs, 'clipInBatch' | 'styleInBatch'> };

const BATCH: SpriteDrawing = { by: 'batch' };
const MESH: SpriteDrawing = { by: 'mesh' };
const STYLED_MESH: SpriteDrawing = { by: 'mesh', because: 'style' };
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
  if (!inputs.clipInBatch) {
    return MESH;
  }
  return inputs.styleInBatch ? BATCH : STYLED_MESH;
}
