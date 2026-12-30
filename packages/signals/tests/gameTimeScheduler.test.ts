import { describe, expect, it, vi } from 'vitest';
import { GetTick, GetTime, scheduler } from '../src/gameTimeScheduler';

describe('game-time task queue', () => {
  it('catches up at each deadline, preserving FIFO order and callback scheduling/cancellation', () => {
    scheduler.Reset(100);
    const observed: [string, number][] = [];
    const record = (name: string) => observed.push([name, scheduler.now]);
    scheduler.schedule(2, () => {
      record('first');
      cancel();
      scheduler.schedule(0, () => record('added for the next tick'));
      scheduler.schedule(1, () => record('added later'));
    });
    const cancel = scheduler.schedule(2, () => record('cancelled'));
    scheduler.schedule(2, () => record('second'));
    scheduler.schedule(1, () => record('early'));
    scheduler.advance(0);
    expect(observed).toEqual([]);
    scheduler.advanceTo(110);
    expect(observed).toEqual([
      ['early', 101],
      ['first', 102],
      ['second', 102],
      ['added for the next tick', expect.closeTo(102 + 1 / 30)],
      ['added later', 103],
    ]);
    expect(scheduler.now).toBe(110);
    cancel();
  });

  it('runs tasks on whole ticks only, counting from the tick it is in, as GetListForTimeFromNow does', () => {
    const ticks: number[] = [];
    const record = () => ticks.push(GetTick());
    // 9.9 ticks wait for the tenth; ten FRAMES are ten ticks for all their rounding.
    scheduler.schedule(0.33, record);
    scheduler.schedule(10 * (1 / 30), record);
    scheduler.advance(0.33);
    expect(ticks).toEqual([]);
    scheduler.advanceTo(10 / 30);
    expect(ticks).toEqual([10, 10]);
    // Half a tick on, a task still counts from tick 10, and none runs within the tick that made it.
    scheduler.advance(0.5 / 30);
    scheduler.schedule(0, record);
    scheduler.schedule(2 / 30, record);
    // A period of 7.5 ticks is eight each time.
    const repeat = () => {
      record();
      scheduler.schedule(0.25, repeat);
    };
    scheduler.schedule(0.25, repeat);
    scheduler.advance(0);
    scheduler.advanceTo(34 / 30);
    expect(ticks.slice(2)).toEqual([11, 12, 18, 26, 34]);
  });

  it('handles a large mixed queue with arbitrary cancellation and reinsertion', () => {
    const expected: { id: number; at: number; order: number; cancelled: boolean }[] = [];
    const observed: number[] = [],
      stops: (() => void)[] = [];
    const add = (id: number, delay: number) => {
      expected.push({ id, at: scheduler.now + delay, order: expected.length, cancelled: false });
      stops.push(scheduler.schedule(delay, () => observed.push(id)));
    };
    for (let i = 0; i < 10_001; i++) {
      add(i, (Math.imul(i + 1, 2654435761) >>> 0) % 1000);
    }
    for (let i = 0; i < 10_001; i += 3) {
      stops[i]();
      stops[i]();
      expected[i].cancelled = true;
    }
    scheduler.advanceTo(500);
    // Old handles for already-fired tasks must not cancel replacements at recycled heap indices.
    for (let i = 0; i < 10_001; i++) {
      if (expected[i].at <= 500) {
        stops[i]();
      } else if (i % 7 === 0) {
        stops[i]();
        expected[i].cancelled = true;
      }
    }
    for (let i = 10_001; i < 11_000; i++) {
      add(i, i % 500);
    }
    scheduler.advanceTo(1000);
    expect(observed).toEqual(
      expected
        .filter(task => !task.cancelled)
        .sort((a, b) => a.at - b.at || a.order - b.order)
        .map(task => task.id),
    );
  });

  it('a Reset inside a callback ends the advance at the time of the new session, leaving old handles safe', () => {
    const run = vi.fn();
    scheduler.schedule(1, () => scheduler.Reset(50));
    const cancel = scheduler.schedule(1, run);
    scheduler.advanceTo(2);
    // The second task belonged to the session the first one ended; the clock stays where the Reset put it.
    expect(run).not.toHaveBeenCalled();
    expect(GetTime()).toBe(50);
    cancel();
    cancel();
    const next = vi.fn();
    scheduler.schedule(1, next);
    scheduler.advanceTo(51);
    expect(next).toHaveBeenCalledOnce();
  });

  it('retains future tasks when a callback throws, without replaying the failed task', () => {
    const run = vi.fn();
    const cancel = scheduler.schedule(1, () => {
      throw new Error('task failed');
    });
    scheduler.schedule(2, run);
    expect(() => scheduler.advanceTo(3)).toThrow('task failed');
    expect(scheduler.now).toBe(1);
    cancel();
    scheduler.advanceTo(3);
    expect(run).toHaveBeenCalledOnce();
    expect(scheduler.now).toBe(3);
  });
});
