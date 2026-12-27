import { createMemo, createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import type { LuaFn } from './luaFn';

/** Lua's `success, reason`: `{ ok: false, reason }` is `false, reason`. */
export type PocketWatchCastResult = boolean | { readonly ok: false; readonly reason?: string };
export type PocketWatchCastSpellFn<Inst, Doer> = LuaFn<
  [inst: Inst, doer: Doer, target?: object, pos?: Vector3],
  PocketWatchCastResult
>;
export type PocketWatchCanCastFn<Inst, Doer> = LuaFn<[inst: Inst, doer: Doer, target?: object, pos?: Vector3], boolean>;

const INACTIVE: readonly string[] = Object.freeze(['pocketwatch_inactive']);

/**
 * Lua 6-14: components/pocketwatch.lua `PocketWatch`. The `inactive` setter (Lua 2-4) keeps the pocketwatch_inactive
 * tag, which is derived from it here; RemoveComponent drops it as OnRemoveFromEntity (Lua 16-18) does.
 */
export class PocketWatch<Inst extends object = object, Doer extends object = object> implements DerivedTags {
  readonly inst: Inst;
  private readonly inactiveState = createSignal(true);
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  CanCastFn?: PocketWatchCanCastFn<Inst, Doer>;
  DoCastSpell?: PocketWatchCastSpellFn<Inst, Doer>;

  constructor(inst: Inst) {
    this.inst = inst;
    this.derivedTags = readonlySignal(createMemo(() => (this.inactiveState.get() ? INACTIVE : NO_TAGS)));
  }

  get inactive(): boolean {
    return this.inactiveState.value;
  }
  set inactive(value: boolean) {
    this.inactiveState.set(value);
  }

  /** Lua 21-23. */
  CanCast(doer: Doer, target?: object, pos?: Vector3): boolean {
    return this.inactive && (this.CanCastFn === undefined || this.CanCastFn(this.inst, doer, target, pos));
  }

  /** Lua 25-32. */
  CastSpell(doer: Doer, target?: object, pos?: Vector3): PocketWatchCastResult {
    // Lua 26
    if (this.DoCastSpell !== undefined && this.inactive) {
      // Lua 27-28
      return this.DoCastSpell(this.inst, doer, target, pos);
    }
    // Lua 30
    return false;
  }
}
