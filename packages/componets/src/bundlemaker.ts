import type { LuaFn } from './luaFn';

export type BundleMakerOnStartBundlingFn<Inst, Doer> = LuaFn<[inst: Inst, doer: Doer]>;

/**
 * components/bundlemaker.lua: the bundling container and bundled prefab a wrap makes, the skin it passes on, and the
 * callback bundler.lua's StartBundling runs through OnStartBundling.
 */
export class BundleMaker<Inst = unknown, Doer = unknown> {
  bundlingprefab?: string;
  bundledprefab?: string;
  bundledskinname?: string;
  bundledskin_id?: string;
  onstartbundlingfn?: BundleMakerOnStartBundlingFn<Inst, Doer>;
  private readonly inst: Inst;

  constructor(inst: Inst) {
    this.inst = inst;
  }

  SetBundlingPrefabs(bundling: string, bundled: string): void {
    this.bundlingprefab = bundling;
    this.bundledprefab = bundled;
  }

  SetSkinData(skinname?: string, skin_id?: string): void {
    this.bundledskinname = skinname;
    this.bundledskin_id = skin_id;
  }

  SetOnStartBundlingFn(fn: BundleMakerOnStartBundlingFn<Inst, Doer> | undefined): void {
    this.onstartbundlingfn = fn;
  }

  OnStartBundling(doer: Doer): void {
    this.onstartbundlingfn?.(this.inst, doer);
  }
}
