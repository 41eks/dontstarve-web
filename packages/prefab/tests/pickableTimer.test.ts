import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { bindWorldContent } from '@dontstarve-web/signals';
import { testPicker } from '../../../tests/fixtures/pickerFixture';
import { onSignalChange } from '../../signals/tests/signalChanges';
import { expect, it, vi } from 'vitest';
import { ComponentTimer } from '../src/components/timer';
import { Pickable } from '../src/components/pickable';
import { createSignal } from '../../signals/src';
import { testItem } from '../../../tests/fixtures/testInventory';
import { addComponent } from '../src/components';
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
  const season = createSignal<{ season: 'spring' | 'autumn'; progress: number }>({ season: 'autumn', progress: 0 });
  bindWorldContent({ ...createTestWorldSources(), season });
  const order: string[] = [];
  const loot = testItem({ itemId: 'cutgrass', count: 1 });
  const world = {
    spawnGroundItem: () => {
      order.push('product');
      return loot;
    },
  };
  const { instance, display } = createEmptyEntity('grass');
  instance.addTag('plant');
  instance.addTag('renewable');
  const onRegen = vi.fn();
  instance.BindWorld(world);
  const pickable = addComponent(instance, 'pickable', Pickable);
  pickable.SetUp('cutgrass', 1440);
  pickable.onregenfn = onRegen;
  pickable.onpickedfn = () => {
    expect(pickable.canbepicked).toBe(true);
    order.push('prefab');
  };
  const picker = testPicker();
  const onPicked = (_inst: unknown, data: unknown) => {
    expect(data).toEqual({ picker, loot, plant: instance });
    expect(pickable.canbepicked).toBe(false);
    order.push('event');
  };
  const stopPicked = instance.ListenForEvent('picked', onPicked);
  pickable.Pick(picker);
  expect(order).toEqual(['product', 'prefab', 'event']);
  const timer = pickable.task.snapshot.value;
  scheduler.advance(100);
  expect(pickable.task.snapshot.value).toBe(timer);
  pickable.Pause();
  expect(pickable.task.snapshot.value.status).toBe('paused');
  scheduler.advance(2000);
  const saved = pickable.OnSave();
  expect(saved).toEqual({ picked: true, paused: true, regrowSeconds: 1340 });
  pickable.OnRemoveFromEntity();
  stopPicked();
  instance.remove();
  display.dispose();
  const restoredInstance = createEmptyEntity('grass').instance;
  restoredInstance.BindWorld(world);
  const restored = addComponent(restoredInstance, 'pickable', Pickable);
  restored.SetUp('cutgrass', 1440);
  restored.onregenfn = onRegen;
  restored.OnLoad(saved);
  season.set({ season: 'spring', progress: 0 });
  restored.Resume();
  expect(restored.task.remainingSeconds).toBe(1005);
  scheduler.advance(1004.5);
  expect(restored.canbepicked).toBe(false);
  scheduler.advance(0.5);
  expect(restored.canbepicked).toBe(true);
  expect(onRegen).toHaveBeenCalledOnce();
  expect(restored.OnSave()).toEqual({});
  restored.Pause();
  restored.Pick(picker); // A mature plant can still be picked in winter.
  expect(restored.OnSave()).toEqual({ picked: true, paused: true });
  scheduler.advance(1440);
  expect(restored.canbepicked).toBe(false);
  restored.Resume();
  expect(restored.task.remainingSeconds).toBe(1080);
  restored.OnRemoveFromEntity();
  scheduler.advance(1440);
  expect(onRegen).toHaveBeenCalledOnce();
  expect(restored.canbepicked).toBe(false);
});

it('restores a barren grass timer saved by pickable.lua and settles it at its deadline', () => {
  const onRegen = vi.fn();
  const saved = { picked: true, transplanted: true, cyclesLeft: 0, maxCycles: 20, regrowSeconds: 1059 };
  const pickable = addComponent(createEmptyEntity('grass').instance, 'pickable', Pickable);
  pickable.SetUp('cutgrass', 1440);
  pickable.max_cycles = 20;
  pickable.cycles_left = 20;
  pickable.onregenfn = onRegen;
  pickable.OnLoad(saved);
  expect(pickable.IsBarren()).toBe(true);
  expect(pickable.canbepicked).toBe(false);
  expect(pickable.OnSave()).toEqual(saved);
  scheduler.advance(1059);
  expect(pickable.canbepicked).toBe(true);
  expect(pickable.cycles_left).toBe(0);
  expect(onRegen).toHaveBeenCalledOnce();
  pickable.OnRemoveFromEntity();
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

it('derives its tags from its fields, and an unowned pick takes no product but still regrows', () => {
  const { instance, display } = createEmptyEntity('grass');
  const pickable = addComponent(instance, 'pickable', Pickable);
  expect(instance.hasTag('pickable')).toBe(false); // canbepicked is nil until SetUp.
  pickable.SetUp('cutgrass', 10);
  pickable.quickpick = true;
  expect(instance.listTags()).toEqual(['pickable', 'quickpick']);
  // destroyEntity and burning plants call Pick() with a nil picker.
  expect(pickable.Pick()).toBe(true);
  expect(instance.hasTag('pickable')).toBe(false);
  expect(pickable.FinishGrowing()).toBe(true);
  expect(instance.hasTag('pickable')).toBe(true);
  pickable.MakeBarren();
  expect(instance.listTags()).toEqual(['barren', 'quickpick']);
  instance.remove();
  expect(instance.listTags()).toEqual([]);
  display.dispose();
});
