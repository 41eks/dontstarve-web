import { removeComponent } from '../../prefab/src/components';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/**
 * Lua 1-18: components/rainimmunity.lua `RainImmunity`. It keeps the rain off its entity while any source remains, and
 * removes itself with the last one.
 */
export class RainImmunity {
  readonly inst: PrefabInstance;
  private readonly sources: Set<PrefabInstance>;
  private readonly _onremovesource: (src: PrefabInstance) => void;

  constructor(inst: PrefabInstance) {
    // Lua 2: self.inst = inst
    this.inst = inst;
    // Lua 3: self.sources = {}
    this.sources = new Set();
    // Lua 5: inst:AddTag("rainimmunity")
    inst.addTag('rainimmunity');
    // Lua 7-12
    this._onremovesource = src => {
      // Lua 8: self.sources[src] = nil
      this.sources.delete(src);
      // Lua 9: next(self.sources) == nil
      if (this.sources.size === 0) {
        // Lua 10: inst:RemoveComponent("rainimmunity")
        removeComponent(inst, 'rainimmunity');
      }
    };
    // Lua 14-17: the component is not on inst.components yet when this event is pushed.
    inst.PushEvent('gainrainimmunity');
  }

  /** Lua 20-30. */
  OnRemoveFromEntity(): void {
    // Lua 21: self.inst:RemoveTag("rainimmunity")
    this.inst.removeTag('rainimmunity');
    // Lua 23: pairs(self.sources)
    for (const src of this.sources) {
      // Lua 24: src ~= self.inst
      if (src !== this.inst) {
        // Lua 25: self.inst:RemoveEventCallback("onremove", self._onremovesource, src)
        this.inst.RemoveEventCallback('onremove', this._onremovesource, src);
      }
    }
    // Lua 29: self.inst:PushEvent("loserainimmunity")
    this.inst.PushEvent('loserainimmunity');
  }

  /** Lua 32-39. */
  AddSource(src: PrefabInstance): void {
    // Lua 33: not self.sources[src]
    if (!this.sources.has(src)) {
      // Lua 34: self.sources[src] = true
      this.sources.add(src);
      // Lua 35: src ~= self.inst
      if (src !== this.inst) {
        // Lua 36: self.inst:ListenForEvent("onremove", self._onremovesource, src)
        this.inst.ListenForEvent('onremove', this._onremovesource, src);
      }
    }
  }

  /** Lua 41-48. */
  RemoveSource(src: PrefabInstance): void {
    // Lua 42: self.sources[src]
    if (this.sources.has(src)) {
      // Lua 43: src ~= self.inst
      if (src !== this.inst) {
        // Lua 44: self.inst:RemoveEventCallback("onremove", self._onremovesource, src)
        this.inst.RemoveEventCallback('onremove', this._onremovesource, src);
      }
      // Lua 46: self._onremovesource(src)
      this._onremovesource(src);
    }
  }
}
