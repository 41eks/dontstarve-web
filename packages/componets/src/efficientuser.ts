import { SourceModifierList } from './sourcemodifierlist';

/** components/efficientuser.lua: how much of a tool's use each action of this entity costs. */
export class EfficientUser {
  private readonly actions = new Map<string, SourceModifierList>();

  /** Lua 8-12. */
  OnRemoveFromEntity(): void {
    for (const v of this.actions.values()) {
      v.Reset();
    }
  }

  /** Lua 14-16. */
  GetMultiplier(action: string): number {
    return this.actions.get(action)?.Get() ?? 1;
  }

  /** Lua 18-28. Not ported (Lua 25-27): ACTIONS.REMOVELUNARBUILDUP, which MINE's multiplier also sets. */
  AddMultiplier(action: string, multiplier: number, source: unknown, key?: string): void {
    let list = this.actions.get(action);
    if (!list) {
      list = new SourceModifierList();
      this.actions.set(action, list);
    }
    list.SetModifier(source, multiplier, key);
  }

  /** Lua 30-38. Not ported (Lua 35-37): ACTIONS.REMOVELUNARBUILDUP. */
  RemoveMultiplier(action: string, source: unknown, key?: string): void {
    this.actions.get(action)?.RemoveModifier(source, key);
  }
}
