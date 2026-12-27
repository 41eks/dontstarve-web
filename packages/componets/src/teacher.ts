import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { Builder } from './builder';

/** The learner, as Teach reads it. */
export type TeachTarget = PrefabInstance & { readonly components: { readonly builder?: Builder } };
/** Teach's `success, reason`: the reason is an ACTIONFAIL.TEACH line. */
export type TeachResult = readonly [success: boolean, reason?: 'KNOWN' | 'CANTLEARN'];

/** Lua 1-4: components/teacher.lua `Teacher`. */
export class Teacher<Inst extends PrefabInstance = PrefabInstance> {
  readonly inst: Inst;
  recipe?: string;
  // A method, so that an item's own Teacher is any item's.
  onteach?(inst: Inst, learner: PrefabInstance): void;

  constructor(inst: Inst) {
    // Lua 2-3
    this.inst = inst;
    this.recipe = undefined;
  }

  /** Lua 6-8. */
  SetRecipe(recipe: string | undefined): void {
    // Lua 7
    this.recipe = recipe;
  }

  /** Lua 10-28. */
  Teach(target: TeachTarget): TeachResult {
    // Lua 11
    if (this.recipe === undefined) {
      // Lua 12
      this.inst.remove();
      // Lua 13
      return [false];
      // Lua 14
    } else if (target.components.builder === undefined) {
      // Lua 15
      return [false];
      // Lua 16
    } else if (target.components.builder.KnowsRecipe(this.recipe)) {
      // Lua 17
      return [false, 'KNOWN'];
      // Lua 18
    } else if (!target.components.builder.CanLearn(this.recipe)) {
      // Lua 19
      return [false, 'CANTLEARN'];
    } else {
      // Lua 21
      target.components.builder.UnlockRecipe(this.recipe);
      // Lua 22-24
      this.onteach?.(this.inst, target);
      // Lua 25
      this.inst.remove();
      // Lua 26
      return [true];
    }
  }
}
