import type { Vector3 } from 'three';

/** The entity a debuff is attached to: Debuff:Stop reaches its debuffable as EntityScript:RemoveDebuff does. */
export interface DebuffTarget {
  readonly components: { debuffable?: { RemoveDebuff(name: string): void } };
}

export type DebuffAttachedFn<Inst, Target> = (
  inst: Inst,
  target: Target,
  followsymbol: string,
  followoffset: Vector3,
  data?: unknown,
  buffer?: unknown,
) => void;
export type DebuffDetachedFn<Inst, Target> = (inst: Inst, target: Target | undefined) => void;
export type DebuffExtendedFn<Inst, Target> = (
  inst: Inst,
  target: Target | undefined,
  followsymbol: string,
  followoffset: Vector3,
  data?: unknown,
  buffer?: unknown,
) => void;
export type DebuffChangeFollowSymbolFn<Inst, Target> = (
  inst: Inst,
  target: Target | undefined,
  followsymbol: string,
  followoffset: Vector3,
) => void;

/** What a debuffable calls on the debuff component of a buff entity it holds. */
export interface DebuffComponent<Target = never> {
  keepondespawn?: boolean;
  AttachTo(
    name: string,
    target: Target,
    followsymbol: string,
    followoffset: Vector3,
    data?: unknown,
    buffer?: unknown,
  ): void;
  OnDetach(): void;
  Extend(followsymbol: string, followoffset: Vector3, data?: unknown, buffer?: unknown): void;
  ChangeFollowSymbol(followsymbol: string, followoffset: Vector3): void;
}

/** Lua 1-10: components/debuff.lua `Debuff`, the buff entity's side of a debuffable's debuff. */
export class Debuff<Inst = unknown, Target extends DebuffTarget = DebuffTarget> implements DebuffComponent<Target> {
  private readonly inst: Inst;
  name?: string;
  target?: Target;
  private onattachedfn?: DebuffAttachedFn<Inst, Target>;
  private ondetachedfn?: DebuffDetachedFn<Inst, Target>;
  private onextendedfn?: DebuffExtendedFn<Inst, Target>;
  private onchangefollowsymbolfn?: DebuffChangeFollowSymbolFn<Inst, Target>;
  /** Debuffable:RemoveOnDespawn keeps this debuff when its target despawns. */
  keepondespawn?: boolean;

  constructor(inst: Inst) {
    this.inst = inst;
  }

  /** Lua 12-14. */
  SetAttachedFn(fn: DebuffAttachedFn<Inst, Target> | undefined): void {
    this.onattachedfn = fn;
  }

  /** Lua 16-18. */
  SetDetachedFn(fn: DebuffDetachedFn<Inst, Target> | undefined): void {
    this.ondetachedfn = fn;
  }

  /** Lua 20-22. */
  SetExtendedFn(fn: DebuffExtendedFn<Inst, Target> | undefined): void {
    this.onextendedfn = fn;
  }

  /** Lua 24-26. */
  SetChangeFollowSymbolFn(fn: DebuffChangeFollowSymbolFn<Inst, Target> | undefined): void {
    this.onchangefollowsymbolfn = fn;
  }

  /** Lua 28-32: target:RemoveDebuff(name), which is its debuffable's. */
  Stop(): void {
    if (this.target !== undefined && this.name !== undefined) {
      this.target.components.debuffable?.RemoveDebuff(this.name);
    }
  }

  /** Lua 34-41: should only be called by the debuffable component. */
  AttachTo(
    name: string,
    target: Target,
    followsymbol: string,
    followoffset: Vector3,
    data?: unknown,
    buffer?: unknown,
  ): void {
    this.name = name;
    this.target = target;
    if (this.onattachedfn !== undefined) {
      this.onattachedfn(this.inst, target, followsymbol, followoffset, data, buffer);
    }
  }

  /** Lua 43-51: should only be called by the debuffable component. */
  OnDetach(): void {
    const target = this.target;
    this.name = undefined;
    this.target = undefined;
    if (this.ondetachedfn !== undefined) {
      this.ondetachedfn(this.inst, target);
    }
  }

  /** Lua 53-57. */
  Extend(followsymbol: string, followoffset: Vector3, data?: unknown, buffer?: unknown): void {
    if (this.onextendedfn !== undefined) {
      this.onextendedfn(this.inst, this.target, followsymbol, followoffset, data, buffer);
    }
  }

  /** Lua 59-64: should only be called by the debuffable component. */
  ChangeFollowSymbol(followsymbol: string, followoffset: Vector3): void {
    if (this.onchangefollowsymbolfn !== undefined) {
      this.onchangefollowsymbolfn(this.inst, this.target, followsymbol, followoffset);
    }
  }
}
