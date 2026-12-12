import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { expect, it, vi } from 'vitest';
import {
  createSignal,
  getWatchWorldContent,
  type WorldPhase,
  type WorldContentEnvironment,
  type GetWatchWorldContent,
} from '../../signals/src';
import { GameTimeScheduler } from '../src/gameTimeScheduler';
import { Sleeper } from '../src/sleeper';

it('reacts to day/night after effects settle, preserves other checks and cancels a queued effect on disposal', async () => {
  const cycle = createSignal<WorldPhase>('day'),
    scheduler = new GameTimeScheduler();
  const sources: WorldContentEnvironment = {
    ...createTestWorldSources(scheduler),
    playerpositions: createSignal<import('three').Vector3[]>([]),
    snowLevel: createSignal(0),
    wind: createSignal({ angle: 0, velocity: 1 }),
    perishTick: createSignal({ time: 0, total: 0 }),
    scheduler,
    temperature: createSignal(30),
    cycle,
    season: createSignal({ season: 'spring', progress: 0.5 }),
  };
  const components = { combat: { target: undefined as object | undefined }, locomotor: { Stop: vi.fn() } };
  const PushEvent = vi.fn();
  let busy = true;
  const sleeper = new Sleeper(
    {
      isValid: () => true,
      PushEvent,
      ListenForEvent: () => () => undefined,
      components,
      addTag() {},
      removeTag() {},
      sg: { hasStateTag: tag => tag === 'busy' && busy },
    },
    (key, register) => getWatchWorldContent(key, register, sources),
    () => 0.5,
  );

  cycle.set('night');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(sleeper.IsAsleep()).toBe(false);
  busy = false;
  // A failed night-entry test still leaves periodic checks for busy/combat changes.
  scheduler.advance(4);
  expect(sleeper.IsAsleep()).toBe(true);
  expect(PushEvent).toHaveBeenLastCalledWith('gotosleep');
  cycle.set('day');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(sleeper.IsAsleep()).toBe(false);
  expect(PushEvent).toHaveBeenLastCalledWith('onwakeup');
  expect(scheduler.now).toBe(4);
  cycle.set('night');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(sleeper.IsAsleep()).toBe(true);
  cycle.set('dusk');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(sleeper.IsAsleep()).toBe(false);
  cycle.set('night');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(sleeper.IsAsleep()).toBe(true);
  components.combat.target = {};
  scheduler.advance(4);
  expect(sleeper.IsAsleep()).toBe(false);

  sleeper.StopTesting();
  components.combat.target = undefined;
  cycle.set('day');
  cycle.set('night');
  await new Promise(resolve => setTimeout(resolve, 0));
  scheduler.advance(8);
  expect(sleeper.IsAsleep()).toBe(false);
  sleeper.StartTesting();
  cycle.set('day');
  cycle.set('night');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(sleeper.IsAsleep()).toBe(true);

  cycle.set('day');
  sleeper.dispose();
  const events = PushEvent.mock.calls.length;
  await new Promise(resolve => setTimeout(resolve, 0));
  scheduler.advance(8);
  expect(sleeper.IsAsleep()).toBe(true);
  expect(PushEvent).toHaveBeenCalledTimes(events);
  scheduler.dispose();
});

it('nocturnal sleepers own independent cycle watches and wake at dusk or night', async () => {
  const scheduler = new GameTimeScheduler(),
    cycle = createSignal<WorldPhase>('day');
  const sources: WorldContentEnvironment = {
    ...createTestWorldSources(scheduler),
    playerpositions: createSignal<import('three').Vector3[]>([]),
    snowLevel: createSignal(0),
    wind: createSignal({ angle: 0, velocity: 1 }),
    perishTick: createSignal({ time: 0, total: 0 }),
    scheduler,
    temperature: createSignal(30),
    cycle,
    season: createSignal({ season: 'spring', progress: 0.5 }),
  };
  const requests = vi.fn();
  const watch: GetWatchWorldContent = (key, register) => {
    requests(key);
    return getWatchWorldContent(key, register, sources);
  };
  const events = [vi.fn(), vi.fn()];
  const sleepers = events.map(
    PushEvent =>
      new Sleeper(
        {
          isValid: () => true,
          PushEvent,
          ListenForEvent: () => () => undefined,
          components: {},
          addTag() {},
          removeTag() {},
        },
        watch,
        () => 0.5,
      ),
  );
  sleepers.forEach(sleeper => sleeper.SetNocturnal(true));
  expect(requests).toHaveBeenCalledTimes(2);
  try {
    scheduler.advance(0);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(scheduler.now).toBe(0);
    expect(sleepers.map(sleeper => sleeper.IsAsleep())).toEqual([false, false]);
    scheduler.advance(4);
    expect(sleepers.map(sleeper => sleeper.IsAsleep())).toEqual([true, true]);
    cycle.set('dusk');
    sleepers[0].dispose();
    const disposedEvents = events[0].mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(sleepers.map(sleeper => sleeper.IsAsleep())).toEqual([true, false]);
    cycle.set('day');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(sleepers[1].IsAsleep()).toBe(true);
    cycle.set('night');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(sleepers[1].IsAsleep()).toBe(false);
    scheduler.advance(8);
    expect(events[0]).toHaveBeenCalledTimes(disposedEvents);
  } finally {
    sleepers.forEach(sleeper => sleeper.dispose());
    scheduler.dispose();
  }
});

