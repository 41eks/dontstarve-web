import { SourceModifierList } from './sourcemodifierlist';

type TaggedTarget = { hasTag(tag: string): boolean };

/** components/damagetypebonus.lua: multiply the bonuses for every matching target tag. */
export class DamageTypeBonus {
  private readonly tags = new Map<string, SourceModifierList>();

  constructor(_inst: object) {}

  AddBonus(tag: string, source: object, multiplier: number, key?: string): void {
    let modifiers = this.tags.get(tag);
    if (!modifiers) {
      modifiers = new SourceModifierList();
      this.tags.set(tag, modifiers);
    }
    modifiers.SetModifier(source, multiplier, key);
  }

  GetBonus(target?: TaggedTarget): number {
    let bonus = 1;
    for (const [tag, modifiers] of this.tags) {
      if (target?.hasTag(tag)) {
        bonus *= modifiers.Get();
      }
    }
    return bonus;
  }

  dispose(): void {
    for (const modifiers of this.tags.values()) {
      modifiers.Reset();
    }
    this.tags.clear();
  }
}
