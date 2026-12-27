import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { GetRainDomesAtXZ } from './raindome';

/** Lua 1-5: components/raindomewatcher.lua `RainDomeWatcher`, on the active player: whether a rain dome covers it. */
export class RainDomeWatcher {
  readonly inst: PrefabInstance;
  private underdome: boolean;

  constructor(inst: PrefabInstance) {
    // Lua 2: self.inst = inst
    this.inst = inst;
    // Lua 3: self.underdome = false
    this.underdome = false;
    // Lua 4: inst:StartUpdatingComponent(self)
    inst.StartUpdatingComponent(this);
  }

  /** Lua 7-9. */
  IsUnderRainDome(): boolean {
    // Lua 8: return self.underdome
    return this.underdome;
  }

  /** Lua 11-24. */
  OnUpdate(_dt: number): void {
    // Lua 12-13: local domes = GetRainDomesAtXZ(x, z)
    const domes = GetRainDomesAtXZ(this.inst, this.inst.getPosition());
    // Lua 14: #domes > 0
    if (domes.length > 0) {
      // Lua 15: not self.underdome
      if (!this.underdome) {
        // Lua 16: self.underdome = true
        this.underdome = true;
        // Lua 17: self.inst:PushEvent("enterraindome")
        this.inst.PushEvent('enterraindome');
      }
      // Lua 19: self.inst:PushEvent("underraindomes", domes)
      this.inst.PushEvent('underraindomes', domes);
    } else if (
      // Lua 20: self.underdome
      this.underdome
    ) {
      // Lua 21: self.underdome = false
      this.underdome = false;
      // Lua 22: self.inst:PushEvent("exitraindome")
      this.inst.PushEvent('exitraindome');
    }
  }
}
