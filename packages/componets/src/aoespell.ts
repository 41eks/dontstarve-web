import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { TheWorld } from '../../prefab/src/TheWorld';
import type { ReadonlyVector3 } from '../../prefab/src/transform';
import type { AOETargeting } from './aoetargeting';
import type { SpellBook } from './spellbook';

declare module './entityEvents' {
  interface EntityEventData {
    /** aoespell.lua CastSpell, at the caster. */
    oncastaoespell: { readonly item: PrefabInstance; readonly pos: ReadonlyVector3; readonly success: boolean };
  }
}

export type AOESpellResult = readonly [success: boolean, reason?: string];
type AOESpellInst = PrefabInstance & {
  readonly components: {
    readonly spellbook?: Pick<SpellBook, 'CanBeUsedBy'>;
    readonly aoetargeting?: AOETargeting;
    readonly inventoryitem?: { GetGrandOwner(): unknown };
    readonly fueled?: { IsEmpty(): boolean };
  };
};

/** components/aoespell.lua: a spell cast at a point. */
export class AOESpell<Inst extends AOESpellInst = AOESpellInst, Doer extends PrefabInstance = PrefabInstance> {
  private readonly inst: Inst;
  spellfn?: (inst: Inst, doer: Doer, pos: ReadonlyVector3) => AOESpellResult;

  // Lua 1-5
  constructor(inst: Inst) {
    this.inst = inst;
  }

  /** Lua 7-9 */
  SetSpellFn(fn: AOESpell<Inst, Doer>['spellfn']): void {
    this.spellfn = fn;
  }

  /** Lua 11-24 */
  CastSpell(doer: Doer, pos: ReadonlyVector3): AOESpellResult {
    // Lua 12-18
    const [success, reason] = this.spellfn?.(this.inst, doer, pos) ?? [true];
    // Lua 20-22
    if (doer.isValid()) {
      doer.PushEvent('oncastaoespell', { item: this.inst, pos, success });
    }
    // Lua 23
    return reason === undefined ? [success] : [success, reason];
  }

  /** Lua 26-68 */
  CanCast(doer: Doer, pos: ReadonlyVector3): boolean {
    // Lua 27-29
    if (this.spellfn === undefined) {
      return false;
    }
    const { spellbook, inventoryitem, fueled, aoetargeting } = this.inst.components;
    // Lua 31
    if (spellbook !== undefined) {
      // Lua 32-33
      if (!spellbook.CanBeUsedBy(doer)) {
        return false;
      } else if (inventoryitem !== undefined) {
        // Lua 36-40
        if (inventoryitem.GetGrandOwner() !== doer || fueled?.IsEmpty()) {
          return false;
        }
      } else {
        // Not ported (Lua 41-45): a player who is the spellbook.
        // Lua 47
        return false;
      }
    }
    // Lua 51-61. Not ported (Lua 54-55): a disabled aoetargeting; nothing disables one.
    // Not ported (Lua 63-65): riding; no rider is ported.
    // Lua 67
    return TheWorld.Map.CanCastAtPoint(
      pos,
      aoetargeting?.alwaysvalid,
      aoetargeting?.allowwater,
      aoetargeting?.deployradius,
    );
  }
}
