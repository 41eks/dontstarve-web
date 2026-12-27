import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** Lua's table.removearrayvalue on the owner's list. */
function removeFromOwner(owner: PrefabInstance, inst: PrefabInstance): void {
  const children = owner.highlightchildren;
  const index = children?.indexOf(inst) ?? -1;
  if (index >= 0) {
    children!.splice(index, 1);
  }
}

/**
 * components/highlightchild.lua: an entity drawn as part of its owner, listed in owner.highlightchildren so that what
 * highlights or fades the owner reaches it too. Not ported (Lua 1-4, 10-15, 25-27): syncowner, which tells the owner to
 * remote clients.
 */
export class HighlightChild {
  readonly inst: PrefabInstance;
  owner?: PrefabInstance;

  /** Lua 6-16. */
  constructor(inst: PrefabInstance) {
    // Lua 7
    this.inst = inst;
    // Lua 8
    this.owner = undefined;
  }

  /** Lua 18-22. */
  OnRemoveEntity(): void {
    // Lua 19
    if (this.owner !== undefined) {
      // Lua 20
      removeFromOwner(this.owner, this.inst);
    }
  }

  /** Lua 24-29. */
  SetOwner(owner: PrefabInstance | undefined): void {
    // Lua 28
    this.OnChangeOwner(owner);
  }

  // Not ported (Lua 31-33): SetOnChangeOwnerFn, which no ported prefab calls.
  // SetOnChangeOwnerFn(fn: (inst: PrefabInstance, owner: PrefabInstance | undefined) => void): void {
  //   // Lua 32: self.onchangeownerfn = fn
  // }

  /** Lua 35-55. */
  OnChangeOwner(owner: PrefabInstance | undefined): void {
    // Lua 37: this is never a dedicated server.
    // Lua 38
    if (this.owner !== undefined) {
      // Not ported (Lua 39): AnimState has no highlight colour.
      //   self.inst.AnimState:SetHighlightColour()
      // Lua 40
      removeFromOwner(this.owner, this.inst);
    }
    // Lua 42
    this.owner = owner;
    // Lua 43
    if (owner !== undefined) {
      // Lua 44-48
      (owner.highlightchildren ??= []).push(this.inst);
    }
    // Not ported (Lua 52-54): onchangeownerfn, set by SetOnChangeOwnerFn.
    //   if self.onchangeownerfn then
    //     self.onchangeownerfn(self.inst, owner)
    //   end
  }
}
