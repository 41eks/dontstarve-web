/** boatphysics.lua OnSave. */
export interface BoatPhysicsSaveData {
  target_rudder_direction_x: number;
  target_rudder_direction_z: number;
  boat_rotation_offset: number;
  velocity_x: number;
  velocity_z: number;
}

/**
 * components/boatphysics.lua: the rudder and velocity it saves and loads. Not ported: OnUpdate's movement, the
 * collision callback, masts, magnets, boat drag and the emergency brake, so a loaded boat keeps its saved velocity
 * without moving.
 */
export class BoatPhysics {
  velocity_x = 0;
  velocity_z = 0;
  target_rudder_direction_x = 1;
  target_rudder_direction_z = 0;
  rudder_direction_x = 1;
  rudder_direction_z = 0;
  boat_rotation_offset = 0;
  halting = false;

  constructor(_inst: object) {}

  /** SetHalting(halt): the emergency brake walkableplatform applies; with no movement it only records the flag. */
  SetHalting(halt: boolean): void {
    this.halting = halt;
  }

  OnSave(): BoatPhysicsSaveData {
    return {
      target_rudder_direction_x: this.target_rudder_direction_x,
      target_rudder_direction_z: this.target_rudder_direction_z,
      boat_rotation_offset: this.boat_rotation_offset,
      velocity_x: this.velocity_x,
      velocity_z: this.velocity_z,
    };
  }

  OnLoad(data: Partial<BoatPhysicsSaveData> | undefined): void {
    if (data === undefined) {
      return;
    }
    this.target_rudder_direction_x = data.target_rudder_direction_x ?? this.target_rudder_direction_x;
    this.rudder_direction_x = data.target_rudder_direction_x ?? this.rudder_direction_x;
    this.target_rudder_direction_z = data.target_rudder_direction_z ?? this.target_rudder_direction_z;
    this.rudder_direction_z = data.target_rudder_direction_z ?? this.rudder_direction_z;
    this.boat_rotation_offset = data.boat_rotation_offset ?? this.boat_rotation_offset;
    this.velocity_x = data.velocity_x ?? this.velocity_x;
    this.velocity_z = data.velocity_z ?? this.velocity_z;
  }
}
