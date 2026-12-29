import { dstUnitsToWorld } from '../../animation/src/units';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { DoDeltaMoistureToEntity } from './componentutil';
import { TheSim } from '../../prefab/src/TheSim';

/** What Row reaches on the doer's platform. */
type RowedPlatform = PrefabInstance & {
  readonly components: { readonly boatphysics?: import('./boatphysics').BoatPhysics };
};

/** The rower, whose followers hear of a failed stroke. */
export type OarDoer = PrefabInstance & {
  readonly components: { readonly leader?: { readonly followers: Iterable<PrefabInstance> } };
};

/** components/oar.lua. Not ported: a client controller's stroke away from the boat's centre, and expertsailor. */
export class Oar {
  force: number;
  max_velocity: number;
  private fail_idx = 0;
  private readonly fail_string_count = 3;
  private readonly fail_wetness = 9;

  constructor(_inst: object, force: number, maxVelocity: number) {
    this.force = force;
    this.max_velocity = maxVelocity;
  }

  /** A stroke by `doer` towards `pos`, in world units. */
  Row(doer: OarDoer, pos: { readonly x: number; readonly z: number }): void {
    // Lua 12-16
    const platform = doer.GetCurrentPlatform() as RowedPlatform | undefined;
    const boat_physics = platform?.isValid() ? platform.components.boatphysics : undefined;
    if (!platform || !boat_physics) {
      return;
    }
    // Lua 18-19. A stroke at the rower's own position has no direction.
    const { x, z } = doer.getPosition();
    const length = Math.hypot(pos.x - x, pos.z - z) || 1;
    const row_dir_x = (pos.x - x) / length;
    const row_dir_z = (pos.z - z) / length;
    // Lua 29
    boat_physics.ApplyRowForce(row_dir_x, row_dir_z, this.force, this.max_velocity);
    // Lua 31-32
    doer.PushEvent('rowing');
    platform.PushEvent('rowed', doer);
  }

  /** A stroke out of time: who stands near gets wet. Returns the reason the rower announces. */
  RowFail(doer: OarDoer): string {
    // Lua 36
    this.fail_idx = (this.fail_idx + 1) % this.fail_string_count;
    // Lua 38-43
    const { x, y, z } = doer.getPosition();
    for (const v of TheSim.FindEntities(x, y, z, dstUnitsToWorld(2))) {
      DoDeltaMoistureToEntity(v, this.fail_wetness);
    }
    // Lua 44-48
    for (const k of doer.components.leader?.followers ?? []) {
      k.PushEvent('leader_failed_row');
    }
    // Lua 50
    return `BAD_TIMING${this.fail_idx}`;
  }
}
