import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';

/** prophider.lua OnSave. */
export interface PropHiderSave {
  hiding: true;
  counter?: number;
}

/** Lua 48-76. */
function WillUnhide_Bridge(inst: PrefabInstance, self: PropHider): void {
  self.hide_task = undefined;

  if (self.willunhidefn !== undefined) {
    const target = self.willunhidefn(inst);
    if (target !== undefined) {
      self.ShowFromProp();
      self.onunhidefn?.(inst, target);
      return;
    }
  }

  if (self.counter! > 1) {
    self.counter = self.counter! - 1;
  } else {
    self.ShowFromProp();
    // onunhidefn is not called without a target.
    return;
  }

  //Reschedule
  self.hide_task = inst.DoTaskInTime(self.GenerateHideTime(), () => WillUnhide_Bridge(inst, self));
}

/**
 * components/prophider.lua: an entity out of the scene behind a prop, until `willunhidefn` finds whom it waits for or it
 * has looked `counter` times. Not ported (Lua 157-159): GetDebugString.
 */
export class PropHider {
  readonly inst: PrefabInstance;
  // Lua 4-5
  hideupdate_duration = 6;
  hideupdate_variance = 1;
  propcreationfn?: (inst: PrefabInstance) => PrefabInstance | undefined;
  onvisiblefn?: (inst: PrefabInstance) => void;
  willunhidefn?: (inst: PrefabInstance) => PrefabInstance | undefined;
  onunhidefn?: (inst: PrefabInstance, target: PrefabInstance) => void;
  onhidefn?: (inst: PrefabInstance) => void;
  prop?: PrefabInstance;
  counter?: number;
  hiding?: boolean;
  hide_task?: EntityTask;

  // Lua 1-15
  constructor(inst: PrefabInstance) {
    this.inst = inst;
  }

  // Lua 17-19
  SetPropCreationFn(fn: PropHider['propcreationfn']): void {
    this.propcreationfn = fn;
  }

  // Lua 21-23
  SetOnVisibleFn(fn: PropHider['onvisiblefn']): void {
    this.onvisiblefn = fn;
  }

  // Lua 25-27
  SetWillUnhideFn(fn: PropHider['willunhidefn']): void {
    this.willunhidefn = fn;
  }

  // Lua 29-31
  SetOnUnhideFn(fn: PropHider['onunhidefn']): void {
    this.onunhidefn = fn;
  }

  // Lua 33-35
  SetOnHideFn(fn: PropHider['onhidefn']): void {
    this.onhidefn = fn;
  }

  // Lua 37-39
  GenerateHideTime(): number {
    return this.hideupdate_duration + this.hideupdate_variance * (Math.random() * 2 - 1);
  }

  // Lua 41-46
  ClearHideTask(): void {
    if (this.hide_task !== undefined) {
      this.hide_task.Cancel();
      this.hide_task = undefined;
    }
  }

  // Lua 78-112
  HideWithProp(duration?: number, counter?: number): void {
    if (this.hiding) {
      return;
    }
    this.hiding = true;
    this.counter = counter ?? 10;

    if (duration === undefined) {
      duration = this.GenerateHideTime();
    }

    this.inst.RemoveFromScene();

    this.ClearHideTask();
    this.hide_task = this.inst.DoTaskInTime(duration, inst => WillUnhide_Bridge(inst, this));

    if (this.prop !== undefined) {
      if (this.prop.isValid()) {
        this.prop.remove();
      }
      this.prop = undefined;
    }

    if (this.propcreationfn !== undefined) {
      const prop = this.propcreationfn(this.inst);
      if (prop !== undefined) {
        this.prop = prop;
        prop.persists = false; // Do not save props always generate them.
      }
    }

    this.onhidefn?.(this.inst);
  }

  // Lua 114-132
  ShowFromProp(): void {
    if (!this.hiding) {
      return;
    }
    this.hiding = undefined;
    this.counter = undefined;
    this.ClearHideTask();

    this.inst.ReturnToScene();

    this.onvisiblefn?.(this.inst);

    if (this.prop !== undefined && this.prop.isValid()) {
      this.prop.PushEvent('propreveal', this.inst);
    }
    this.prop = undefined;
  }

  // Lua 134
  OnRemoveFromEntity(): void {
    this.ClearHideTask();
  }

  // Lua 135
  OnEntitySleep(): void {
    this.ClearHideTask();
  }

  // Lua 137-141
  OnEntityWake(): void {
    if (this.hiding && this.hide_task === undefined) {
      this.hide_task = this.inst.DoTaskInTime(this.GenerateHideTime(), inst => WillUnhide_Bridge(inst, this));
    }
  }

  // Hiding, it is out of the scene, where these tell it of its tile.
  OnLimboSleep(): void {
    this.OnEntitySleep();
  }

  OnLimboWake(): void {
    this.OnEntityWake();
  }

  // Lua 143-148
  OnSave(): PropHiderSave | undefined {
    return this.hiding ? { hiding: true, counter: this.counter } : undefined;
  }

  // Lua 150-155. The importer turns the "hidetime" of old saves into `hiding`.
  OnLoad(data: PropHiderSave | undefined): void {
    if (data !== undefined && data.hiding) {
      this.HideWithProp(undefined, data.counter);
    }
  }
}
