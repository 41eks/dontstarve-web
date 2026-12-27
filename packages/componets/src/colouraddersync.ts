import type { PrefabInstance } from '../../prefab/src/prefabInstance';

export type ColourChangedFn = (inst: PrefabInstance, r: number, g: number, b: number, a: number) => void;

/** A channel as the source's net_uint keeps it: one byte. */
const byte = (value: number): number => Math.floor(value * 255 + 0.5) / 255;

/** Lua 1-13. */
function OnColourDirty(inst: PrefabInstance): void {
  // Lua 2
  const self = inst.components.colouraddersync!;
  // Lua 3
  if (self.colourchangedfn !== undefined) {
    // Lua 4-11
    self.colourchangedfn(inst, ...self.colour);
  }
}

/**
 * components/colouraddersync.lua: the added colour a colouradder passes to this entity, handed on to the prefab's
 * function for the local entities it draws. Not ported (Lua 20-22): the client's colourdirty listener.
 */
export class ColourAdderSync {
  readonly inst: PrefabInstance;
  /** Lua 17: the net_uint, which the one simulation keeps as its four channels. */
  colour: readonly [r: number, g: number, b: number, a: number] = [0, 0, 0, 0];
  colourchangedfn?: ColourChangedFn;

  /** Lua 15-23. */
  constructor(inst: PrefabInstance) {
    // Lua 16
    this.inst = inst;
  }

  /** Lua 25-28. */
  SetColourChangedFn(fn: ColourChangedFn | undefined): void {
    // Lua 26
    this.colourchangedfn = fn;
    // Lua 27
    OnColourDirty(this.inst);
  }

  // Not ported (Lua 31-33): ForceRefresh, which no ported prefab calls.
  // ForceRefresh(): void {
  //   // Lua 32: OnColourDirty(self.inst)
  // }

  /** Lua 36-49. */
  SyncColour(r: number, g: number, b: number, a: number): void {
    // Lua 37-42
    this.colour = [byte(r), byte(g), byte(b), byte(a)];
    // Lua 43-45
    this.inst.AnimState.SetAddColour(r, g, b, a);
    // Lua 46
    if (this.colourchangedfn !== undefined) {
      // Lua 47
      this.colourchangedfn(this.inst, r, g, b, a);
    }
  }
}
