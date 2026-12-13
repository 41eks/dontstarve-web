import type { LuaFn } from './luaFn';

export type BundleMakerOnStartBundlingFn<Inst, Doer> = LuaFn<[inst: Inst, doer: Doer]>;

/**
 * Lua 1-6: components/bundlemaker.lua `BundleMaker`, from `pnpm extract:lua --scaffold components/bundlemaker.lua`: the
 * bundling container and bundled prefab a wrap makes, the skin it passes on, and the callback bundler.lua's
 * StartBundling runs through OnStartBundling.
 */
export class BundleMaker<Inst = unknown, Doer = unknown> {
  readonly inst: Inst;
  bundlingprefab?: string;
  bundledprefab?: string;
  bundledskinname?: string;
  bundledskin_id?: string;
  onstartbundlingfn?: BundleMakerOnStartBundlingFn<Inst, Doer>;

  constructor(inst: Inst) {
    // Lua 2: self.inst = inst
    this.inst = inst;
  }

  /** Lua 8-11. */
  SetBundlingPrefabs(bundling: string, bundled: string): void {
    this.bundlingprefab = bundling;
    this.bundledprefab = bundled;
  }

  /** Lua 13-16. */
  SetSkinData(skinname?: string, skin_id?: string): void {
    this.bundledskinname = skinname;
    this.bundledskin_id = skin_id;
  }

  /** Lua 18-20. */
  SetOnStartBundlingFn(fn: BundleMakerOnStartBundlingFn<Inst, Doer> | undefined): void {
    this.onstartbundlingfn = fn;
  }

  /** Lua 22-26. */
  OnStartBundling(doer: Doer): void {
    if (this.onstartbundlingfn !== undefined) {
      this.onstartbundlingfn(this.inst, doer);
    }
  }
}
