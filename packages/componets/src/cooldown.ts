/** A scheduled task the cooldown can cancel. */
export interface CooldownTask {
  Cancel(): void;
}

/** The entity cooldown.lua was added to: a task scheduler and the game clock. */
export interface CooldownInst {
  DoTaskInTime(seconds: number, fn: (inst: CooldownInst, ...args: unknown[]) => void, ...args: unknown[]): CooldownTask;
  GetTime(): number;
}

/** cooldown.lua OnSave: charged, or the time left to charge. */
export interface CooldownSaveState {
  charged?: boolean;
  time_to_charge?: number;
}

/**
 * components/cooldown.lua: one charging task with a deadline, the callbacks the owner registers, and its save
 * state. The long-update shortcut is the owner's business; this port keeps the deadline in game time.
 */
export class Cooldown {
  readonly inst: CooldownInst;
  charged = false;
  cooldown_duration?: number;
  cooldown_deadline?: number;
  startchargingfn?: (inst: CooldownInst) => void;
  onchargedfn?: (inst: CooldownInst) => void;
  task?: CooldownTask;

  constructor(inst: CooldownInst) {
    this.inst = inst;
  }

  OnRemoveFromEntity(): void {
    if (this.task !== undefined) {
      this.task.Cancel();
      this.task = undefined;
    }
  }

  /** cooldown.lua StartCharging: cancel the old task, arm the new one and run the owner's callback. */
  StartCharging(time = this.cooldown_duration): void {
    if (time === undefined) {
      return;
    }
    this.charged = false;
    this.cooldown_deadline = this.inst.GetTime() + time;
    this.task?.Cancel();
    this.task = this.inst.DoTaskInTime(time, () => this.doneCharging());
    this.startchargingfn?.(this.inst);
  }

  /** cooldown.lua FinishCharging: only a deadline completes early. */
  FinishCharging(): void {
    if (this.cooldown_deadline !== undefined) {
      this.doneCharging();
    }
  }

  GetTimeToCharged(): number {
    return this.cooldown_deadline === undefined ? 0 : this.cooldown_deadline - this.inst.GetTime();
  }

  IsCharged(): boolean {
    return this.charged;
  }

  IsCharging(): boolean {
    return !this.charged && this.cooldown_deadline !== undefined;
  }

  OnSave(): CooldownSaveState {
    return {
      ...(this.charged ? { charged: true } : {}),
      ...(this.cooldown_deadline === undefined
        ? {}
        : { time_to_charge: Math.max(0, this.cooldown_deadline - this.inst.GetTime()) }),
    };
  }

  OnLoad(data?: CooldownSaveState): void {
    if (data?.charged) {
      this.doneCharging();
    } else if (data?.time_to_charge !== undefined) {
      this.StartCharging(data.time_to_charge);
    }
  }

  private doneCharging(): void {
    if (this.task !== undefined) {
      this.task.Cancel();
      this.task = undefined;
    }
    this.charged = true;
    this.cooldown_deadline = undefined;
    this.onchargedfn?.(this.inst);
  }
}
