interface KlausSackKeyInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

// Not ported (Lua 18-21): only klaussackspawner.lua listens to ms_restoreklaussackkey, and it is not ported.
// /** Lua 18-21. */
// function RestoreKey(inst, self): void {
//   // Lua 19: self.task = nil
//   // Lua 20: TheWorld:PushEvent("ms_restoreklaussackkey", inst)
// }

/** components/klaussackkey.lua `KlausSackKey`. */
export class KlausSackKey {
  private readonly inst: KlausSackKeyInst;
  truekey?: true;

  constructor(inst: KlausSackKeyInst) {
    // Lua 2: self.inst = inst
    this.inst = inst;
    // Lua 5: inst:AddTag("klaussackkey")
    inst.addTag('klaussackkey');
  }

  /** Lua 10-16. */
  OnRemoveFromEntity(): void {
    // Not ported (Lua 11-14): self.task, which only RestoreKey uses.
    // Lua 15: self.inst:RemoveTag("klaussackkey")
    this.inst.removeTag('klaussackkey');
  }

  /** Lua 23-43. */
  SetTrueKey(truekey: boolean | undefined): void {
    // Lua 24
    if (truekey) {
      // Lua 25
      if (!this.truekey) {
        // Lua 26: self.truekey = true
        this.truekey = true;
        // Not ported (Lua 27-34): RestoreKey, now or once the world has loaded.
      }
    } else if (this.truekey) {
      // Lua 37: self.truekey = nil
      this.truekey = undefined;
      // Not ported (Lua 38-41): self.task, which only RestoreKey uses.
    }
  }
}
