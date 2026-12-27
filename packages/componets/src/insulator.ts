import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { WorldSeason } from '../../signals/src';

/** SEASONS.WINTER keeps the wearer warm, SEASONS.SUMMER keeps it cool. */
export type InsulationType = Extract<WorldSeason, 'winter' | 'summer'>;

/** Lua 1-5: components/insulator.lua `Insulator`. */
export class Insulator {
  readonly inst: PrefabInstance;
  /** The seconds it adds to its type's side of Temperature:GetInsulation. */
  insulation: number;
  type: InsulationType;

  constructor(inst: PrefabInstance) {
    // Lua 2: self.inst = inst
    this.inst = inst;
    // Lua 3: self.insulation = 0
    this.insulation = 0;
    // Lua 4: self.type = SEASONS.WINTER
    this.type = 'winter';
  }

  /** Lua 7-9. */
  SetSummer(): void {
    // Lua 8: self.type = SEASONS.SUMMER
    this.type = 'summer';
  }

  /** Lua 11-13. */
  SetWinter(): void {
    // Lua 12: self.type = SEASONS.WINTER
    this.type = 'winter';
  }

  /** Lua 15-17. */
  GetType(): InsulationType {
    // Lua 16: return self.type
    return this.type;
  }

  /** Lua 19-21. */
  IsType(type: InsulationType): boolean {
    // Lua 20: return self.type == type
    return this.type === type;
  }

  /** Lua 23-25. */
  SetInsulation(val: number): void {
    // Lua 24: self.insulation = val
    this.insulation = val;
  }

  /** Lua 27-29. */
  GetInsulation(): readonly [insulation: number, type: InsulationType] {
    // Lua 28: return self.insulation, self:GetType()
    return [this.insulation, this.GetType()];
  }
}
