import { onSignalChange } from '../../signals/tests/signalChanges';
import { expect, it, vi } from 'vitest';
import { ComponentTimer } from '../src/components/timer';
import { Pickable } from '../src/components/pickable';
import { createEmptyEntity } from '../src/prefabInstance';
import { scheduler } from '../../componets/src/gameTimeScheduler';

it('publishes timer snapshots only at transitions and executes chained tasks at their actual deadlines', () => {
  scheduler.Reset(20);
  const deadlines: number[] = [];
  const followup = new ComponentTimer(() => deadlines.push(scheduler.now));
  const timer = new ComponentTimer(() => {
    deadlines.push(scheduler.now);
    followup.start(2);
  });
  const changed = vi.fn();
  const stop = onSignalChange(timer.snapshot, changed);
  timer.start(5);
  const waiting = timer.snapshot.value;
  scheduler.advance(4);
  expect(timer.snapshot.value).toBe(waiting);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(timer.remainingSeconds).toBe(1);
  scheduler.advance(10);
  expect(deadlines).toEqual([25, 27]);
  expect(timer.snapshot.value).toEqual({ status: 'expired' });
  expect(changed).toHaveBeenCalledTimes(2);
  timer.start(1);
  timer.stop();
  scheduler.advance(2);
  expect(deadlines).toEqual([25, 27]);
  expect(timer.snapshot.value).toEqual({ status: 'stopped' });
  expect(() => scheduler.advance(-1)).toThrow();
  stop();
});

it('preserves paused regrowth through restoration and applies spring growth only on scheduling/resume', () => {
  let spring = false;
  const timing = { growthDuration: (time: number) => time * (spring ? 0.75 : 1) };
  const { instance, display } = createEmptyEntity('grass');
  instance.addTag('plant');
  instance.addTag('renewable');
  const onRegen = vi.fn(),
    order: string[] = [];
  let pickable: Pickable;
  pickable = new Pickable(
    instance,
    'cutgrass',
    1440,
    1,
    () => {
      expect(pickable.canBePicked).toBe(true);
      order.push('prefab');
    },
    onRegen,
    undefined,
    timing,
  );
  const loot = {};
  const picker = {
    loot,
    giveItem: () => {
      order.push('product');
      return true;
    },
  };
  const onPicked = (_inst: unknown, data: unknown) => {
    expect(data).toEqual({ picker, loot, plant: instance });
    expect(pickable.state.phase.value).toBe('picked');
    order.push('event');
  };
  const stopPicked = instance.ListenForEvent('picked', onPicked);
  pickable.pick(picker);
  expect(order).toEqual(['product', 'prefab', 'event']);
  const timer = pickable.state.timer.value;
  scheduler.advance(100);
  expect(pickable.state.timer.value).toBe(timer);
  pickable.pause();
  expect(pickable.state.regrowing.value).toBe(false);
  scheduler.advance(2000);
  const saved = pickable.exportState();
  expect(saved).toEqual({ picked: true, paused: true, regrowSeconds: 1340 });
  pickable.dispose();
  stopPicked();
  instance.remove();
  display.dispose();
  const restored = new Pickable(
    createEmptyEntity('grass').instance,
    'cutgrass',
    1440,
    1,
    undefined,
    onRegen,
    saved,
    timing,
  );
  spring = true;
  restored.resume();
  expect(restored.remainingSeconds).toBe(1005);
  scheduler.advance(1004.5);
  expect(restored.canBePicked).toBe(false);
  scheduler.advance(0.5);
  expect(restored.canBePicked).toBe(true);
  expect(onRegen).toHaveBeenCalledOnce();
  expect(restored.exportState()).toEqual({});
  restored.pause();
  restored.pick(picker); // A mature plant can still be picked in winter.
  expect(restored.exportState()).toEqual({ picked: true, paused: true });
  scheduler.advance(1440);
  expect(restored.canBePicked).toBe(false);
  restored.resume();
  expect(restored.remainingSeconds).toBe(1080);
  restored.dispose();
  scheduler.advance(1440);
  expect(onRegen).toHaveBeenCalledOnce();
  expect(restored.state.phase.value).toBe('removed');
});

it('restores a barren grass timer saved by pickable.lua and settles it at its deadline', () => {
  const onRegen = vi.fn();
  const saved = { picked: true, transplanted: true, cyclesLeft: 0, maxCycles: 20, regrowSeconds: 1059 };
  const pickable = new Pickable(
    createEmptyEntity('grass').instance,
    'cutgrass',
    1440,
    1,
    undefined,
    onRegen,
    saved,
    {},
  );
  expect(pickable.IsBarren()).toBe(true);
  expect(pickable.canBePicked).toBe(false);
  expect(pickable.exportState()).toEqual(saved);
  scheduler.advance(1059);
  expect(pickable.canBePicked).toBe(true);
  expect(pickable.cyclesLeft).toBe(0);
  expect(onRegen).toHaveBeenCalledOnce();
  pickable.dispose();
});

it('cancels a scheduled timer by the Lua name of a task, distinct from expiring', () => {
  const done = vi.fn();
  const timer = new ComponentTimer(done);
  timer.Cancel();
  timer.start(5);
  timer.Cancel();
  scheduler.advance(10);
  expect(done).not.toHaveBeenCalled();
  expect(timer.snapshot.value).toEqual({ status: 'stopped' });
});
