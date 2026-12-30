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
 * frame. Not ported: the long update functions, which no ported prefab adds.
 */
export class UpdateLooper {
  private readonly inst: PrefabInstance;
  private readonly onupdatefns: UpdateFn<never>[];
  // Not ported (Lua 9): longupdatefns.
  private readonly onwallupdatefns: UpdateFn<never>[];
  private readonly postupdatefns: (PostUpdateFn<never> | undefined)[];
  private OnUpdatesToRemove?: UpdateFn<never>[];
  private OnWallUpdatesToRemove?: UpdateFn<never>[];

  /** Lua 6-12. */
  constructor(inst: PrefabInstance) {
    // Lua 7
    this.inst = inst;
    // Lua 8
    this.onupdatefns = [];
    // Lua 10
    this.onwallupdatefns = [];
    // Lua 11
    this.postupdatefns = [];
  }

  /** Lua 14-18. */
  OnRemoveFromEntity(): void {
    // Lua 15
    this.inst.StopUpdatingComponent(this);
    // Lua 16
    this.inst.StopWallUpdatingComponent(this);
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

  /** Lua 84-89. */
  AddOnWallUpdateFn<Inst extends PrefabInstance>(fn: UpdateFn<Inst>): void {
    // Lua 85
    if (this.onwallupdatefns.length <= 0) {
      // Lua 86
      this.inst.StartWallUpdatingComponent(this);
    }
    // Lua 88
    this.onwallupdatefns.push(fn);
  }

  /** Lua 91-98. */
  RemoveOnWallUpdateFn<Inst extends PrefabInstance>(fn: UpdateFn<Inst>): void {
    // Lua 92
    if (this.onwallupdatefns.length > 0) {
      // Lua 93-96
      (this.OnWallUpdatesToRemove ??= []).push(fn);
    }
  }

  /** Lua 100-117. `paused` is TheNet:IsServerPaused(), which the update pass knows. */
  OnWallUpdate(dt: number, paused = false): void {
    // Lua 101
    if (paused) {
      return;
    }
    // Lua 103
    if (this.OnWallUpdatesToRemove) {
      // Lua 104-107
      for (const fn of this.OnWallUpdatesToRemove) {
        const index = this.onwallupdatefns.indexOf(fn);
        if (index >= 0) {
          this.onwallupdatefns.splice(index, 1);
        }
      }
      // Lua 108
      if (this.onwallupdatefns.length <= 0) {
        // Lua 109
        this.inst.StopWallUpdatingComponent(this);
      }
      // Lua 111
      this.OnWallUpdatesToRemove = undefined;
    }
    // Lua 114-116
    for (let i = 0; i < this.onwallupdatefns.length; i++) {
      this.onwallupdatefns[i](this.inst as never, dt);
    }
  }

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
