import type { LuaFn } from './luaFn';
import { Vector3 } from 'three';

export interface CameraDepth {
  readonly position: Vector3;
  readonly down: Vector3;
}

export interface DistanceFadeSource {
  GetOpacity(camera: CameraDepth, dt: number): number;
}

interface DistanceFadeInst {
  getPosition(): Vector3;
  readonly sprite: {
    setDistanceFade(fade: DistanceFadeSource | undefined): void;
  };
}

export class DistanceFade<Inst extends DistanceFadeInst = DistanceFadeInst> {
  private range = 25;
  private fadeDistance = 15;
  private extra?: LuaFn<[inst: Inst, dt: number], number>;
  private readonly offset = new Vector3();

  private readonly inst: Inst;
  constructor(inst: Inst) {
    this.inst = inst;
  }

  Setup(range: number, fadeDistance: number): void {
    this.range = range;
    this.fadeDistance = fadeDistance;
    this.inst.sprite.setDistanceFade(this);
  }

  SetExtraFn(fn: LuaFn<[inst: Inst, dt: number], number>): void {
    this.extra = fn;
  }

  GetOpacity(camera: CameraDepth, dt: number): number {
    const depth = this.offset.subVectors(this.inst.getPosition(), camera.position).dot(camera.down);
    const extra = this.extra?.(this.inst, dt) ?? 1;
    if (depth <= this.range) {
      return extra;
    }
    const fade =
      this.fadeDistance > 0 ? (1.7 * Math.min(depth - this.range, this.fadeDistance)) / this.fadeDistance : 1;
    return Math.max(0, (1 - fade) * extra);
  }

  OnRemoveFromEntity(): void {
    this.inst.sprite.setDistanceFade(undefined);
  }
}
