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
};

it('draws a plain clip in the batches, or in its own mesh when they do not hold it', () => {
  expect(spriteDrawing(plain)).toEqual({ by: 'batch' });
  expect(spriteDrawing({ ...plain, clipInBatch: false })).toEqual({ by: 'mesh' });
});

it.each(['skinLayers', 'animState', 'composites', 'symbolOverrides', 'hiddenLayers', 'buildOverrides'] as const)(
  'names %s as what takes a sprite out of the batches',
  because => {
    expect(spriteDrawing({ ...plain, [because]: true })).toEqual({ by: 'own', because });
  },
);
