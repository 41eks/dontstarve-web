import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';

/** boatdrifter.lua BOAT_PHYSICS_SLEEP_DELAY, in seconds. */
const BOAT_PHYSICS_SLEEP_DELAY = 1;

/** The boat, with boat.lua's StartBoatPhysics and StopBoatPhysics. */
export type BoatDrifterInst = PrefabInstance & { StartBoatPhysics(): void; StopBoatPhysics(): void };

/**
 * components/boatdrifter.lua: a boat out of range keeps its physics while it moves and for a second after it stops. Not
 * ported: IsDrifting with OnStartDrifting and OnStopDrifting, which walkableplatform's CommitPlayersOnPlatform drives, and the
 * PhysicsWaker wake tests a drifting boat runs.
 */
export class BoatDrifter {
  private readonly inst: BoatDrifterInst;
  private is_moving = false;
  private stop_boat_physics_task?: EntityTask;

  constructor(inst: BoatDrifterInst) {
    this.inst = inst;
  }

  OnRemoveEntity(): void {
    // Not ported (Lua 11): self:StopWakeTests().
    // Lua 12-15
    this.stop_boat_physics_task?.Cancel();
    this.stop_boat_physics_task = undefined;
  }

  IsMoving(): boolean {
    // Lua 21
    return this.is_moving;
  }

  StartBoatPhysics(): void {
    // Lua 29
    if (this.stop_boat_physics_task) {
      // Lua 30-31
      this.stop_boat_physics_task.Cancel();
      this.stop_boat_physics_task = undefined;
    } else {
      // Lua 33
      this.inst.StartBoatPhysics();
    }
  }

  StopBoatPhysics(): void {
    // Lua 38-40. As in the source, a finished task stays: the next start only clears it, and the one after that, when
    // the boat moves, keeps the physics on again.
    this.stop_boat_physics_task ??= this.inst.DoTaskInTime(BOAT_PHYSICS_SLEEP_DELAY, () => this.inst.StopBoatPhysics());
  }

  OnStopMoving(): void {
    // Lua 64
    this.is_moving = false;
    // Lua 65-67
    if (this.inst.IsAsleep()) {
      this.StopBoatPhysics();
    }
    // Not ported (Lua 68): self:StopWakeTests().
  }

  OnStartMoving(): void {
    // Lua 72
    this.is_moving = true;
    // Not ported (Lua 73-75): StartWakeTests while it drifts.
    // Lua 76
    this.StartBoatPhysics();
  }

  OnEntitySleep(): void {
    // Lua 80-82
    if (!this.IsMoving()) {
      this.StopBoatPhysics();
    }
  }

  OnEntityWake(): void {
    // Lua 86
    this.StartBoatPhysics();
  }
}
