import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { LuaFn } from './luaFn';

/** An entry of the spell wheel. Not ported: its art, `execute` and the checks the wheel's widget reads. */
export interface SpellBookItem<Inst> {
  readonly label: string;
  readonly onselect?: LuaFn<[inst: Inst]>;
}

/**
 * components/spellbook.lua: the spells of an item and the one selected. Not ported, as the spell wheel is not: the
 * radii, bgdata, sounds, SetOnOpenFn, SetOnCloseFn, SetShouldOpenFn and OpenSpellBook; and SetSpellAction, SetSpellFn,
 * HasSpellFn and CastSpell, the spells cast without a target point.
 */
export class SpellBook<Inst extends PrefabInstance = PrefabInstance> {
  private readonly inst: Inst;
  tag?: string;
  items?: readonly SpellBookItem<Inst>[];
  spell_id?: number;
  spellname?: string;

  constructor(inst: Inst) {
    this.inst = inst;
  }

  SetRequiredTag(tag: string): void {
    this.tag = tag;
  }

  SetItems(items: readonly SpellBookItem<Inst>[]): void {
    this.items = items;
  }

  /** Not ported: canusefn, which no ported spellbook sets, and a player who is the spellbook. */
  CanBeUsedBy(user: Pick<PrefabInstance, 'hasTag'>): boolean {
    return (this.tag === undefined || user.hasTag(this.tag)) && this.items !== undefined && this.items.length > 0;
  }

  /** `id` counts from 1, as the Lua's. */
  SelectSpell(id: number): boolean {
    this.spell_id = id;
    const item = this.items?.[id - 1];
    if (item === undefined) {
      return false;
    }
    item.onselect?.(this.inst);
    return true;
  }

  GetSelectedSpell(): number | undefined {
    return this.spell_id;
  }

  SetSpellName(name: string | undefined): void {
    this.spellname = name;
  }

  GetSpellName(): string | undefined {
    return this.spellname;
  }
}
