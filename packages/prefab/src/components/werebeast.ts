import { GetTaskRemaining, type PrefabInstance, type EntityTask } from '../prefabInstance';
// components/werebeast.lua 10-14, 87-162. World change scheduling is separate from the revert task.
export class WereBeast<I extends PrefabInstance> {
  private _task?: EntityTask;
  private full = false;
  private _reverttask?: EntityTask;
  private triggeramount = 0;
  private triggerlimit?: number;
  private onsetwerefn?: (inst: I) => void;
  private onsetnormalfn?: (inst: I) => void;
  private readonly inst: I;
  private readonly weretime: number;
  constructor(inst: I, weretime: number) {
    this.inst = inst;
    this.weretime = weretime;
  }
  // Lua 16-39. A repeated full moon can extend an existing reversion deadline.
  OnIsFullmoon(isfullmoon: boolean, remaining: () => number) {
    this.full = isfullmoon;
    this._task?.Cancel();
    this._task = undefined;
    if (isfullmoon === this.IsInWereState()) {
      if (isfullmoon) {
        const time = remaining() + Math.max(0, 1 + 4 * (Math.random() - 0.5));
        if (time > GetTaskRemaining(this._reverttask, this.inst.GetTime())) {
          this._reverttask?.Cancel();
          this._reverttask = this.inst.DoTaskInTime(time, () => OnRevert(this.inst, this));
        }
      }
    } else if (!this.inst.inlimbo) {
      this._task = this.inst.DoTaskInTime(Math.max(0, 1 + 4 * (Math.random() - 0.5)), () => {
        this._task = undefined;
        if (isfullmoon) {
          this.SetWere(Math.max(this.weretime, remaining() + Math.max(0, 1 + 4 * (Math.random() - 0.5))));
        } else {
          this.SetNormal();
        }
      });
    }
  }
  SetOnWereFn(fn: (inst: I) => void) {
    this.onsetwerefn = fn;
  }
  SetOnNormalFn(fn: (inst: I) => void) {
    this.onsetnormalfn = fn;
  }
  ResetTriggers() {
    this.triggeramount = 0;
  }
  SetTriggerLimit(limit: number) {
    this.triggerlimit = limit;
    this.ResetTriggers();
  }
  TriggerDelta(amount: number) {
    if (this.triggerlimit !== undefined) {
      this.triggeramount = Math.max(0, this.triggeramount + amount);
      if (this.triggeramount >= this.triggerlimit) {
        this.SetWere();
      }
    }
  }
  IsInWereState() {
    return this._reverttask !== undefined;
  }
  SetWere(time = this.weretime) {
    this._task?.Cancel();
    this._task = undefined;
    this.onsetwerefn?.(this.inst);
    this.inst.PushEvent('transformwere');
    this.ResetTriggers();
    this._reverttask?.Cancel();
    this._reverttask = this.inst.DoTaskInTime(time, () => OnRevert(this.inst, this));
  }
  SetNormal() {
    this._task?.Cancel();
    this._task = undefined;
    this.onsetnormalfn?.(this.inst);
    this.inst.PushEvent('transformnormal');
    this.ResetTriggers();
    this._reverttask?.Cancel();
    this._reverttask = undefined;
  }
  OnSave() {
    if (this._task) {
      return this.full ? { time: Math.floor(this.weretime) } : undefined;
    }
    const time = Math.floor(GetTaskRemaining(this._reverttask, this.inst.GetTime()));
    return time > 0 ? { time } : undefined;
  }
  OnLoad(data: { time: number }) {
    this.SetWere(Math.max(0, data.time));
  }
}
function OnRevert<I extends PrefabInstance>(inst: I, self: WereBeast<I>) {
  if (self.IsInWereState() && !inst.sg?.hasStateTag('transform')) {
    self.SetNormal();
  }
}
