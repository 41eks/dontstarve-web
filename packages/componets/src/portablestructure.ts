import type { LuaFn } from './luaFn';

/** components/portablestructure.lua: a structure that folds up into its item. */
export class PortableStructure<Inst = unknown, Doer = unknown> {
  readonly inst: Inst;
  private ondismantlefn?: LuaFn<[inst: Inst, doer: Doer]>;

  /** Lua 1-4. */
  constructor(inst: Inst) {
    this.inst = inst;
  }

  /** Lua 6-8. */
  SetOnDismantleFn(fn: LuaFn<[inst: Inst, doer: Doer]> | undefined): void {
    this.ondismantlefn = fn;
  }

  /** Lua 10-14. */
  Dismantle(doer: Doer): void {
    this.ondismantlefn?.(this.inst, doer);
  }
}
