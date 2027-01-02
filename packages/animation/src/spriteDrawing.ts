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
  /** The materials carry nothing but what a batch instance can take. */
  readonly batchableMaterials: boolean;
  readonly plainMaterials: boolean;
}

/** `batch`: an instance in the shared batches. `mesh`: its own mesh of the appearance every such sprite has. `own`: frames resolved for it alone. */
export type SpriteDrawing =
  | { readonly by: 'batch' | 'mesh' }
  | {
      readonly by: 'own';
      readonly because:
        | Exclude<keyof SpriteDrawingInputs, 'clipInBatch' | 'batchableMaterials' | 'plainMaterials'>
        | 'materials';
    };

const BATCH: SpriteDrawing = { by: 'batch' };
const MESH: SpriteDrawing = { by: 'mesh' };
const MATERIALS: SpriteDrawing = { by: 'own', because: 'materials' };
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
  // An added colour or a bloom alone leaves a batched clip in its batch, whose instance takes it.
  if (!(inputs.clipInBatch ? inputs.batchableMaterials : inputs.plainMaterials)) {
    return MATERIALS;
  }
  return inputs.clipInBatch ? BATCH : MESH;
}
