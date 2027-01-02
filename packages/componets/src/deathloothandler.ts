import { addComponent } from '../../prefab/src/components';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { LootDropper } from './lootdropper';

/** What is saved once the death has dropped or stored the loot. */
export interface DeathLootHandlerSaveData {
  level?: number;
  loot?: string[];
  /** EntityScript:SetPersistData adds the component to an inst whose fn does not. */
  add_component_if_missing?: true;
}

/** components/deathloothandler.lua: the loot a dying creature leaves to its corpse, and whether it has done so. */
export class DeathLootHandler {
  // Lua 7-8
  private level = 0;
  private loot: string[] = [];

  constructor(_inst: object) {}

  /** Lua 11-15. */
  StoreLoot(prefabs: readonly string[]): void {
    for (const pref of prefabs) {
      this.loot.push(pref);
    }
  }

  /** Lua 17-19. */
  GetLoot(): string[] {
    return this.loot;
  }

  /** Lua 21-23. */
  SetLevel(num: number): void {
    this.level = num;
  }

  /** Lua 25-27. */
  GetLevel(): number {
    return this.level;
  }

  /** Lua 29-31. */
  OnSave(): DeathLootHandlerSaveData | undefined {
    return this.level > 0 ? { level: this.level, loot: this.loot, add_component_if_missing: true } : undefined;
  }

  /** Lua 33-38. */
  OnLoad(data: DeathLootHandlerSaveData | undefined): void {
    if (data !== undefined) {
      this.level = data.level ?? 0;
      this.loot = [...(data.loot ?? [])];
    }
  }
}

/** What the EntityScript methods below reach on their inst. */
type DyingInst = PrefabInstance & {
  readonly components: {
    deathloothandler?: DeathLootHandler;
    lootdropper?: LootDropper;
    health?: { readonly is_corpsing?: boolean };
  };
};

/** EntityScript:SetDeathLootLevel, entityscript.lua 2172-2179. For mob/corpse death states on save/load. */
export function SetDeathLootLevel(inst: PrefabInstance, num: number): void {
  const { components } = inst as DyingInst;
  (components.deathloothandler ?? addComponent(inst as DyingInst, 'deathloothandler', DeathLootHandler)).SetLevel(num);
}

/** EntityScript:GetDeathLootLevel, entityscript.lua 2181-2185. */
export function GetDeathLootLevel(inst: PrefabInstance): number {
  return (inst as DyingInst).components.deathloothandler?.GetLevel() ?? 0;
}

/**
 * EntityScript:DropDeathLoot, entityscript.lua 2188-2200. To handle just dropping it like usual, OR store it in the
 * corpse if we're corpsing.
 */
export function DropDeathLoot(inst: PrefabInstance): void {
  SetDeathLootLevel(inst, 1);
  const { lootdropper, health, deathloothandler } = (inst as DyingInst).components;
  if (lootdropper !== undefined) {
    if (health!.is_corpsing) {
      deathloothandler!.StoreLoot(lootdropper.GenerateLoot());
    } else {
      lootdropper.DropLoot(inst.getPosition());
    }
  }
}

/** EntityScript:GetDeathLoot, entityscript.lua 2202-2206. */
export function GetDeathLoot(inst: PrefabInstance): string[] | undefined {
  return (inst as DyingInst).components.deathloothandler?.GetLoot();
}
