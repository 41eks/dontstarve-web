import { expect, it } from 'vitest';
import { SpriteState } from '@dontstarve-web/display';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { HAUNT_COOLDOWN_SMALL, type Haunter } from '../../componets/src/hauntable';
import { PrefabInstance } from '../src/prefabInstance';
import { AddHauntableCustomReaction, MakeHauntable, MakeHauntableDropFirstItem } from '../src/standardcomponents';

const ghost: Haunter = { hasTag: () => false, PushEvent: () => {} };

function haunted(setup: (inst: PrefabInstance, calls: string[]) => void) {
  const scheduler = new GameTimeScheduler();
  const inst = new PrefabInstance('haunted', new SpriteState({ name: 'idle' }));
  inst.BindScheduler(scheduler);
  const calls: string[] = [];
  setup(inst, calls);
  const hauntable = inst.components.hauntable!;
  return {
    calls,
    haunt() {
      const onhaunt = hauntable.onhaunt!;
      return onhaunt(inst, ghost);
    },
  };
}

it('runs a first reaction before the existing onhaunt only when it succeeds, keeping its own result', () => {
  let custom = false;
  const { calls, haunt } = haunted((inst, calls) => {
    MakeHauntable(inst);
    inst.components.hauntable!.SetOnHauntFn(() => (calls.push('existing'), false));
    AddHauntableCustomReaction(inst, () => (calls.push('custom'), custom), false, false, true);
  });

  expect(haunt()).toBe(false);
  expect(calls).toEqual(['custom']);

  custom = true;
  calls.length = 0;
  expect(haunt()).toBe(true);
  expect(calls).toEqual(['custom', 'existing']);
});

it('runs a second reaction after the existing onhaunt succeeds, or regardless with ignoreinitialresult', () => {
  const second = haunted((inst, calls) => {
    MakeHauntable(inst);
    inst.components.hauntable!.SetOnHauntFn(() => (calls.push('existing'), false));
    AddHauntableCustomReaction(inst, () => (calls.push('custom'), true), true);
  });
  expect(second.haunt()).toBe(false);
  expect(second.calls).toEqual(['existing']);

  const ignoring = haunted((inst, calls) => {
    MakeHauntable(inst);
    inst.components.hauntable!.SetOnHauntFn(() => (calls.push('existing'), false));
    AddHauntableCustomReaction(inst, () => (calls.push('custom'), true), true, true);
  });
  expect(ignoring.haunt()).toBe(true);
  expect(ignoring.calls).toEqual(['existing', 'custom']);
});

it('wraps MakeHauntableDropFirstItem, whose HAUNTFIX onhaunt only sets the small cooldown', () => {
  const scheduler = new GameTimeScheduler();
  const inst = new PrefabInstance('chester', new SpriteState({ name: 'idle' }));
  inst.BindScheduler(scheduler);
  MakeHauntableDropFirstItem(inst);
  AddHauntableCustomReaction(inst, () => true, false, false, true);
  const hauntable = inst.components.hauntable!;

  hauntable.DoHaunt(ghost);
  expect(hauntable.IsHaunted()).toBe(true);
  scheduler.advance(HAUNT_COOLDOWN_SMALL - 0.01);
  expect(hauntable.IsHaunted()).toBe(true);
  scheduler.advance(0.02);
  expect(hauntable.IsHaunted()).toBe(false);
});
