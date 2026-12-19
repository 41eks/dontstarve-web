import { expect, it, vi } from 'vitest';
import { scheduler } from '../src/gameTimeScheduler';
import { Growable } from '../src/growable';
import { createEmptyEntity } from '../../prefab/src/prefabInstance';
import { addComponent } from '../../prefab/src/components';

function setup() {
  const inst = createEmptyEntity('growable_host').instance;
  const fn = [vi.fn(), vi.fn(), vi.fn()],
    growfn = [vi.fn(), vi.fn(), vi.fn()];
  const component = addComponent(inst, 'growable', Growable);
  component.stages = [10, 20, 30].map((time, i) => ({ time: () => time, fn: fn[i], growfn: growfn[i] }));
  component.loopstages = true;
  component.StartGrowing();
  return { inst, component, fn, growfn };
}

it('keeps discrete deadlines stable, grows through the stages, loops, and stops', () => {
  const s = setup(),
    snapshot = s.component.timer.value;
  try {
    scheduler.advance(4);
    expect(s.component.timer.value).toBe(snapshot);
    expect(s.component.OnSave()).toEqual({ stage: 1, time: 6 });
    scheduler.advance(56);
    expect(s.component.GetStage()).toBe(1);
    expect(s.component.timer.value).toEqual({ status: 'scheduled', targettime: 70 });
    expect(s.growfn.map(fn => fn.mock.calls.length)).toEqual([1, 1, 1]);
    expect(s.growfn[1].mock.calls[0]).toEqual([s.inst, 2, s.component.stages![1]]);
    s.component.StopGrowing();
    scheduler.advance(100);
    expect(s.component.timer.value).toEqual({ status: 'stopped' });
    expect(s.component.DoGrowth()).toBe(false);
  } finally {
    s.inst.remove();
  }
});

it('keeps the deadline through sleep and saves, catches up on wake, and holds paused growth', () => {
  const s = setup();
  s.inst.setActive(false);
  scheduler.advance(35);
  expect(s.component.GetStage()).toBe(1);
  // Lua: targettime stays while asleep, and sleeptime counts from when it fell asleep.
  const saved = s.component.OnSave();
  expect(saved).toEqual({ stage: 1, time: 0, sleeptime: 35 });
  s.inst.remove();
  // Loading the save starts a new world session; the loaded entity is asleep until its tile wakes.
  scheduler.Reset();
  const restored = setup();
  try {
    restored.inst.setActive(false);
    restored.component.OnLoad(saved);
    restored.inst.setActive(true);
    // LongUpdate(35): stage 2 at 0 s, stage 3 at 20 s, and 15 s left of stage 3's 30.
    expect(restored.component.GetStage()).toBe(3);
    expect(restored.component.OnSave()).toEqual({ stage: 3, time: 15 });
    // Only the reached stage's growfn runs, with the entity alone.
    expect(restored.growfn.map(fn => fn.mock.calls.length)).toEqual([0, 0, 1]);
    expect(restored.growfn[2].mock.calls[0]).toEqual([restored.inst]);
    restored.component.Pause('wax');
    expect(restored.component.timer.value).toEqual({ status: 'paused', pausedremaining: 15 });
    scheduler.advance(100);
    expect(restored.component.GetStage()).toBe(3);
    expect(restored.component.Resume('wax')).toBe(true);
    scheduler.advance(15);
    expect(restored.component.GetStage()).toBe(1);
    restored.inst.remove();
    expect(restored.component.timer.value).toEqual({ status: 'stopped' });
    scheduler.advance(100);
    expect(restored.component.GetStage()).toBe(1);
  } finally {
    restored.inst.remove();
  }
});
