import { expect, it } from 'vitest';
import { spriteDrawing, type SpriteDrawingInputs } from '../src/spriteDrawing';

const plain: SpriteDrawingInputs = {
  clipInBatch: true,
  skinLayers: false,
  animState: false,
  composites: false,
  symbolOverrides: false,
  hiddenLayers: false,
  buildOverrides: false,
  batchableMaterials: true,
  plainMaterials: true,
};

it('draws a plain clip in the batches, or in its own mesh when they do not hold it', () => {
  expect(spriteDrawing(plain)).toEqual({ by: 'batch' });
  expect(spriteDrawing({ ...plain, clipInBatch: false })).toEqual({ by: 'mesh' });
});

it('keeps an added colour in the batches, which no shared mesh can carry', () => {
  const added = { ...plain, plainMaterials: false };
  expect(spriteDrawing(added)).toEqual({ by: 'batch' });
  expect(spriteDrawing({ ...added, clipInBatch: false })).toEqual({ by: 'own', because: 'materials' });
  expect(spriteDrawing({ ...added, batchableMaterials: false })).toEqual({ by: 'own', because: 'materials' });
});

it.each(['skinLayers', 'animState', 'composites', 'symbolOverrides', 'hiddenLayers', 'buildOverrides'] as const)(
  'names %s as what takes a sprite out of the batches',
  because => {
    expect(spriteDrawing({ ...plain, [because]: true })).toEqual({ by: 'own', because });
  },
);
