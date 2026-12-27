import type { LocoMotor } from '../../componets/src/locomotor';
import { BehaviourNode, FAILED, READY, RUNNING } from './behaviourtree';

interface StandStillInst {
  readonly components: { locomotor: LocoMotor };
}

/** behaviours/standstill.lua: start when startfn passes and stand while keepfn does; without them, always. */
export class StandStill<Inst extends StandStillInst = StandStillInst> extends BehaviourNode {
  private readonly inst: Inst;
  private readonly startfn?: (inst: Inst) => boolean;
  private readonly keepfn?: (inst: Inst) => boolean;

  constructor(inst: Inst, startfn?: (inst: Inst) => boolean, keepfn?: (inst: Inst) => boolean) {
    super('StandStill');
    this.inst = inst;
    this.startfn = startfn;
    this.keepfn = keepfn;
  }

  override Visit(): void {
    if (this.status === READY) {
      if (!this.startfn || this.startfn(this.inst)) {
        this.status = RUNNING;
        this.inst.components.locomotor.Stop();
      } else {
        this.status = FAILED;
      }
    }
    if (this.status === RUNNING) {
      if (!this.keepfn || this.keepfn(this.inst)) {
        this.inst.components.locomotor.Stop();
      } else {
        this.status = FAILED;
      }
      this.Sleep(0.5);
    }
  }
}
