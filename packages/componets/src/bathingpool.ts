export interface BathingPoolInst {
  getPhysicsRadius(): number;
}

/**
 * components/bathingpool.lua's configuration. Occupants are not ported: ACTIONS.SOAKIN calls EnterPool, which moves the
 * doer into SGwilson's soakin states (ms_enterbathingpool / ms_leavebathingpool).
 */
export class BathingPool {
  private readonly inst: BathingPoolInst;
  private radius?: number;

  constructor(inst: BathingPoolInst) {
    this.inst = inst;
  }

  /** In world units. */
  SetRadius(radius: number): void {
    this.radius = radius;
  }

  GetRadius(): number {
    return this.radius ?? this.inst.getPhysicsRadius();
  }
}
