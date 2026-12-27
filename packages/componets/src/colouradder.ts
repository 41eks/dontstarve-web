import type { PrefabInstance } from '../../prefab/src/prefabInstance';

type Colour = readonly [r: number, g: number, b: number, a: number];
/** Whatever pushes a colour: an entity, which takes its colour with it when it is removed, or a name. */
export type ColourSource = string | PrefabInstance;

const BLACK: Colour = [0, 0, 0, 0];
const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
const equal = (one: Colour, other: Colour) => one.every((value, i) => value === other[i]);

/**
 * components/colouradder.lua: the sum of the added colours its sources push, on the entity and on the children it
 * passes them on to. Not ported: GetDebugString (Lua 122-128).
 */
export class ColourAdder {
  readonly inst: PrefabInstance;
  private readonly colourstack = new Map<ColourSource, Colour>();
  private readonly children = new Map<PrefabInstance, () => void>();
  private colour: Colour = BLACK;

  /** Lua 1-8. */
  constructor(inst: PrefabInstance) {
    // Lua 2
    this.inst = inst;
  }

  /** Lua 7. */
  private readonly _onremovesource = (source: PrefabInstance): void => this.PopColour(source);

  /** Lua 10-22. */
  OnRemoveFromEntity(): void {
    // Lua 11-15
    for (const k of this.colourstack.keys()) {
      if (typeof k !== 'string') {
        this.inst.RemoveEventCallback('onremove', this._onremovesource, k);
      }
    }
    // Lua 16-21
    for (const [k, v] of this.children) {
      this.inst.RemoveEventCallback('onremove', v, k);
      k.components.colouradder?.PopColour(this.inst);
    }
  }

  /** Lua 24-39. */
  AttachChild(child: PrefabInstance): void {
    // Lua 25
    if (!this.children.has(child)) {
      // Lua 26-28
      const onremove = () => {
        this.children.delete(child);
      };
      this.children.set(child, onremove);
      // Lua 29
      this.inst.ListenForEvent('onremove', onremove, child);
      // Lua 30-37
      this.addColour(child, this.GetCurrentColour());
    }
  }

  /** Lua 41-49. */
  DetachChild(child: PrefabInstance): void {
    const onremove = this.children.get(child);
    // Lua 42
    if (onremove !== undefined) {
      // Lua 43
      this.inst.RemoveEventCallback('onremove', onremove, child);
      // Lua 44
      this.children.delete(child);
      // Lua 45-47
      child.components.colouradder?.PopColour(this.inst);
    }
  }

  /** Lua 51-53. */
  GetCurrentColour(): Colour {
    return this.colour;
  }

  /** Lua 55-64. */
  CalculateCurrentColour(): Colour {
    let [r, g, b, a] = BLACK;
    for (const v of this.colourstack.values()) {
      r += v[0];
      g += v[1];
      b += v[2];
      a += v[3];
    }
    return [clamp(r), clamp(g), clamp(b), clamp(a)];
  }

  /** Lua 66-82. */
  OnSetColour(r: number, g: number, b: number, a: number): void {
    // Lua 67
    this.colour = [r, g, b, a];
    // Lua 68-72
    if (this.inst.components.colouraddersync !== undefined) {
      this.inst.components.colouraddersync.SyncColour(r, g, b, a);
    } else {
      this.inst.AnimState.SetAddColour(r, g, b, a);
    }
    // Lua 73-81
    for (const k of this.children.keys()) {
      this.addColour(k, this.colour);
    }
  }

  /** Lua 31-37 and 74-80: a child sums the colour into its own, or only shows it. */
  private addColour(child: PrefabInstance, colour: Colour): void {
    if (child.components.colouradder !== undefined) {
      child.components.colouradder.PushColour(this.inst, ...colour);
    } else if (child.components.colouraddersync !== undefined) {
      child.components.colouraddersync.SyncColour(...colour);
    } else {
      child.AnimState.SetAddColour(...colour);
    }
  }

  /** Lua 84-107. */
  PushColour(source: ColourSource, r: number, g: number, b: number, a: number): void {
    const pushed: Colour = [r, g, b, a];
    // Lua 86-89
    if (equal(pushed, BLACK)) {
      this.PopColour(source);
      return;
    }
    // Lua 90
    const colour = this.colourstack.get(source);
    if (colour === undefined) {
      // Lua 93-95
      if (typeof source !== 'string') {
        this.inst.ListenForEvent('onremove', this._onremovesource, source);
      }
    } else if (equal(pushed, colour)) {
      // Lua 99
      return;
    }
    // Lua 92 and 97
    this.colourstack.set(source, pushed);
    this.update();
  }

  /** Lua 109-120. */
  PopColour(source: ColourSource): void {
    // Lua 110
    if (this.colourstack.has(source)) {
      // Lua 111-113
      if (typeof source !== 'string') {
        this.inst.RemoveEventCallback('onremove', this._onremovesource, source);
      }
      // Lua 114
      this.colourstack.delete(source);
      this.update();
    }
  }

  /** Lua 102-105 and 115-118. */
  private update(): void {
    const colour = this.CalculateCurrentColour();
    if (!equal(colour, this.colour)) {
      this.OnSetColour(...colour);
    }
  }
}
