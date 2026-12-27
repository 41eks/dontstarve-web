import { Vector3 } from 'three';
import { GetTime } from './gameTimeScheduler';

interface Positioned {
  getPosition(): Vector3;
}

/** The source samples movement when the caller asks whether the entity is stuck. */
export class StuckDetection {
  private readonly lastPosition = new Vector3();
  private startedAt?: number;
  private timeToStuck = 2;
  private readonly movementThresholdSquared: number;

  private readonly inst: Positioned;
  constructor(inst: Positioned, unitsPerMeter = 1) {
    this.inst = inst;
    this.movementThresholdSquared = (0.05 * unitsPerMeter) ** 2;
  }

  SetTimeToStuck(seconds: number): void {
    this.timeToStuck = seconds;
  }

  IsStuck(): boolean {
    const position = this.inst.getPosition();
    const moved = this.lastPosition.distanceToSquared(position) > this.movementThresholdSquared;
    this.lastPosition.copy(position);
    if (this.startedAt === undefined || moved) {
      this.startedAt = GetTime();
      return false;
    }
    return this.GetRemainingTime() < 0;
  }

  GetRemainingTime(): number {
    return this.startedAt === undefined ? -1 : this.startedAt + this.timeToStuck - GetTime();
  }

  Reset(): void {
    if (this.startedAt !== undefined) {
      this.lastPosition.copy(this.inst.getPosition());
      this.startedAt = GetTime();
    }
  }
}
