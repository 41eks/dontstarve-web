/** boatring.lua OnSave. */
export interface BoatRingSaveData {
  rotationdirection: number;
}

/** components/boatringdata.lua: the ring's radius and segment count, and whether it is rotating. */
export class BoatRingData {
  radius = 4;
  segments = 8;
  private isrotating = false;

  constructor(_inst: object) {}

  GetRadius(): number {
    return this.radius;
  }
  SetRadius(radius: number): void {
    this.radius = radius;
  }
  GetNumSegments(): number {
    return this.segments;
  }
  SetNumSegments(segments: number): void {
    this.segments = segments;
  }
  IsRotating(): boolean {
    return this.isrotating;
  }
  SetIsRotating(isrotating: boolean): void {
    this.isrotating = isrotating;
  }
}

export interface BoatRingInst {
  readonly components: { readonly boatringdata?: BoatRingData };
  ListenForEvent(event: 'death', fn: () => void): void;
  readonly SoundEmitter: { KillSound(name: string): void };
}

/**
 * components/boatring.lua: the rotation direction it saves and the bumpers OnLoadPostPass collects. Not ported: the
 * rotators (boat_rotator), GetBumperAtPoint and OnUpdate's turning, which only a rotator or a saved non-zero direction
 * starts; a saved direction is kept and saved again.
 */
export class BoatRing<Bumper = unknown> {
  private readonly inst: BoatRingInst;
  rotationdirection = 0;
  rotate_speed = 0.5;
  max_rotate_speed = 2;
  readonly boatbumpers: Bumper[] = [];

  constructor(inst: BoatRingInst) {
    if (!inst.components.boatringdata) {
      throw new Error('missing boatringdata component');
    }
    this.inst = inst;
    inst.ListenForEvent('death', () => this.OnDeath());
  }

  private get data(): BoatRingData {
    const data = this.inst.components.boatringdata;
    if (!data) {
      throw new Error('missing boatringdata component');
    }
    return data;
  }

  GetRadius(): number {
    return this.data.GetRadius();
  }
  GetNumSegments(): number {
    return this.data.GetNumSegments();
  }
  SetRotationDirection(dir: number): void {
    this.rotationdirection = dir;
    this.data.SetIsRotating(dir !== 0);
  }
  GetRotationDirection(): number {
    return this.rotationdirection;
  }
  AddBumper(bumper: Bumper): void {
    this.boatbumpers.push(bumper);
  }
  RemoveBumper(bumper: Bumper): void {
    const index = this.boatbumpers.indexOf(bumper);
    if (index >= 0) {
      this.boatbumpers.splice(index, 1);
    }
  }
  OnDeath(): void {
    this.inst.SoundEmitter.KillSound('boat_movement');
  }
  OnSave(): BoatRingSaveData {
    return { rotationdirection: this.rotationdirection };
  }
  OnLoad(data: Partial<BoatRingSaveData> | undefined): void {
    if (data !== undefined) {
      this.SetRotationDirection(data.rotationdirection ?? 0);
    }
  }
}
