import { expect, it } from 'vitest';
import { AnimPlayback } from '../src/animPlayback';
import { GameTimeScheduler } from '../src/gameTimeScheduler';

function setup() {
  const scheduler = new GameTimeScheduler();
  const events: string[] = [];
  const anim: AnimPlayback = new AnimPlayback(
    scheduler,
    new Map([
      ['pre', 1],
      ['loop', 2],
      ['pst', 0.5],
    ]),
    event => events.push(`${event} ${anim.animation.value.name}`),
    new Map([
      ['pre', 30],
      ['loop', 30],
    ]),
  );
  return { scheduler, events, anim };
}

it('has no clip until the first PlayAnimation, and rejects one without a length', () => {
  const { scheduler, events, anim } = setup();
  expect(anim.animation.value.name).toBe('');
  expect([anim.length, anim.GetCurrentAnimationTime(), anim.GetCurrentAnimationFrame()]).toEqual([0, 0, 0]);
  expect(anim.IsCurrentAnimation('pre')).toBe(false);
  expect(() => anim.SetTime(0)).toThrow(RangeError);
  scheduler.advance(10);
  expect(events).toEqual([]);
  expect(() => anim.PlayAnimation('missing')).toThrow('Missing animation missing');
});

it('plays the queue on the game clock: animover ends each clip and animqueueover the last one', () => {
  const { scheduler, events, anim } = setup();
  anim.PlayAnimation('pre');
  anim.PushAnimation('pst');
  scheduler.advance(0.5);
  expect([anim.GetCurrentAnimationTime(), anim.GetCurrentAnimationFrame(), anim.AnimDone()]).toEqual([0.5, 15, false]);
  scheduler.advance(0.5);
  expect([anim.IsCurrentAnimation('pst'), anim.AnimDone()]).toEqual([true, false]);
  scheduler.advance(0.5);
  expect(events).toEqual(['animover pre', 'animover pst', 'animqueueover pst']);
  expect(anim.AnimDone()).toBe(true);
});

it('repeats a loop until a pushed clip follows its current pass, and PlayAnimation replaces clip and queue', () => {
  const { scheduler, events, anim } = setup();
  anim.PlayAnimation('loop', true);
  scheduler.advance(3);
  expect(events).toEqual(['animover loop']);
  anim.PushAnimation('pst');
  expect(anim.animation.value).toMatchObject({ name: 'loop', loop: false });
  scheduler.advance(1);
  expect(anim.IsCurrentAnimation('pst')).toBe(true);
  anim.PushAnimation('loop', true);
  anim.PlayAnimation('pre');
  scheduler.advance(1);
  expect(events).toEqual(['animover loop', 'animover loop', 'animover pre', 'animqueueover pre']);
});

it('keeps the remaining time while paused, and SetTime moves the end of the clip', () => {
  const { scheduler, events, anim } = setup();
  anim.PlayAnimation('loop');
  scheduler.advance(0.5);
  anim.pause();
  scheduler.advance(10);
  expect([events.length, anim.GetCurrentAnimationTime()]).toEqual([0, 0.5]);
  anim.SetTime(1.5);
  expect(anim.timer.value.status).toBe('paused');
  anim.resume();
  scheduler.advance(0.4);
  expect(events).toEqual([]);
  scheduler.advance(0.1);
  expect(events).toEqual(['animover loop', 'animqueueover loop']);
  anim.PlayAnimation('pre');
  anim.dispose();
  scheduler.advance(5);
  expect(events).toHaveLength(2);
});
