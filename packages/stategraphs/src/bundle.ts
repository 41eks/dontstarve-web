import { GetActionFailString } from '../../componets/src/stringutil';

/** The bundling container, as WRAPBUNDLE.fn reads it. */
export interface WrapBundleTarget {
  readonly components: { readonly container?: { IsEmpty(): boolean } };
}

/** The doer of WRAPBUNDLE: its bundler and talker. */
export interface WrapBundleDoer {
  readonly prefab?: string;
  hasTag(tag: string): boolean;
  readonly components: {
    readonly bundler?: { IsBundling(bundlinginst: object | undefined): boolean; FinishBundling(): boolean | undefined };
    readonly talker?: { Say(script: string): void };
  };
}

/**
 * actions.lua WRAPBUNDLE.fn, which containers.lua's bundle_container button runs as BufferedAction(doer, inst,
 * ACTIONS.WRAPBUNDLE):Do().
 */
export function performWrapBundleAction(target: WrapBundleTarget | undefined, doer: WrapBundleDoer): boolean {
  const bundler = doer.components.bundler;
  if (bundler !== undefined && bundler.IsBundling(target)) {
    if (target!.components.container !== undefined && !target!.components.container.IsEmpty()) {
      return bundler.FinishBundling() ?? false;
    } else if (doer.components.talker !== undefined) {
      const script = GetActionFailString(doer, 'WRAPBUNDLE', 'EMPTY');
      if (script !== undefined) {
        doer.components.talker.Say(script);
      }
    }
    return true;
  }
  return false;
}
