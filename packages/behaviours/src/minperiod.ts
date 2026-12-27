import { BehaviourNode, FAILED, READY, SUCCESS } from './behaviourtree';

/**
 * behaviours/minperiod.lua: its child runs again only `minperiod` seconds after its last success. Without `immediate`
 * the first run waits as long.
 */
export class MinPeriod extends BehaviourNode {
  readonly inst: { getTime(): number };
  readonly minperiod: number;
  lastsuccesstime?: number;

  // Lua 1-9
  constructor(inst: { getTime(): number }, minperiod: number, immediate: boolean, child: BehaviourNode) {
    super('MinPeriod', [child]);
    this.inst = inst;
    this.minperiod = minperiod;
    if (!immediate) {
      this.lastsuccesstime = inst.getTime();
    }
  }

  // Lua 12-29
  override Visit(): void {
    const child = this.children![0];
    if (this.status === READY && this.lastsuccesstime !== undefined) {
      const time = this.now;
      if (time - this.lastsuccesstime < this.minperiod) {
        this.status = FAILED;
        return;
      }
    }

    child.Visit();
    if (child.status === SUCCESS) {
      this.lastsuccesstime = this.now;
    }

    this.status = child.status;
  }

  // Lua 31-43
  override DBString(): string {
    const time_since_success = this.now - (this.lastsuccesstime ?? 0);
    const period = this.minperiod.toFixed(2);
    if (this.lastsuccesstime === undefined || time_since_success > this.minperiod) {
      return `OK (min period is ${period})`;
    }
    return `Waiting for ${(this.minperiod - time_since_success).toFixed(2)} (min period is ${period})`;
  }
}
