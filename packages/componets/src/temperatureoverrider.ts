import { peekWorldContent, WorldContentKey } from '../../signals/src';

/** tuning.lua OVERHEAT_TEMP. */
export const OVERHEAT_TEMP = 70;
/** tuning.lua STARTING_TEMP. */
export const STARTING_TEMP = 35;

/** TheWorld.state.temperature, which worldstate.lua starts at TUNING.STARTING_TEMP until the world's is published. */
export function GetWorldTemperature(): number {
  return peekWorldContent(WorldContentKey.Temperature) ?? STARTING_TEMP;
}

/**
 * temperatureoverrider.lua GetTemperatureAtXZ. The overrider registry and fumarolelocaltemperature
 * are not ported yet, so every position resolves to its final fallback, TheWorld.state.temperature.
 */
export function GetTemperatureAtXZ(worldTemperature: () => number, _x: number, _z: number): number {
  return worldTemperature();
}

/** temperatureoverrider.lua 34-37 GetLocalTemperature. */
export function GetLocalTemperature(inst: { getPosition(): { readonly x: number; readonly z: number } }): number {
  // Lua 35
  const { x, z } = inst.getPosition();
  // Lua 36
  return GetTemperatureAtXZ(GetWorldTemperature, x, z);
}
