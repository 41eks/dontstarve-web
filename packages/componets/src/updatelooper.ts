import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** An update function of its entity; AddPostUpdateFn calls it without `dt`. */
export type UpdateFn<Inst = PrefabInstance> = (inst: Inst, dt: number) => void;
export type PostUpdateFn<Inst = PrefabInstance> = (inst: Inst) => void;

// Lua 4
const _PostUpdates = new Map<PrefabInstance, (PostUpdateFn<never> | undefined)[]>();
// Lua 121: it is now safe to add or remove fns during UpdateLooper_PostUpdate.
let _IsPostUpdating = false;

/** Closes the gaps removed functions left in `fns` from `from` on, as the source's table compaction does. */
function compact(fns: (PostUpdateFn<never> | undefined)[], from = 0): void {
  let j = from;
  for (let i = from; i < fns.length; i++) {
    const fn = fns[i];
    if (fn) {
      fns[j] = fn;
      j++;
    }
  }
  fns.length = j;
}

/** Lua 157-190, which update.lua's PostUpdate runs after every update of the frame. */
export function UpdateLooper_PostUpdate(): void {
  // Lua 158
  _IsPostUpdating = true;
  try {
    // Lua 159
    for (const [inst, fns] of _PostUpdates) {
      // Lua 160
      let pendingremoval = false;
      // Lua 162-171: fns may grow while it runs.
      for (let i = 0; i < fns.length; i++) {
        // Lua 163
        const fn = fns[i];
        // Lua 164: undefined means removed during the post update loop.
        if (fn) {
          // Lua 165
          fn(inst as never);
          // Lua 166: it could have removed itself.
          pendingremoval = pendingremoval || fns[i] === undefined;
        } else {
          // Lua 168
          pendingremoval = true;
        }
      }
      // Lua 172
      if (pendingremoval) {
        // Lua 173-183
        compact(fns);
        // Lua 184
        if (fns.length <= 0) {
          // Lua 185
          _PostUpdates.delete(inst);
        }
      }
    }
  } finally {
    // Lua 189
    _IsPostUpdating = false;
  }
}

/** main.lua starts a world session with an empty table. */
export function ResetPostUpdates(): void {
  _PostUpdates.clear();
}

/**
 * components/updatelooper.lua: generic update loops of an entity, since DoPeriodicTask(0) does not run precisely every
 * frame. Not ported: the long and wall update functions, which no ported prefab adds.
 */
export class UpdateLooper {
  private readonly inst: PrefabInstance;
  private readonly onupdatefns: UpdateFn<never>[];
  // Not ported (Lua 9-10): longupdatefns and onwallupdatefns.
  private readonly postupdatefns: (PostUpdateFn<never> | undefined)[];
  private OnUpdatesToRemove?: UpdateFn<never>[];

  /** Lua 6-12. */
  constructor(inst: PrefabInstance) {
    // Lua 7
    this.inst = inst;
    // Lua 8
    this.onupdatefns = [];
    // Lua 11
    this.postupdatefns = [];
  }

  /** Lua 14-18. */
  OnRemoveFromEntity(): void {
    // Lua 15
    this.inst.StopUpdatingComponent(this);
    // Not ported (Lua 16): self.inst:StopWallUpdatingComponent(self), for the wall update functions.
    // Lua 17
    _PostUpdates.delete(this.inst);
  }

  /** Lua 20-22. */
  OnRemoveEntity(): void {
    // Lua 21
    _PostUpdates.delete(this.inst);
  }

  /** Lua 24-29. */
  AddOnUpdateFn<Inst extends PrefabInstance>(fn: UpdateFn<Inst>): void {
    // Lua 25
    if (this.onupdatefns.length <= 0) {
      // Lua 26
      this.inst.StartUpdatingComponent(this);
    }
    // Lua 28
    this.onupdatefns.push(fn);
  }

  /** Lua 31-38. */
  RemoveOnUpdateFn<Inst extends PrefabInstance>(fn: UpdateFn<Inst>): void {
    // Lua 32
    if (this.onupdatefns.length > 0) {
      // Lua 33-36
      (this.OnUpdatesToRemove ??= []).push(fn);
    }
  }

  // Not ported: no ported prefab adds one.
  // /** Lua 40-42. */
  // AddLongUpdateFn(fn: UpdateFn<never>): void {
  //   // Lua 41: table.insert(self.longupdatefns, fn)
  //   this.longupdatefns.push(fn);
  // }

  // Not ported: no ported prefab adds one.
  // /** Lua 44-51. */
  // RemoveLongUpdateFn(fn: UpdateFn<never>): void {
  //   if (
  //     // Lua 45: #self.longupdatefns > 0
  //     this.longupdatefns.length > 0
  //   ) {
  //     if (
  //       // Lua 46: not self.OnLongUpdatesToRemove
  //       !(this.OnLongUpdatesToRemove !== undefined)
  //     ) {
  //       // Lua 47: self.OnLongUpdatesToRemove = {}
  //       this.OnLongUpdatesToRemove = [];
  //     }
  //     // Lua 49: table.insert(self.OnLongUpdatesToRemove,fn)
  //     this.OnLongUpdatesToRemove!.push(fn);
  //   }
  // }

