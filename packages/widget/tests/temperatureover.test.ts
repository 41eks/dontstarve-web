import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as AtlasImage from '@dontstarve-web/animation/atlasImage';
import { HeatOver } from '../src/heatover';
import { IceOver } from '../src/iceover';
import { ElementStub } from './elementStub';

// The art never arrives: the tests read the steps and fades, not the picture.
const getAtlasImage = vi.hoisted(() => vi.fn(() => new Promise(() => {})));
vi.mock('@dontstarve-web/animation/atlasImage', async original => ({
  ...(await original<typeof AtlasImage>()),
  getAtlasImage,
}));

beforeEach(() => {
  getAtlasImage.mockClear();
  vi.stubGlobal('document', { createElement: (tag: string) => new ElementStub(tag) });
});
afterEach(() => vi.unstubAllGlobals());

function player() {
  let current = 35;
  const listeners = new Set<() => void>();
  return {
    owner: {
      components: { temperature: { GetCurrent: () => current } },
      ListenForEvent: (_event: 'temperaturedelta', fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    listeners,
    SetTemperature(value: number) {
      current = value;
      listeners.forEach(fn => fn());
    },
  };
}
function seconds(over: IceOver | HeatOver, count: number) {
  for (let i = 0; i < count * 30; i++) {
    over.Update(1 / 30);
  }
}

it('ices the screen over in four steps, sounding only the last reached, and thaws below each threshold', () => {
  const { owner, listeners, SetTemperature } = player();
  const sound = { PlaySound: vi.fn(), PlayingSound: () => false };
  const ice = new IceOver(owner, sound);
  SetTemperature(5);
  seconds(ice, 1);
  expect([ice.step, ice.element.hidden, getAtlasImage.mock.calls.length]).toEqual([0, true, 0]);

  SetTemperature(4.9);
  expect(sound.PlaySound.mock.calls).toEqual([['dontstarve/winter/freeze_1st']]);
  ice.Update(0.1);
  expect(ice.alphaMin).toBeCloseTo(0.94); // A fifth of the way from 1 to .7.
  expect(ice.element.hidden).toBe(false);
  expect(getAtlasImage).toHaveBeenCalledWith('images/fx.xml', 'ice_over.tex');

  SetTemperature(-12); // Two steps and more at once.
  expect(ice.step).toBe(4);
  expect(sound.PlaySound.mock.calls.slice(1)).toEqual([['dontstarve/winter/freeze_4th']]);
  seconds(ice, 5);
  expect(ice.alphaMin).toBeCloseTo(0, 3);

  SetTemperature(-3);
  expect(ice.step).toBe(2);
  // A frame as long as its tab was hidden settles on the target.
  ice.Update(60);
  expect(ice.alphaMin).toBe(0.5);
  SetTemperature(20);
  seconds(ice, 5);
  expect([ice.step, ice.element.hidden]).toEqual([0, true]);
  expect(sound.PlaySound).toHaveBeenCalledTimes(2);
  ice.Kill();
  expect(listeners.size).toBe(0);
});

it('heats the screen in four steps, not repeating a sound that still plays', () => {
  const { owner, SetTemperature } = player();
  const playing = new Set<string>();
  const sound = {
    PlaySound: vi.fn((_path: string, name?: string) => void playing.add(name!)),
    PlayingSound: (name: string) => playing.has(name),
  };
  const heat = new HeatOver(owner, sound);
  heat.Update(1 / 30); // It starts updating, and stops with nothing to show.
  SetTemperature(65);
  expect(heat.step).toBe(0);
  SetTemperature(66);
  SetTemperature(64);
  SetTemperature(66);
  expect(sound.PlaySound.mock.calls).toEqual([['dontstarve_DLC001/common/HUD_hot_level1', 'HUD_hot_level1']]);
  seconds(heat, 8);
  expect(heat.alphaMin).toBeCloseTo(0.4, 3);
  expect(heat.element.hidden).toBe(false);
  SetTemperature(81);
  expect([heat.step, sound.PlaySound.mock.lastCall]).toEqual([
    4,
    ['dontstarve_DLC001/common/HUD_hot_level4', 'HUD_hot_level4'],
  ]);
  SetTemperature(35);
  seconds(heat, 8);
  expect([heat.step, heat.element.hidden]).toEqual([0, true]);
});
