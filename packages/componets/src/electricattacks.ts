import { removeComponent } from '../../prefab/src/components';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { SourceModifierList } from './sourcemodifierlist';

/** Lua 3-6: components/electricattacks.lua `ElectricAttacks`: its entity's attacks are electric while it has a source. */
export class ElectricAttacks {
  readonly inst: PrefabInstance;
  /** SourceModifierList(inst, false, SourceModifierList.boolean): 1 is true. */
  private readonly _sources: SourceModifierList;

  constructor(inst: PrefabInstance) {
    // Lua 4
    this.inst = inst;
    // Lua 5
    this._sources = new SourceModifierList(0, Math.max);
  }

  /** Lua 8-10. */
  AddSource(source: PrefabInstance): void {
    // Lua 9
    this._sources.SetModifier(source, 1);
  }

  /** Lua 12-17. */
  RemoveSource(source: PrefabInstance): void {
    // Lua 13
    this._sources.RemoveModifier(source);
    // Lua 14
    if (this._sources.Get() === 0) {
      // Lua 15
      removeComponent(this.inst, 'electricattacks');
    }
  }
}
