import type { PrefabInstance } from '../../prefab/src/prefabInstance';

// Not ported (Lua 1-10): GiveOrDropItem, which only DoErase calls.
// function GiveOrDropItem(item: ItemEntity, doer: PrefabInstance, eraser: PrefabInstance): void {}

/** Lua 12-17: components/erasablepaper.lua `ErasablePaper`: what ACTIONS.ERASE_PAPER turns the paper into. */
export class ErasablePaper {
  readonly inst: PrefabInstance;
  erased_prefab: string;
  stacksize: number;

  constructor(inst: PrefabInstance) {
    // Lua 13
    this.inst = inst;
    // Lua 15
    this.erased_prefab = 'papyrus';
    // Lua 16
    this.stacksize = 1;
  }

  // Not ported (Lua 19-29): SetErasedPrefab and SetStackSize; no ported item calls them.
  // SetErasedPrefab(prefab: string): void {}
  // SetStackSize(size: number): void {}

  // Not ported (Lua 31-66): DoErase; ACTIONS.ERASE_PAPER and its `papereraser` structure are not ported.
  // DoErase(eraser: PrefabInstance, doer: PrefabInstance): ItemEntity | undefined {}
}
