import type { ReadonlyVector3 } from '@dontstarve-web/animation/transformRoot';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { KlausSackKey } from './klaussackkey';

/** The item UseKey takes: an antler or the true key, or any item an action brings. */
export interface KlausSackKeyItem {
  readonly components: {
    readonly klaussackkey?: KlausSackKey;
    readonly stackable?: { Get(): { remove(): void } };
  };
  isValid(): boolean;
  remove(): void;
}

/** Who turns the key: the prefab throws what breaks off the lock toward them. */
export interface KlausSackDoer {
  getPosition?(): ReadonlyVector3;
}

/** What onusekeyfn returns: whether it opened, why not, and whether the key is used up. */
export type KlausSackUseKeyResult = readonly [success: boolean, fail_msg?: string, consumed?: boolean];

/** components/klaussacklock.lua `KlausSackLock`. */
export class KlausSackLock<Inst extends PrefabInstance = PrefabInstance> {
  private readonly inst: Inst;
  private onusekeyfn?: (inst: Inst, key: KlausSackKeyItem, doer: KlausSackDoer) => KlausSackUseKeyResult;

  constructor(inst: Inst) {
    // Lua 2: self.inst = inst
    this.inst = inst;
    // Lua 7: inst:AddTag("klaussacklock")
    inst.addTag('klaussacklock');
  }

  /** Lua 10-12. */
  OnRemoveFromEntity(): void {
    // Lua 11: self.inst:RemoveTag("klaussacklock")
    this.inst.removeTag('klaussacklock');
  }

  /** Lua 14-16. */
  SetOnUseKey(onusekeyfn: (inst: Inst, key: KlausSackKeyItem, doer: KlausSackDoer) => KlausSackUseKeyResult): void {
    // Lua 15: self.onusekeyfn = onusekeyfn
    this.onusekeyfn = onusekeyfn;
  }

  /** Lua 18-36. */
  UseKey(key: KlausSackKeyItem | undefined, doer: KlausSackDoer): readonly [success: boolean, fail_msg?: string] {
    // Lua 19: key == nil or not key:IsValid() or self.onusekeyfn == nil
    if (key === undefined || !key.isValid() || this.onusekeyfn === undefined) {
      // Lua 20
      return [false];
    }
    // Lua 23: local success, fail_msg, consumed = self.onusekeyfn(self.inst, key, doer)
    const [success, fail_msg, consumed] = this.onusekeyfn(this.inst, key, doer);
    // Lua 24
    if (consumed) {
      // Lua 25-29
      if (key.components.stackable !== undefined) {
        key.components.stackable.Get().remove();
      } else {
        key.remove();
      }
    }
    // Lua 32-34
    if (success) {
      return [true];
    }
    // Lua 35: return false, fail_msg
    return [false, fail_msg];
  }
}
