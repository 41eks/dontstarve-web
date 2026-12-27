// Scaffold from components/preserver.lua.
import { FunctionOrValue } from '../../behaviours/src/simutil';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** A rate, or a function of the holder and the item that returns it. */
export type PreserverRate<Item = object> = number | ((inst: PrefabInstance, item: Item) => number | undefined);

/** Lua 1-6: components/preserver.lua `Preserver`: how fast the items its entity holds perish. */
export class Preserver<Item = object> {
  readonly inst: PrefabInstance;
  private perish_rate_multiplier: PreserverRate<Item>;

  constructor(inst: PrefabInstance) {
    // Lua 2: self.inst = inst
    this.inst = inst;
    // Lua 4: self.perish_rate_multiplier = 1
    this.perish_rate_multiplier = 1;
    // Not ported (Lua 5): no ported item's temperature follows its holder's preserver (temperature.lua 333).
    // self.temperature_rate_multiplier = 1
  }

  /** Lua 8-10. */
  SetPerishRateMultiplier(rate: PreserverRate<Item>): void {
    // Lua 9: self.perish_rate_multiplier = rate
    this.perish_rate_multiplier = rate;
  }

  /** Lua 12-14. */
  GetPerishRateMultiplier(item: Item): number {
    // Lua 13: return FunctionOrValue(self.perish_rate_multiplier, self.inst, item) or 1
    return (
      FunctionOrValue<number | undefined, [PrefabInstance, Item]>(this.perish_rate_multiplier, this.inst, item) ?? 1
    );
  }

  // Not ported (Lua 16-22): as Lua 5.
  // SetTemperatureRateMultiplier(rate) { ... }
  // GetTemperatureRateMultiplier(item) { ... }

  // Not ported (Lua 24-42): GetDebugString, the debug overlay's text.
}
