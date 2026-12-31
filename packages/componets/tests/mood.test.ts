import { expect, it, vi } from 'vitest';
import { scheduler, type WorldSeason } from '@dontstarve-web/signals';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { Mood, type MoodInst } from '../src/mood';

const DAY = 480;

/** beefaloherd.lua's mood: 3 days in it of every 23, and all spring. */
function herd(season: WorldSeason) {
  const world = bindTestWorld();
  world.season.set({ season, progress: 0 });
  const cleanups: (() => void)[] = [];
  const components: { mood?: Mood } = {};
  const inst: MoodInst = { components, onRemove: fn => cleanups.push(fn) };
  const mood = new Mood(inst, { secondsUntilNextDay: now => DAY - (now % DAY) });
  components.mood = mood;
  mood.SetMoodTimeInDays(3, 20, false, 3, 20, true);
  mood.SetMoodSeason('spring');
  const heard = vi.fn<(mood: string) => void>();
  mood.SetInMoodFn(() => heard('enter'));
  mood.SetLeaveMoodFn(() => heard('leave'));
  return {
    mood,
    heard,
    setSeason: (next: WorldSeason) => world.season.set({ season: next, progress: 0 }),
    days: (count: number) => scheduler.advance(count * DAY),
    remove: () => cleanups.forEach(stop => stop()),
  };
}

it('comes on after `wait` days, goes after `length`, and stops counting with its inst', () => {
  const s = herd('autumn');
  s.days(19);
  expect(s.mood.IsInMood()).toBe(false);
  s.days(1);
  expect(s.mood.IsInMood()).toBe(true);
  s.days(2);
  expect(s.mood.IsInMood()).toBe(true);
  s.days(1);
  expect(s.mood.IsInMood()).toBe(false);
  expect(s.mood.daystomoodchange).toBe(20);
  expect(s.heard.mock.calls).toEqual([['enter'], ['leave']]);
  s.remove();
  s.days(1);
  s.setSeason('spring');
  expect(s.mood.daystomoodchange).toBe(20);
  expect(s.heard).toHaveBeenCalledTimes(2);
});

it('lasts the whole of its season, whose end resets the wait', () => {
  const s = herd('winter');
  s.mood.ValidateMood();
  expect(s.heard).not.toHaveBeenCalled();
  s.setSeason('spring');
  expect([s.mood.IsInMood(), s.mood.seasonmood, s.mood.daystomoodchange]).toEqual([true, true, 20]);
  s.days(5);
  s.setSeason('summer');
  expect([s.mood.IsInMood(), s.mood.seasonmood, s.mood.daystomoodchange]).toEqual([false, false, 20]);
  expect(s.heard.mock.calls).toEqual([['enter'], ['leave']]);
});

it('saves its days over the world setting and loads them back, as a season’s mood in its season', () => {
  const s = herd('autumn');
  s.days(4);
  const saved = s.mood.OnSave();
  expect(saved).toEqual({ inmood: false, daysleft: 0.8, moodseasons: ['spring'], version: 2 });
  const loaded = herd('autumn');
  loaded.mood.OnLoad(saved);
  expect([loaded.mood.IsInMood(), loaded.mood.daystomoodchange]).toEqual([false, 16]);
  const spring = herd('spring');
  spring.mood.OnLoad({ inmood: true, daysleft: 5, moodseasons: ['spring'], version: 2 });
  expect([spring.mood.IsInMood(), spring.mood.seasonmood, spring.mood.daystomoodchange]).toEqual([true, true, 15]);
});
