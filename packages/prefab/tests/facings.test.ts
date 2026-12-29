import { SpriteState } from '@dontstarve-web/display';
import { describe, expect, it } from 'vitest';
import { PrefabInstance } from '../src/prefabInstance';

const create = () => new PrefabInstance('test', new SpriteState({ name: 'idle', billboard: true }));
const drawn = (inst: PrefabInstance) => {
  const { facing, facingRotation, facingMode } = inst.sprite.sprite.value;
  return facingRotation === undefined ? { facing } : { facingRotation, facingMode };
};

describe('Transform:Set*Faced', () => {
  it('draws the heading with the last facings set, before and after it turns', () => {
    const inst = create();
    inst.setRotation(90);
    // The art of a prefab that sets no facings keeps the facing it declares.
    expect(drawn(inst)).toEqual({ facing: undefined });
    inst.SetFourFaced();
    expect(drawn(inst)).toEqual({ facingRotation: 90, facingMode: 4 });
    inst.SetSixFaced();
    inst.setRotation(45);
    expect(drawn(inst)).toEqual({ facingRotation: 45, facingMode: 6 });
  });

  it('keeps one view while SetNoFaced, and takes up the heading turned to meanwhile', () => {
    const inst = create();
    inst.SetSixFaced();
    inst.SetNoFaced();
    inst.setRotation(90);
    expect(drawn(inst)).toEqual({ facing: 0 });
    inst.SetSixFaced();
    expect(drawn(inst)).toEqual({ facingRotation: 90, facingMode: 6 });
  });

  it('draws the heading of a save record', () => {
    const inst = create();
    inst.SetEightFaced();
    inst.setSavedRotation(Math.PI / 2);
    expect(drawn(inst)).toEqual({ facingRotation: 90, facingMode: 8 });
  });
});
