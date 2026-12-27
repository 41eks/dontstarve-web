import type { LuaFn } from './luaFn';
import { SourceModifierList } from './sourcemodifierlist';

/** workmultiplier.lua specialfn(inst, action, target, tool, numworks, recoil): undefined keeps numworks. */
export type SpecialWorkMultiplierFn<Inst> = LuaFn<
  [inst: Inst, action: string, target: object, tool: object | undefined, numworks: number, recoil: boolean | undefined],
  number | undefined
>;

/** Lua 3-7: components/workmultiplier.lua `WorkMultiplier`. */
export class WorkMultiplier<Inst extends object = object> {
  readonly inst: Inst;
  private readonly actions = new Map<string, SourceModifierList>();
  private specialfn?: SpecialWorkMultiplierFn<Inst>;

  constructor(inst: Inst) {
    this.inst = inst;
  }

  /** Lua 9-11. */
  GetMultiplier(action: string): number {
    return this.actions.get(action)?.Get() ?? 1;
  }

  /** Lua 13-19. */
  AddMultiplier(action: string, multiplier: number, source: object): void {
    // Lua 14
    let list = this.actions.get(action);
    if (list === undefined) {
      // Lua 15
      list = new SourceModifierList();
      this.actions.set(action, list);
    }
    // Lua 18
    list.SetModifier(source, multiplier);
  }

  /** Lua 21-25. */
  RemoveMultiplier(action: string, source: object): void {
    this.actions.get(action)?.RemoveModifier(source);
  }

  /** Lua 27-29. */
  SetSpecialMultiplierFn(fn: SpecialWorkMultiplierFn<Inst> | undefined): void {
    this.specialfn = fn;
  }

  /** Lua 31-33. */
  ResolveSpecialWorkAmount(
    action: string,
    target: object,
    tool: object | undefined,
    numworks: number,
    recoil: boolean | undefined,
  ): number {
    return this.specialfn?.(this.inst, action, target, tool, numworks, recoil) ?? numworks;
  }
}
