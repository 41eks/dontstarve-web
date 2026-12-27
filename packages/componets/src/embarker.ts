import type { UpdatingComponent } from '../../prefab/src/update';

/** The platform an embarker hops onto: its inst's validity and walkableplatform:GetEmbarkPosition. */
export interface Embarkable {
  isValid(): boolean;
  readonly components: {
    readonly walkableplatform?: {
      GetEmbarkPosition(
        embarker_x: number,
        embarker_z: number,
        unitScale: number,
        embarker_min_dist?: number,
      ): { x: number; z: number };
    };
  };
}

/** The locomotor calls embarker.lua makes on its inst. */
export interface EmbarkerLocomotor {
  GetHopDistance(speed_mult?: number): number;
  GetSpeedMultiplier(): number;
  FinishHopping(): void;
}

/** What embarker.lua reaches on its inst. Positions are world units; speeds DST units per second. */
export interface EmbarkerInst {
  /** Transform:GetWorldPosition. */
  getPosition(): { readonly x: number; readonly z: number };
  /** inst:ForceFacePoint(x, 0, z), and Transform:SetRotation(inst:GetAngleToPoint(x, 0, z)). */
  ForceFacePoint(point: { readonly x: number; readonly y: number; readonly z: number }): void;
  PushEvent(name: 'start_embark_movement' | 'done_embark_movement'): void;
  /** Physics:SetMotorVel(speed, 0, 0) along the facing; undefined is Physics:Stop. */
  motorSpeed?: number;
  /** Transform:SetPosition. */
  setPosition(x: number, y: number, z: number): void;
  /** Physics:Teleport after the transform moved. */
  readonly physics: { Teleport(): void };
  readonly locomotor?: EmbarkerLocomotor;
  /** EntityScript:StartUpdatingComponent / StopUpdatingComponent. */
  StartUpdatingComponent(cmp: UpdatingComponent): void;
  StopUpdatingComponent(cmp: UpdatingComponent): void;
}

/**
 * components/embarker.lua: moves its inst across the gap of a platform hop, onto an embarkable platform's rim or to a
 * disembark point, then lands it. `unitScale` converts DST units to world units. SetDisembarkActionPos (the
 * disembark action) is not ported.
 */
export class Embarker implements UpdatingComponent {
  embarkable?: Embarkable;
  /** CommonHandlers.OnHop: a swimmer with it hops through hop_antic. hound.lua and warglet.lua set it; embarker.lua never does. */
  antic?: boolean;
  embark_speed = 10;
  embarker_min_dist?: number;
  last_embark_x?: number;
  last_embark_z?: number;
  disembark_x?: number;
  disembark_z?: number;
  private max_hop_dist_sq?: number;
  private hop_start_pt?: { readonly x: number; readonly z: number };
  private readonly inst: EmbarkerInst;
  private readonly unitScale: number;

  constructor(inst: EmbarkerInst, unitScale: number) {
    this.inst = inst;
    this.unitScale = unitScale;
  }

  UpdateEmbarkingPos(dt: number): void {
    const { x: embark_x, z: embark_z } = this.GetEmbarkPosition();
    this.last_embark_x = embark_x;
    this.last_embark_z = embark_z;

    const { x: my_x, z: my_z } = this.inst.getPosition();
    const reaming_dist = Math.hypot(embark_x - my_x, embark_z - my_z);
    const frame_travel_dist = this.embark_speed * this.unitScale * dt;

    if (reaming_dist <= frame_travel_dist) {
      this.Teleport(embark_x, embark_z);
      this.inst.PushEvent('done_embark_movement');
    } else {
      const start = this.hop_start_pt!;
      const dist_traveled_sq = (start.x - my_x) ** 2 + (start.z - my_z) ** 2;
      if (dist_traveled_sq > this.max_hop_dist_sq! * this.unitScale ** 2) {
        this.Cancel();
        this.inst.PushEvent('done_embark_movement');
      } else {
        // seek to the embark point
        this.inst.ForceFacePoint({ x: embark_x, y: 0, z: embark_z });
        this.inst.motorSpeed = this.embark_speed;
      }
    }
  }

  SetEmbarkable(embarkable: Embarkable): void {
    this.embarkable = embarkable;
    const { x, z } = this.GetEmbarkPosition();
    this.last_embark_x = x;
    this.last_embark_z = z;
    this.inst.ForceFacePoint({ x, y: 0, z });

    this.disembark_x = undefined;
    this.disembark_z = undefined;
  }

  SetDisembarkPos(pos_x: number, pos_z: number): void {
    this.disembark_x = pos_x;
    this.disembark_z = pos_z;

    this.inst.ForceFacePoint({ x: pos_x, y: 0, z: pos_z });

    this.embarkable = undefined;
    this.last_embark_x = undefined;
    this.last_embark_z = undefined;
  }

  StartMoving(): void {
    if (this.max_hop_dist_sq === undefined) {
      this.inst.motorSpeed = undefined;
      this.inst.StartUpdatingComponent(this);

      const locomotor = this.inst.locomotor!;
      const max_hop_dist = locomotor.GetHopDistance(locomotor.GetSpeedMultiplier()) * 1.5;
      this.max_hop_dist_sq = max_hop_dist * max_hop_dist;
      const { x, z } = this.inst.getPosition();
      this.hop_start_pt = { x, z };

      this.inst.PushEvent('start_embark_movement');
    }
  }

  OnUpdate(dt: number): void {
    this.UpdateEmbarkingPos(dt);
  }

  HasDestination(): boolean {
    return (this.embarkable !== undefined && this.embarkable.isValid()) || this.disembark_x !== undefined;
  }

  GetEmbarkPosition(): { x: number; z: number } {
    const embarkable = this.embarkable;
    if (embarkable !== undefined && embarkable.isValid()) {
      const { x: my_x, z: my_z } = this.inst.getPosition();
      return embarkable.components.walkableplatform!.GetEmbarkPosition(
        my_x,
        my_z,
        this.unitScale,
        this.embarker_min_dist,
      );
    }
    let x = this.disembark_x ?? this.last_embark_x;
    let z = this.disembark_z ?? this.last_embark_z;
    if (x === undefined || z === undefined) {
      ({ x, z } = this.inst.getPosition());
    }
    return { x, z };
  }

  Embark(): void {
    this.inst.motorSpeed = undefined;
    const { x: embark_x, z: embark_z } = this.GetEmbarkPosition();
    this.Teleport(embark_x, embark_z);
    this.Reset();
  }

  Cancel(): void {
    this.inst.motorSpeed = undefined;
    this.Reset();
  }

  /** Physics:TeleportRespectingInterpolation(x, 0, z) / Transform:SetPosition(x, 0, z). */
  private Teleport(x: number, z: number): void {
    this.inst.setPosition(x, 0, z);
    this.inst.physics.Teleport();
  }

  /** The shared tail of Embark and Cancel: clear the hop, StopUpdatingComponent, locomotor:FinishHopping. */
  private Reset(): void {
    this.embarkable = undefined;
    this.disembark_x = undefined;
    this.disembark_z = undefined;
    this.last_embark_x = undefined;
    this.last_embark_z = undefined;
    this.max_hop_dist_sq = undefined;
    this.hop_start_pt = undefined;
    this.inst.StopUpdatingComponent(this);
    this.inst.locomotor?.FinishHopping();
  }
}
