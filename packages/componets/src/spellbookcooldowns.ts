import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** prefabs/spellbookcooldown.lua's inst, as this component uses it. */
export interface SpellBookCooldown extends PrefabInstance {
  GetSpellName(): string;
  GetPercent(): number;
  InitSpellCooldown(spellname: string, duration: number): void;
  RestartSpellCooldown(duration: number): void;
}

/**
 * components/spellbookcooldowns.lua: the spells its inst cannot cast yet. The Lua's hash of a spell's name is only for
 * the network, so the name is the key here.
 */
export class SpellBookCooldowns {
  private readonly inst: PrefabInstance;
  private readonly cooldowns = new Map<string, SpellBookCooldown>();

  constructor(inst: PrefabInstance) {
    this.inst = inst;
  }

  IsInCooldown(spellname: string): boolean {
    return this.cooldowns.has(spellname);
  }

  GetSpellCooldownPercent(spellname: string): number | undefined {
    return this.cooldowns.get(spellname)?.GetPercent();
  }

  RegisterSpellbookCooldown(cd: SpellBookCooldown): void {
    const spellname = cd.GetSpellName();
    this.cooldowns.set(spellname, cd);
    // self._onremovecd
    this.inst.ListenForEvent('onremove', () => this.cooldowns.delete(spellname), cd);
  }

  RestartSpellCooldown(spellname: string, duration: number): void {
    let cd = this.cooldowns.get(spellname);
    if (cd !== undefined) {
      cd.RestartSpellCooldown(duration);
      return;
    }
    cd = SpawnPrefab('spellbookcooldown', this.inst.getPosition()) as unknown as SpellBookCooldown;
    cd.entityParent = this.inst;
    // Not ported: Network:SetClassifiedTarget; there is one simulation.
    cd.InitSpellCooldown(spellname, duration);
    this.RegisterSpellbookCooldown(cd);
  }

  StopSpellCooldown(spellname: string): void {
    this.cooldowns.get(spellname)?.remove();
  }
}
