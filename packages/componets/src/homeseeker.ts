import type { Vector3 } from 'three';

import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { DEFAULT_WALK_SPEED, type LocoMotor } from './locomotor';

export interface Home {
  isValid(): boolean;
  getPosition(): Vector3;
  ListenForEvent(name: string, fn: () => void): () => void;
}
/** The inst that walks home, where GetHomeDirectTravelTime is asked. */
export interface HomeSeekerInst {
  getPosition(): Vector3;
  readonly components: { readonly locomotor?: Pick<LocoMotor, 'GetWalkSpeed'> };
}
/** homeseeker.lua owns the removal listener independently of brains and visuals. */
export class HomeSeeker<T extends Home = Home> {
  home?: T;
  private stop?: () => void;
  private readonly inst?: HomeSeekerInst;
  constructor(inst?: HomeSeekerInst) {
    this.inst = inst;
  }
  SetHome(home?: T): void {
    this.stop?.();
    this.stop = undefined;
    this.home = home;
    if (home) {
      this.stop = home.ListenForEvent('onremove', () => this.SetHome());
    }
  }
  HasHome(): boolean {
    return this.home?.isValid() ?? false;
  }
  // Lua 22-24
  GetHome(): T | undefined {
    return this.home;
  }
  GetHomePos(): Vector3 | undefined {
    return this.home?.getPosition();
  }
  /** Lua 57-70: the seconds the straight way home takes, at a player's walking speed or the inst's if faster. */
  GetHomeDirectTravelTime(): number | undefined {
    const { inst, home } = this;
    if (home === undefined || inst === undefined) {
      return undefined;
    }
    const dist = inst.getPosition().distanceTo(home.getPosition());
    const speed = Math.max(dstUnitsToWorld(DEFAULT_WALK_SPEED), inst.components.locomotor?.GetWalkSpeed() ?? 0);
    return dist / speed;
  }
  dispose(): void {
    this.SetHome();
  }
}
