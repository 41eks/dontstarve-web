import { FRAMES } from '../../stategraphs/src/stategraph';
import type { EntityTask, PrefabInstance } from './prefabInstance';
import { WORLD_SCALE } from './tile';

/** The net variables and settings of the Light that statueruins.lua, nightmarelight.lua and nightmarefissure.lua fade. */
export interface FadingLight {
  _lightframe: number;
  _lightradius0: number;
  _lightradius1: number;
  _lightmaxframe: number;
  _lighttask?: EntityTask;
  /** MAX_LIGHT_ON_FRAME, MAX_LIGHT_OFF_FRAME and Light:SetColour; intensity and falloff are .9 in all three sources. */
  lightSettings: FadingLightSettings;
}
export interface FadingLightSettings {
  readonly onFrames: number;
  readonly offFrames: number;
  readonly colour: readonly [number, number, number];
}
type FadingLightInstance = PrefabInstance & FadingLight;

function OnUpdateLight(inst: FadingLightInstance, dframes: number): void {
  const frame = Math.min(inst._lightframe + dframes, inst._lightmaxframe);
  inst._lightframe = frame;
  if (frame >= inst._lightmaxframe) {
    inst._lighttask?.Cancel();
    inst._lighttask = undefined;
  }
  const k = frame / inst._lightmaxframe;
  inst.light.set(
    inst._lightradius1 > 0 || frame < inst._lightmaxframe
      ? {
          radius: (inst._lightradius1 * k + inst._lightradius0 * (1 - k)) * WORLD_SCALE,
          intensity: 0.9,
          falloff: 0.9,
          colour: inst.lightSettings.colour,
        }
      : null,
  );
}

function OnLightDirty(inst: FadingLightInstance): void {
  inst._lighttask ??= inst.DoPeriodicTask(FRAMES, () => OnUpdateLight(inst, 1));
  inst._lightmaxframe = inst._lightradius1 > 0 ? inst.lightSettings.onFrames : inst.lightSettings.offFrames;
  OnUpdateLight(inst, 0);
}

/** Light:SetColour(r, g, b), for the light now shown and the ones it fades to. */
export function SetLightColour(inst: FadingLightInstance, colour: FadingLightSettings['colour']): void {
  inst.lightSettings = { ...inst.lightSettings, colour };
  const light = inst.light.peek();
  if (light) {
    inst.light.set({ ...light, colour });
  }
}

export function fade_to(inst: FadingLightInstance, rad: number, instant?: boolean): void {
  if (inst._lightradius1 === rad) {
    return;
  }
  const k = inst._lightframe / inst._lightmaxframe,
    radius = inst._lightradius1 * k + inst._lightradius0 * (1 - k),
    minradius0 = Math.min(inst._lightradius0, inst._lightradius1),
    maxradius0 = Math.max(inst._lightradius0, inst._lightradius1);
  if (radius > rad) {
    inst._lightradius0 = radius > minradius0 ? maxradius0 : minradius0;
  } else {
    inst._lightradius0 = radius < maxradius0 ? minradius0 : maxradius0;
  }
  const maxframe = rad > 0 ? inst.lightSettings.onFrames : inst.lightSettings.offFrames;
  inst._lightradius1 = rad;
  inst._lightframe = instant
    ? maxframe
    : Math.max(0, Math.floor(((radius - inst._lightradius0) / (rad - inst._lightradius0)) * maxframe + 0.5));
  OnLightDirty(inst);
}
