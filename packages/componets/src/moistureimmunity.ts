import { removeComponent } from '../../prefab/src/components';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/**
 * Lua 1-11: components/moistureimmunity.lua `MoistureImmunity`. It keeps its entity dry while any source remains, and
 * removes itself with the last one.
 */
export class MoistureImmunity {
  readonly inst: PrefabInstance;
  private readonly sources: Set<PrefabInstance>;
  private readonly _onremovesource: (src: PrefabInstance) => void;

  constructor(inst: PrefabInstance) {
    // Lua 2
    this.inst = inst;
    // Lua 3
    this.sources = new Set();
    // Lua 5-10
    this._onremovesource = src => {
      // Lua 6
      this.sources.delete(src);
      // Lua 7
      if (this.sources.size === 0) {
        // Lua 8
        removeComponent(inst, 'moistureimmunity');
      }
    };
  }

  /** Lua 13-19. */
  OnRemoveFromEntity(): void {
    // Lua 14
    this.inst.removeTag('moistureimmunity');
    // Lua 16-18
    for (const src of this.sources) {
      this.RemoveSource_Internal(src);
    }
  }

  /** Lua 21-35. */
  AddSource(src: PrefabInstance): void {
    // Lua 22
    if (!this.sources.has(src)) {
      // Lua 23-25
      if (this.sources.size === 0) {
        this.inst.addTag('moistureimmunity');
      }
      // Lua 26
      this.sources.add(src);
      // Lua 27-29
      if (src !== this.inst) {
        this.inst.ListenForEvent('onremove', this._onremovesource, src);
      }
      // Lua 31-33
      if (this.inst.components.moisture !== undefined) {
        this.inst.components.moisture.ForceDry(true, src);
      }
    }
  }

  /** Lua 37-48: not part of _onremovesource, because moisture's ForceDry listens for its source's onremove itself. */
  private RemoveSource_Internal(src: PrefabInstance): void {
    // Lua 41-43
    if (this.inst.components.moisture !== undefined) {
      this.inst.components.moisture.ForceDry(false, src);
    }
    // Lua 45-47
    if (src !== this.inst) {
      this.inst.RemoveEventCallback('onremove', this._onremovesource, src);
    }
  }

  /** Lua 50-55. */
  RemoveSource(src: PrefabInstance): void {
    // Lua 51
    if (this.sources.has(src)) {
      // Lua 52
      this.RemoveSource_Internal(src);
      // Lua 53
      this._onremovesource(src);
    }
  }
}
