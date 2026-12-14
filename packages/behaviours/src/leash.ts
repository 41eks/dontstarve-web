import type { Vector3 } from 'three';
import type { LocoMotor } from '../../componets/src/locomotor';
import { BehaviourNode, FAILED, READY, RUNNING, SUCCESS } from './behaviourtree';

interface LeashInst {
  getPosition(): Vector3;
  readonly components: { locomotor: LocoMotor };
}

/** behaviours/leash.lua. Distances already use world units. */
export class Leash extends BehaviourNode {
  private readonly inst: LeashInst;
  private readonly homepos: () => Vector3 | undefined;
  private readonly maxdist: number;
  private readonly returndist: number;
  private readonly running: boolean;
  constructor(
    inst: LeashInst,
    homelocation: () => Vector3 | undefined,
    max_dist: number,
    inner_return_dist: number,
    running = false,
  ) {
    super('Leash');
    this.homepos = homelocation;
    this.maxdist = max_dist;
    this.inst = inst;
    this.returndist = inner_return_dist;
    this.running = running;
  }
  override Visit() {
    // Lua 12-28
    if (!this.GetHomePos()) {
      this.status = FAILED;
    } else if (this.status === READY) {
      if (this.IsInsideLeash()) {
        this.status = FAILED;
      } else {
        this.inst.components.locomotor.Stop();
        this.status = RUNNING;
      }
    } else if (this.status === RUNNING) {
      if (this.IsOutsideReturnDist()) {
        this.inst.components.locomotor.GoToPoint(this.GetHomePos()!, undefined, this.running);
      } else {
        this.status = SUCCESS;
      }
    }
  }
  GetHomePos() {
    return this.homepos();
  }
  GetDistFromHomeSq() {
    const homepos = this.GetHomePos();
    return homepos?.distanceToSquared(this.inst.getPosition());
  }
  IsInsideLeash() {
    return this.GetDistFromHomeSq()! < this.GetMaxDistSq();
  }
  IsOutsideReturnDist() {
    return this.GetDistFromHomeSq()! > this.GetReturnDistSq();
  }
  GetMaxDistSq() {
    return this.maxdist * this.maxdist;
  }
  GetReturnDistSq() {
    return this.returndist * this.returndist;
  }
}
