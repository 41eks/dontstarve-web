/**
 * components/hullhealth.lua: the boat's leaks. Not ported: the leaks it spawns from damage (boatleak), their repair and
 * the leak damage over time; with no leak, OnSave writes nothing, and a save with leaks is rejected on import.
 */
export class HullHealth {
  leak_damage: Record<number, number> = {};

  constructor(_inst: object) {}

  OnSave(): undefined {
    return undefined;
  }
}
