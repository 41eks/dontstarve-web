import { GetTaskRemaining, type EntityTask, type PrefabInstance } from '../../prefab/src/prefabInstance';
import type { EventData } from './entityEvents';
import { TOTAL_DAY_TIME } from './perishable';

/** wereeater.lua OnSave. */
export interface WereEaterSave {
  monster_count: number;
  task_left: number;
}
/** inst.forcetransformfn(inst, mode): `mode` is a wereitem's were_mode, or nil for a random form. */
export type ForceTransformFn<Inst> = (inst: Inst, mode?: string) => void;
/** What EatMosterFood reads of the food. */
export interface WereFood {
  hasTag(tag: string): boolean;
  /** wereitems.lua: the form the totem turns its eater into. */
  readonly were_mode?: string;
}

export type WereEaterInst = PrefabInstance & { readonly components: { readonly wereeater?: WereEater } };

/** Lua 1-3. */
function OnEat(inst: WereEaterInst, data: EventData<'oneat'>): void {
  // Lua 2
  inst.components.wereeater!.EatMosterFood(data as { readonly food: WereFood });
}

/** Lua 37-51. */
function OnMonsterCooldown<Inst extends PrefabInstance>(self: WereEater<Inst>): void {
  // Lua 38
  const old = self.monster_count;
  if (old > 1) {
    // Lua 40-41
    self.monster_count = old - 1;
    self.forget_task = self.inst.DoTaskInTime(self.duration, () => OnMonsterCooldown(self));
  } else {
    // Lua 43-44
    self.monster_count = 0;
    self.forget_task = undefined;
  }
  // Lua 46-50
  self.inst.PushEvent('wereeaterchanged', { old, new: self.monster_count, istransforming: false });
}

/** Lua 5-13: components/wereeater.lua `WereEater`: monster food and cursed totems turn the eater. */
export class WereEater<Inst extends PrefabInstance = PrefabInstance> {
  readonly inst: Inst;
  readonly duration = TOTAL_DAY_TIME / 2;
  monster_count = 0;
  forget_task?: EntityTask;
  private forcetransformfn?: ForceTransformFn<Inst>;

  constructor(inst: Inst) {
    this.inst = inst;
    // Lua 12
    inst.ListenForEvent('oneat', OnEat);
  }

  /** Lua 15-17. */
  OnRemoveFromEntity(): void {
    this.inst.RemoveEventCallback('oneat', OnEat);
  }

  /** Lua 19-21. */
  SetForceTransformFn(fn: ForceTransformFn<Inst> | undefined): void {
    this.forcetransformfn = fn;
  }

  /** Lua 23-29. */
  ResetFoodMemory(): void {
    this.monster_count = 0;
    this.forget_task?.Cancel();
    this.forget_task = undefined;
  }

  /** Lua 31-35. */
  ForceTransformToWere(mode?: string): void {
    this.forcetransformfn?.(this.inst, mode);
  }

  /** Lua 53-88. */
  EatMosterFood(data: { readonly food: WereFood }): void {
    // Lua 54-57: already transformed
    if (this.inst.hasTag('wereplayer')) {
      return;
    }
    // Lua 59-60
    const forcetransform = data.food.hasTag('wereitem');
    let shouldtransform = forcetransform;
    // Lua 61
    if (data.food.hasTag('monstermeat')) {
      // Lua 62-66
      const old = this.monster_count;
      this.monster_count = old + 1;
      if (this.monster_count >= 2) {
        shouldtransform = true;
      }
      // Lua 67-70
      this.forget_task?.Cancel();
      this.forget_task = this.inst.DoTaskInTime(this.duration, () => OnMonsterCooldown(this));
      // Lua 72-76
      this.inst.PushEvent('wereeaterchanged', { old, new: this.monster_count, istransforming: shouldtransform });
    }
    // Lua 79-81
    if (shouldtransform) {
      this.ForceTransformToWere(forcetransform ? data.food.were_mode : undefined);
    }
  }

  /** Lua 84-92. */
  OnSave(): WereEaterSave | undefined {
    return this.monster_count > 0 && this.forget_task !== undefined
      ? { monster_count: this.monster_count, task_left: GetTaskRemaining(this.forget_task) }
      : undefined;
  }

  /** Lua 94-102. */
  OnLoad(data: Partial<WereEaterSave>): void {
    if (data.monster_count !== undefined) {
      this.monster_count = Math.max(0, data.monster_count);
      this.forget_task?.Cancel();
      this.forget_task =
        this.monster_count > 0
          ? this.inst.DoTaskInTime(data.task_left ?? this.duration, () => OnMonsterCooldown(this))
          : undefined;
    }
  }

  // Not ported (Lua 104-106): GetDebugString, a diagnostic string.
}

declare module './entityEvents' {
  interface EntityEventData {
    /** wereeater.lua: how many monster foods the eater remembers. */
    wereeaterchanged: { readonly old: number; readonly new: number; readonly istransforming: boolean };
  }
}
