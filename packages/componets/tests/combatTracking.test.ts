import { expect, it, vi } from 'vitest';
import { DamageTracker } from '../src/damagetracker';
import type { EventListening } from '../src/entityEvents';
import { ExplosiveResist } from '../src/explosiveresist';
import { scheduler } from '../src/gameTimeScheduler';
import { HealthTrigger } from '../src/healthtrigger';
import { Stunnable } from '../src/stunnable';

it('runs health thresholds in crossing order and counts absolute changes only while tracking', () => {
  const stop = vi.fn();
  const inst: EventListening = { ListenForEvent: vi.fn(() => stop) };
  const triggers = new HealthTrigger(inst);
  const tracker = new DamageTracker(inst);
  const order: number[] = [];
  triggers.AddTrigger(0.25, () => order.push(0.25));
  triggers.AddTrigger(0.75, () => order.push(0.75));
  triggers.OnHealthDelta({ oldpercent: 1, newpercent: 0.25, amount: -75 });
  triggers.OnHealthDelta({ oldpercent: 0, newpercent: 0.75, amount: 75 });
  expect(order).toEqual([0.75, 0.25, 0.25, 0.75]);

  tracker.damage_threshold = 5;
  tracker.damage_threshold_fn = vi.fn();
  tracker.OnHealthDelta({ amount: -5 });
  tracker.Start();
  tracker.OnHealthDelta({ amount: -4 });
  tracker.OnHealthDelta({ amount: 2 });
  tracker.OnHealthDelta({ amount: -2 });
  tracker.Stop();
  tracker.OnHealthDelta({ amount: -10 });
  expect(tracker.damage_done).toBe(8);
  expect(tracker.damage_threshold_fn).toHaveBeenCalledExactlyOnceWith(inst);

  triggers.OnRemoveFromEntity();
  tracker.OnRemoveFromEntity();
  expect(stop).toHaveBeenCalledTimes(2);
});

it('settles stuns and explosive resistance on game time', () => {
  const inst = {
    ListenForEvent: vi.fn(() => () => undefined),
    PushEvent: vi.fn(),
    DoTaskInTime: (time: number, fn: () => void) => scheduler.schedule(time, fn),
  };
  const stunnable = new Stunnable(inst);
  const resist = new ExplosiveResist(inst);
  stunnable.TakeDamage(-600);
  scheduler.advance(1);
  stunnable.TakeDamage(-400);
  expect(inst.PushEvent).not.toHaveBeenCalled();
  scheduler.advance(1);
  stunnable.TakeDamage(-1);
  expect(inst.PushEvent.mock.calls).toEqual([['stunned']]);
  stunnable.TakeDamage(-9999);
  expect(stunnable.GetDamageInPeriod()).toBe(0);

  resist.OnExplosiveDamage(4000);
  scheduler.advance(2);
  expect(resist.GetResistance()).toBeCloseTo(0.5);
  scheduler.advance(2);
  expect(resist.GetResistance()).toBeCloseTo(0.25);
  const saved = resist.OnSave();
  resist.OnLoad(saved);
  scheduler.advance(2);
  expect(resist.GetResistance()).toBe(0);
  // The task belongs to the entity, so removing the component does not stop it.
  stunnable.OnRemoveFromEntity();
  scheduler.advance(4);
  expect(inst.PushEvent.mock.calls).toEqual([['stunned'], ['stun_finished']]);
});
