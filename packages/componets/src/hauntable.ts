import type { LuaFn } from './luaFn';
import { ComponentTimer } from './timer';
import { createMemo, GetTime } from '../../signals/src';

/** tuning.lua HAUNT_INSTANT_REZ / HAUNT_SMALL / HAUNT_COOLDOWN_SMALL / HAUNT_COOLDOWN_MEDIUM. */
export const HAUNT_INSTANT_REZ = 9999;
export const HAUNT_SMALL = 3;
export const HAUNT_TINY = 1;
export const HAUNT_COOLDOWN_SMALL = 3;
export const HAUNT_COOLDOWN_MEDIUM = 5;
export const HAUNT_PANIC_TIME_SMALL = 3;

export interface HauntableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent(name: string, data?: unknown): void;
}

export type HauntableOnHauntFn = LuaFn<[inst: HauntableInst, haunter: Haunter], boolean>;

/** The ghost doing the haunting. */
export interface Haunter {
  hasTag(tag: string): boolean;
  PushEvent(name: string, data?: unknown): void;
  getPosition?(): import('three').Vector3;
}

/**
 * components/hauntable.lua: DoHaunt runs onhaunt, sends `respawnfromghost` for an
 * instant-rez value, then holds the `haunted` tag for the cooldown. The cooldown is a game-time timer
 * whose expiry is StopHaunt. Panic has its own deadline; flicker and shader fx are not ported.
 */
export class Hauntable {
  private readonly inst: HauntableInst;
  private readonly cooldown: ComponentTimer;
  private readonly panicTask: ComponentTimer;
  private readonly panicking;
  panicable = false;
  get panic(): boolean {
    return this.panicking.value;
  }
  /** hauntable.lua DefaultOnHauntFn; SetOnHauntFn(nil) leaves DoHaunt only pushing `haunted`. */
  private onhauntfn?: HauntableOnHauntFn = () => true;
  /** self.onhaunt, as AddHauntableCustomReaction reads it to wrap. */
  get onhaunt(): HauntableOnHauntFn | undefined {
    return this.onhauntfn;
  }
  private hauntvalue: number | undefined;
  private noWipeValue = false; // Lua 17: self.no_wipe_value = false
  /** self.cooldown: replaces both defaults of DoHaunt. */
  private cooldownSeconds: number | undefined;
  /** False for a haunt that replaces the inst: a successful one then starts no cooldown. */
  cooldown_on_successful_haunt = true;
  private hauntedValue = false;
  private disposed = false;

  constructor(inst: HauntableInst) {
    this.inst = inst;
    this.cooldown = new ComponentTimer(() => this.StopHaunt());
    this.panicTask = new ComponentTimer(() => {});
    this.panicking = createMemo(() => this.panicTask.snapshot.get().status === 'scheduled');
  }

  get cooldownState() {
    return this.cooldown.snapshot;
  }
  get panicTimer() {
    return this.panicTask.snapshot;
  }
  /** Lua 53-60: panicking counts as haunted, and neither timer gets shorter. */
  Panic(panictime: number = HAUNT_PANIC_TIME_SMALL): void {
    this.setHaunted(true);
    for (const timer of [this.panicTask, this.cooldown]) {
      const { value } = timer.snapshot;
      timer.start(Math.max(value.status === 'scheduled' ? value.endTime - GetTime() : 0, panictime));
    }
  }
  IsHaunted(): boolean {
    return this.hauntedValue;
  }
  SetOnHauntFn(fn: HauntableOnHauntFn | undefined): void {
    this.onhauntfn = fn;
  }
  SetCooldown(seconds: number | undefined): void {
    this.cooldownSeconds = seconds;
  }
  SetHauntValue(value: number | undefined): void {
    // Lua 47-49: nil leaves the existing value alone. Lua considers 0 a value.
    if (value !== undefined) {
      this.hauntvalue = value;
      this.noWipeValue = true;
    }
  }

  /** Assignment to self.hauntvalue inside a haunt callback. */
  SetHauntValueForHaunt(value: number): void {
    this.hauntvalue = value;
  }

  DoHaunt(doer: Haunter): void {
    if (this.disposed) {
      return;
    }
    if (this.onhauntfn) {
      const success = this.onhauntfn(this.inst, doer);
      if (success) {
        if (this.hauntvalue === HAUNT_INSTANT_REZ && doer.hasTag('playerghost')) {
          doer.PushEvent('respawnfromghost', { source: this.inst });
        }
        // Lua 94-96: clear the callback's value unless SetHauntValue marked it persistent.
        if (!this.noWipeValue) {
          this.hauntvalue = undefined;
        }
      }
      this.setHaunted(true);
      if (!success || this.cooldown_on_successful_haunt) {
        this.cooldown.start(this.cooldownSeconds ?? (success ? HAUNT_COOLDOWN_MEDIUM : HAUNT_COOLDOWN_SMALL));
      }
    }
    this.inst.PushEvent('haunted');
  }

  StopHaunt(): void {
    this.cooldown.stop();
    this.setHaunted(false);
  }

  /** inst:RemoveComponent("hauntable"): the cooldown task and the `haunted` tag go with it. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.panicTask.stop();
    this.panicking.dispose();
    this.StopHaunt();
  }

  private setHaunted(haunted: boolean): void {
    this.hauntedValue = haunted;
    if (haunted) {
      this.inst.addTag('haunted');
    } else {
      this.inst.removeTag('haunted');
    }
  }
}
