import { expect, it } from 'vitest';
import { SpriteState } from '../../display/src';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { InstanceAnimState } from '../src/instanceAnimState';

it('keeps the alpha of SetMultColour as the opacity, which a colour that was always opaque does not declare', () => {
  const sprite = new SpriteState({ name: 'idle' }),
    anim = new InstanceAnimState(sprite);
  anim.SetMultColour(0.5, 0.6, 0.7, 1);
  expect(sprite.sprite.value.opacity).toBeUndefined();
  expect(sprite.getMultColour()).toEqual([0.5, 0.6, 0.7, 1]);
  anim.SetMultColour(1, 1, 1, 0.5);
  expect(sprite.getMultColour()).toEqual([1, 1, 1, 0.5]);
  anim.SetMultColour(1, 1, 1, 1);
  expect(sprite.sprite.value.opacity).toBe(1);
});

it('answers AnimDone from the bound clock and refuses to guess without one', () => {
  const scheduler = new GameTimeScheduler(),
    anim = new InstanceAnimState(new SpriteState({ name: 'idle' }));
  anim.PlayAnimation('hit');
  expect(() => anim.AnimDone()).toThrow('no logical playback clock');
  const playback = new AnimPlayback(scheduler, new Map([['hit', 1]]), () => {});
  anim.BindPlayback(playback);
  anim.PlayAnimation('hit');
  expect(anim.AnimDone()).toBe(false);
  scheduler.advance(1);
  expect(anim.AnimDone()).toBe(true);
  playback.dispose();
  scheduler.dispose();
});
