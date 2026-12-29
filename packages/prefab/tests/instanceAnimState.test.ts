import { expect, it } from 'vitest';
import { SpriteState } from '../../display/src';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { InstanceAnimState } from '../src/instanceAnimState';
import { scheduler } from '../../componets/src/gameTimeScheduler';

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
  const anim = new InstanceAnimState(new SpriteState({ name: 'idle' }));
  anim.PlayAnimation('hit');
  expect(() => anim.AnimDone()).toThrow('no logical playback clock');
  const playback = new AnimPlayback(new Map([['hit', 1]]), () => {});
  anim.BindPlayback(playback);
  anim.PlayAnimation('hit');
  expect(anim.AnimDone()).toBe(false);
  scheduler.advance(1);
  expect(anim.AnimDone()).toBe(true);
  playback.dispose();
});

it('keeps the symbols and registered builds of one entity out of another', () => {
  const dressed = new InstanceAnimState(new SpriteState({ name: 'idle' })),
    plain = new InstanceAnimState(new SpriteState({ name: 'idle' }));
  const untouched = plain.json.value;
  dressed.RegisterBuild('hat', 'dynamic/hat.zip');
  dressed.OverrideSymbol('swap_hat', 'hat', 'swap_hat');
  dressed.HideSymbol('hair');
  dressed.Hide('ARM_carry');
  dressed.SetSymbolBloom('gem');
  expect(plain.json.value).toBe(untouched);
  expect(new InstanceAnimState(new SpriteState({ name: 'idle' })).json.value).toEqual(untouched);
  expect([untouched.overrides.size, untouched.hiddenSymbols.size, untouched.hiddenLayers.size]).toEqual([0, 0, 0]);
  plain.OverrideSymbol('swap_hat', 'hat', 'swap_hat');
  expect([...dressed.json.value.overrides.values()][0].sources[0].archive).toBe('dynamic/hat.zip');
  expect([...plain.json.value.overrides.values()][0].sources[0].archive).toBe('hat.zip');
});