it('wakes on attack, retests on a new target, drops the target, hibernates and builds diminishing resistance', () => {
  const scheduler = new GameTimeScheduler(),
    cycle = createSignal<WorldPhase>('day');
  const sources: WorldContentEnvironment = {
    ...createTestWorldSources(scheduler),
    playerpositions: createSignal<import('three').Vector3[]>([]),
    snowLevel: createSignal(0),
    wind: createSignal({ angle: 0, velocity: 1 }),
    perishTick: createSignal({ time: 0, total: 0 }),
    scheduler,
    temperature: createSignal(30),
    cycle,
    season: createSignal({ season: 'spring', progress: 0.5 }),
  };
  const listeners = new Map<string, (inst: unknown, data: unknown) => void>();
  const combat = { target: undefined as object | undefined, SetTarget: vi.fn() };
  let frozen = false;
  const sleeper = new Sleeper(
    {
      isValid: () => true,
      PushEvent: vi.fn(),
      ListenForEvent: (event, fn) => {
        listeners.set(event, fn as (inst: unknown, data: unknown) => void);
        return () => listeners.delete(event);
      },
      components: { combat, freezable: { IsFrozen: () => frozen } },
      addTag() {},
      removeTag() {},
    },
    (key, register) => getWatchWorldContent(key, register, sources),
    () => 0.5,
  );
  try {
    // A drugged sleep: deep, and the combat target goes.
    sleeper.diminishingreturns = true;
    sleeper.AddSleepiness(2, 30);
    expect([sleeper.IsAsleep(), sleeper.IsInDeepSleep()]).toEqual([true, true]);
    expect(combat.SetTarget).toHaveBeenCalledWith(undefined);
    expect(sleeper.extraresist).toBe(1);
    expect(sleeper.OnSave()).toEqual({ extraresist: 1 });
    scheduler.advance(5);
    expect(sleeper.GetTimeAsleep()).toBe(5);
    listeners.get('attacked')!(undefined, {});
    expect(sleeper.IsAsleep()).toBe(false);

    // The second drugged sleep is shortened by its extra resistance of 2: 30 s * .8.
    sleeper.AddSleepiness(2, 30);
    expect(sleeper.extraresist).toBe(2);
    scheduler.advance(30 * 0.8 + 0.1);
    expect(sleeper.IsAsleep()).toBe(false);
    // Every 30 s the extra resistance decays by .1.
    scheduler.advance(30);
    expect(sleeper.extraresist).toBeCloseTo(1.9);

    // Hibernating: the wake test stops until something wakes it.
    sleeper.GoToSleep();
    sleeper.hibernate = true;
    scheduler.advance(10);
    expect(sleeper.IsAsleep()).toBe(true);
    listeners.get('onignite')!(undefined, {});
    expect([sleeper.IsAsleep(), sleeper.IsHibernating()]).toEqual([false, false]);

    // A frozen inst does not fall asleep at night, and a new target restarts the tests.
    frozen = true;
    cycle.set('night');
    scheduler.advance(5);
    expect(sleeper.IsAsleep()).toBe(false);
    frozen = false;
    sleeper.OnEntitySleep();
    scheduler.advance(10);
    expect(sleeper.IsAsleep()).toBe(false);
    listeners.get('newcombattarget')!(undefined, { target: {} });
    scheduler.advance(5);
    expect(sleeper.IsAsleep()).toBe(true);

    sleeper.OnRemoveFromEntity();
    expect(listeners.size).toBe(0);
  } finally {
    sleeper.dispose();
    scheduler.dispose();
  }
});
