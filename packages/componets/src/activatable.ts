import { createMemo, createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';
import type { DerivedTags } from './derivedTags';
import type { LuaFn } from './luaFn';

/**
 * What OnActivate returns: Lua's `success, msg`. `true` (or nil, which DoActivate treats as success for legacy
 * reasons) activates; `{ ok: false, msg }` is `false, msg`.
 */
export type ActivateResult = boolean | undefined | { readonly ok: false; readonly msg?: string };

export interface ActivatableInst {
  PushEvent(name: string, data?: unknown): void;
}

export type ActivatableOnActivateFn<Inst, Doer> = LuaFn<[inst: Inst, doer: Doer], ActivateResult>;
export type ActivatableCanActivateFn<Inst, Doer> = LuaFn<[inst: Inst, doer: Doer], ActivateResult>;

/** `success, msg` of CanActivate / DoActivate. */
export interface ActivationOutcome {
  readonly success: boolean | undefined;
  readonly msg?: string;
}

function outcome(result: ActivateResult): ActivationOutcome {
  return typeof result === 'object'
    ? { success: false, ...(result.msg ? { msg: result.msg } : {}) }
    : { success: result };
}

/**
 * components/activatable.lua. Its property setters add and remove `inactive`, `standingactivation`,
 * `quickactivation`, `activatable_forceright` and `activatable_forcenopickup` with the fields, so the tags are derived
 * from them; RemoveComponent drops them with the component as OnRemoveFromEntity's RemoveTag does.
 */
export class Activatable<Inst extends ActivatableInst = ActivatableInst, Doer = unknown> implements DerivedTags {
  private readonly inst: Inst;
  private readonly inactiveState = createSignal(true);
  private readonly standingactionState = createSignal(false);
  private readonly quickactionState = createSignal(false);
  private readonly forcerightclickactionState = createSignal(false);
  private readonly forcenopickupactionState = createSignal(false);
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  OnActivate?: ActivatableOnActivateFn<Inst, Doer>;
  CanActivateFn?: ActivatableCanActivateFn<Inst, Doer>;

  constructor(inst: Inst, activcb?: ActivatableOnActivateFn<Inst, Doer>) {
    this.inst = inst;
    this.OnActivate = activcb;
    this.derivedTags = readonlySignal(
      createMemo(() =>
        Object.freeze(
          (
            [
              [this.inactiveState, 'inactive'],
              [this.standingactionState, 'standingactivation'],
              [this.quickactionState, 'quickactivation'],
              [this.forcerightclickactionState, 'activatable_forceright'],
              [this.forcenopickupactionState, 'activatable_forcenopickup'],
            ] as const
          ).flatMap(([state, tag]) => (state.get() ? [tag] : [])),
        ),
      ),
    );
  }

  get inactive(): boolean {
    return this.inactiveState.value;
  }
  set inactive(value: boolean) {
    this.inactiveState.set(value);
  }
  get standingaction(): boolean {
    return this.standingactionState.value;
  }
  set standingaction(value: boolean) {
    this.standingactionState.set(value);
  }
  get quickaction(): boolean {
    return this.quickactionState.value;
  }
  set quickaction(value: boolean) {
    this.quickactionState.set(value);
  }
  get forcerightclickaction(): boolean {
    return this.forcerightclickactionState.value;
  }
  set forcerightclickaction(value: boolean) {
    this.forcerightclickactionState.set(value);
  }
  get forcenopickupaction(): boolean {
    return this.forcenopickupactionState.value;
  }
  set forcenopickupaction(value: boolean) {
    this.forcenopickupactionState.set(value);
  }

  CanActivate(doer: Doer): ActivationOutcome {
    return this.CanActivateFn ? outcome(this.CanActivateFn(this.inst, doer)) : { success: this.inactive };
  }

  /** Without OnActivate it returns nil; a successful activation pushes `onactivated`. */
  DoActivate(doer: Doer): ActivationOutcome {
    if (!this.OnActivate) {
      return { success: undefined };
    }
    this.inactive = false;
    const result = outcome(this.OnActivate(this.inst, doer));
    if (result.success) {
      this.inst.PushEvent('onactivated', { doer });
    }
    return result;
  }
}