  /** Lua 53-68. */
  OnUpdate(dt: number): void {
    // Lua 54
    if (this.OnUpdatesToRemove) {
      // Lua 55-58
      for (const fn of this.OnUpdatesToRemove) {
        const index = this.onupdatefns.indexOf(fn);
        if (index >= 0) {
          this.onupdatefns.splice(index, 1);
        }
      }
      // Lua 59
      if (this.onupdatefns.length <= 0) {
        // Lua 60
        this.inst.StopUpdatingComponent(this);
      }
      // Lua 62
      this.OnUpdatesToRemove = undefined;
    }
    // Lua 65
    for (let i = this.onupdatefns.length - 1; i >= 0; i--) {
      // Lua 66
      this.onupdatefns[i](this.inst as never, dt);
    }
  }

  // Not ported: no ported prefab adds one.
  // /** Lua 70-82. */
  // LongUpdate(dt: number): void {
  //   if (
  //     // Lua 71: self.OnLongUpdatesToRemove
  //     this.OnLongUpdatesToRemove !== undefined
  //   ) {
  //     // Lua 72: for i = 1, #self.OnLongUpdatesToRemove
  //     for (let i = 1, last = this.OnLongUpdatesToRemove!.length; i <= last; i++) {
  //       // Lua 73: local fn = self.OnLongUpdatesToRemove[i]
  //       TODO<void>(73);
  //       // Lua 74: table.removearrayvalue(self.longupdatefns, fn)
  //       TODO<void>(74);
  //     }
  //     // Lua 76: self.OnLongUpdatesToRemove = nil
  //     this.OnLongUpdatesToRemove = undefined;
  //   }
  //   // Lua 79: for i = #self.longupdatefns, 1, -1
  //   for (let i = this.longupdatefns.length; i >= 1; i--) {
  //     // Lua 80: self.longupdatefns[i](self.inst, dt)
  //     TODO<void>(80);
  //   }
  // }

  // Not ported: no ported prefab adds one.
  // /** Lua 84-89. */
  // AddOnWallUpdateFn(fn: UpdateFn<never>): void {
  //   if (
  //     // Lua 85: #self.onwallupdatefns <= 0
  //     this.onwallupdatefns.length <= 0
  //   ) {
  //     // Lua 86: self.inst:StartWallUpdatingComponent(self)
  //     TODO<void>(86);
  //   }
  //   // Lua 88: table.insert(self.onwallupdatefns, fn)
  //   this.onwallupdatefns.push(fn);
  // }

  // Not ported: no ported prefab adds one.
  // /** Lua 91-98. */
  // RemoveOnWallUpdateFn(fn: UpdateFn<never>): void {
  //   if (
  //     // Lua 92: #self.onwallupdatefns > 0
  //     this.onwallupdatefns.length > 0
  //   ) {
  //     if (
  //       // Lua 93: not self.OnWallUpdatesToRemove
  //       !(this.OnWallUpdatesToRemove !== undefined)
  //     ) {
  //       // Lua 94: self.OnWallUpdatesToRemove = {}
  //       this.OnWallUpdatesToRemove = [];
  //     }
  //     // Lua 96: table.insert(self.OnWallUpdatesToRemove, fn)
  //     this.OnWallUpdatesToRemove!.push(fn);
  //   }
  // }

  // Not ported: no ported prefab adds one.
  // /** Lua 100-117. */
  // OnWallUpdate(dt: number): void {
  //   if (
  //     // Lua 101: TheNet:IsServerPaused()
  //     TODO<boolean>(101)
  //   ) {
  //     // Lua 101: return
  //     return;
  //   }
  //   if (
  //     // Lua 103: self.OnWallUpdatesToRemove
  //     this.OnWallUpdatesToRemove !== undefined
  //   ) {
  //     // Lua 104: for i = 1, #self.OnWallUpdatesToRemove
  //     for (let i = 1, last = this.OnWallUpdatesToRemove!.length; i <= last; i++) {
  //       // Lua 105: local fn = self.OnWallUpdatesToRemove[i]
  //       TODO<void>(105);
  //       // Lua 106: table.removearrayvalue(self.onwallupdatefns, fn)
  //       TODO<void>(106);
  //     }
  //     if (
  //       // Lua 108: #self.onwallupdatefns <= 0
  //       this.onwallupdatefns.length <= 0
  //     ) {
  //       // Lua 109: self.inst:StopWallUpdatingComponent(self)
  //       TODO<void>(109);
  //     }
  //     // Lua 111: self.OnWallUpdatesToRemove = nil
  //     this.OnWallUpdatesToRemove = undefined;
  //   }
  //   // Lua 114: for i = 1, #self.onwallupdatefns
  //   for (let i = 1, last = this.onwallupdatefns.length; i <= last; i++) {
  //     // Lua 115: self.onwallupdatefns[i](self.inst, dt)
  //     TODO<void>(115);
  //   }
  // }

  /** Lua 123-128. */
  AddPostUpdateFn<Inst extends PrefabInstance>(fn: PostUpdateFn<Inst>): void {
    // Lua 124
    if (this.postupdatefns.length <= 0) {
      // Lua 125
      _PostUpdates.set(this.inst, this.postupdatefns);
    }
    // Lua 127
    this.postupdatefns.push(fn);
  }

  /** Lua 130-155. */
  RemovePostUpdateFn<Inst extends PrefabInstance>(fn: PostUpdateFn<Inst>): void {
    // Lua 131-132
    const i = this.postupdatefns.indexOf(fn);
    if (i < 0) {
      return;
    }
    // Lua 134, 137-147
    this.postupdatefns[i] = undefined;
    // Lua 133
    if (!_IsPostUpdating) {
      // not post updating loop, so it's safe to remove now
      compact(this.postupdatefns, i);
      // Lua 148
      if (this.postupdatefns.length <= 0) {
        // Lua 149
        _PostUpdates.delete(this.inst);
      }
    }
  }
}
