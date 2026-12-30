import { expect, test, vi } from 'vitest';
import { bindWorldContent, createRenderEffect } from '../../signals/src';
import { createTestWorldSources } from '../../../tests/fixtures/worldSources';
import { TheWorld } from '../src/TheWorld';

test('TheWorld.state derives worldstate.lua variables from the bound world', () => {
  const sources = createTestWorldSources();
  bindWorldContent(sources);
  const { isnight } = TheWorld.state;
  const seen: boolean[] = [];
  const stop = createRenderEffect(() => {
    seen.push(isnight.get());
  });
  sources.cycle.set('dusk');
  sources.cycle.set('night');
  expect(seen).toEqual([false, true]);
  expect(TheWorld.state.isfullmoon.value).toBe(false);
  sources.moon.set({ phase: 'full', waxing: true });
  sources.season.set({ season: 'winter', progress: 0 });
  expect(TheWorld.state.isfullmoon.value).toBe(true);
  expect(TheWorld.state.iswinter.value).toBe(true);
  stop();
  // Another world's own state.
  bindWorldContent(createTestWorldSources());
  expect(TheWorld.state.isnight.value).toBe(false);
});

test('a cave stays at night, and only its cave variables follow the clock', () => {
  const sources = createTestWorldSources();
  bindWorldContent(sources);
  TheWorld.Reset(['cave']);
  expect(TheWorld.state.isnight.value).toBe(true);
  expect(TheWorld.state.isday.value).toBe(false);
  expect(TheWorld.state.iscaveday.value).toBe(true);
  sources.cycle.set('night');
  expect(TheWorld.state.iscaveday.value).toBe(false);
});

test('releasing a world stops its states', () => {
  const sources = createTestWorldSources();
  const release = bindWorldContent(sources);
  const { isnight } = TheWorld.state;
  release();
  sources.cycle.set('night');
  expect(isnight.value).toBe(false);
  expect(() => TheWorld.state.isnight).toThrow('before a world binds');
});

test('a state follows its source only once something reads it', () => {
  const sources = createTestWorldSources();
  const read = vi.spyOn(sources.moon, 'get');
  bindWorldContent(sources);
  sources.moon.set({ phase: 'full', waxing: true });
  expect(read).not.toHaveBeenCalled();
  expect(TheWorld.state.moonphase.value).toBe('full');
  const { moonphase } = TheWorld.state;
  expect(TheWorld.state.moonphase).toBe(moonphase);
});
