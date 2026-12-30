import type { PrefabInstance } from '../../prefab/src/prefabInstance';

export interface MermCandidateSave {
  calories: number;
  transformation_calories: number;
}

/** Lua 1-5: components/mermcandidate.lua `MermCandidate`, how far a merm on the throne has eaten itself to be king. */
export class MermCandidate {
  readonly inst: PrefabInstance;
  // Lua 3-4
  calories = 0;
  transformation_calories = 50;

  constructor(inst: PrefabInstance) {
    this.inst = inst;
  }

  /** Lua 7-12. */
  AddCalories(food: { readonly components: { readonly edible?: { GetHunger(eater?: unknown): number } } }): void {
    // Lua 8
    if (food.components.edible) {
      // Lua 9-10
      const calories_consumed = food.components.edible.GetHunger(this.inst);
      this.calories = this.calories + calories_consumed;
    }
  }

  /** Lua 14-16. */
  ResetCalories(): void {
    this.calories = 0;
  }

  /** Lua 18-20. */
  ShouldTransform(): boolean {
    return this.calories >= this.transformation_calories;
  }

  /** Lua 22-27. */
  OnSave(): MermCandidateSave {
    return {
      calories: this.calories,
      transformation_calories: this.transformation_calories,
    };
  }

  /** Lua 29-37. */
  OnLoad(data: Partial<MermCandidateSave>): void {
    // Lua 30-32
    if (data.calories !== undefined) {
      this.calories = data.calories;
    }
    // Lua 34-36
    if (data.transformation_calories !== undefined) {
      this.transformation_calories = data.transformation_calories;
    }
  }
}
