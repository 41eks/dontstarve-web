import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { PlatformEntity } from '../../prefab/src/walkablePlatformMap';
import type { BoatPhysics } from './boatphysics';

/** tuning.lua TUNING.BOAT.MAST.BASIC, which the Mast constructor starts from. */
export const MAST_BASIC = { MAX_VELOCITY: 2.5, SAIL_FORCE: 0.6, RUDDER_TURN_DRAG: 0.23 } as const;
/** tuning.lua TUNING.BOAT.MAST.MALBATROSS. */
export const MAST_MALBATROSS = { MAX_VELOCITY: 4, SAIL_FORCE: 1.3, RUDDER_TURN_DRAG: 0.23 } as const;

export type MastInst = PrefabInstance;
type MastBoat = PlatformEntity & { readonly components: { readonly boatphysics?: BoatPhysics } };

/**
 * components/mast.lua: the sail state, its tags and the clips SailFurled / SailUnfurled play, and the boat the mast
 * stands on, which its sail drives. Not ported: the rudder SetRudder spawns, OnRemoveEntity's sink fx, sail furling
 * (AddSailFurler, RemoveSailFurler, GetCurrentFurlUnits, UnfurlSail, OnUpdate), so no action opens a sail yet,
 * SetSailForce, GetFurled0to1 and the SoundEmitter.
 */
export class Mast {
  private readonly inst: MastInst;
  private sailRaised = false;
  inverted = false;
  sail_force: number = MAST_BASIC.SAIL_FORCE;
  has_speed = false;
  max_velocity: number = MAST_BASIC.MAX_VELOCITY;
  rudder_turn_drag: number = MAST_BASIC.RUDDER_TURN_DRAG;
  readonly furlunits_max = 4.5;
  furlunits = this.furlunits_max;
  autounfurlunits = 8;
  /** mast.sink_fx: the prefab OnRemoveEntity spawns on a boat; nothing spawns it here. */
  sink_fx?: string;
  /** mast.is_sail_transitioning: nil until a furler or UnfurlSail starts a transition, which is not ported. */
  is_sail_transitioning?: true;
  boat?: MastBoat;
  private boatListeners: (() => void)[] = [];

  constructor(inst: MastInst) {
    this.inst = inst;
    this.is_sail_raised = false;
    // Lua 41-44
    inst.DoTaskInTime(0, () => this.SetBoat(inst.GetCurrentPlatform()));
  }

  OnRemoveEntity(): void {
    // Not ported (Lua 60-71): the sink_fx or collapse_small it leaves.
    // Lua 73
    this.SetBoat(undefined);
  }

  /** is_sail_raised, with on_is_sail_raised's sailraised / saillowered tags. */
  get is_sail_raised(): boolean {
    return this.sailRaised;
  }
  set is_sail_raised(value: boolean) {
    this.sailRaised = value;
    this.inst.removeTag(value ? 'saillowered' : 'sailraised');
    this.inst.addTag(value ? 'sailraised' : 'saillowered');
  }

  SetReveseDeploy(set: boolean): void {
    this.furlunits = set ? 0 : this.furlunits;
    this.is_sail_raised = set;
    this.inverted = set;
  }

  /** The share of the sail that catches the wind. */
  private OpenSail(): number {
    // Lua 87, 96
    if (this.inverted && (!this.is_sail_raised || this.is_sail_transitioning)) {
      return this.furlunits / this.furlunits_max;
    }
    // Lua 89, 98
    if (!this.inverted && this.is_sail_raised) {
      return 1 - this.furlunits / this.furlunits_max;
    }
    return 0;
  }

  CalcSailForce(): number {
    // Lua 86-93
    return this.sail_force * this.OpenSail();
  }

  CalcMaxVelocity(): number {
    // Lua 95-102
    return this.max_velocity * this.OpenSail();
  }

  SetBoat(boat: MastBoat | undefined): void {
    // Lua 109
    if (boat === this.boat) {
      return;
    }
    // Lua 111-115
    this.boat?.components.boatphysics?.RemoveMast(this);
    for (const stop of this.boatListeners.splice(0)) {
      stop();
    }
    // Lua 117
    this.boat = boat;
    // Lua 119-127
    if (boat !== undefined) {
      this.inst.setRotation(boat.rotation);
      boat.components.boatphysics?.AddMast(this);
      this.boatListeners.push(
        this.inst.ListenForEvent('onremove', () => this.OnBoatRemoved(), boat),
        this.inst.ListenForEvent('death', () => this.OnDeath(), boat),
      );
      this.inst.removeTag('rotatableobject');
    } else {
      this.inst.addTag('rotatableobject');
    }
  }

  private OnBoatRemoved(): void {
    // Lua 36
    this.boat = undefined;
  }

  /** self.OnBoatDeath: the boat breaks. */
  private OnDeath(): void {
    // Lua 142-146. boat_death picks the unported sink fx, and the mast has no boat_movement sound to kill.
    if (this.inst.isValid()) {
      this.SetBoat(undefined);
    }
  }

  /** Mast:SailFurled: the sail is raised. Its sail top sound and the furlers it releases are not ported. */
  SailFurled(): void {
    this.furlunits = this.furlunits_max;
    this.is_sail_transitioning = undefined;
    this.inst.removeTag('sail_transitioning');
    if (!this.is_sail_raised) {
      return;
    }
    this.is_sail_raised = false;
    this.inst.AnimState.PlayAnimation('knot_tie', false);
    if (this.inverted) {
      this.inst.AnimState.PushAnimation('open_loop', true);
    } else {
      this.inst.AnimState.PushAnimation('closed', false);
    }
  }

  /** Mast:SailUnfurled: the sail is lowered. */
  SailUnfurled(): void {
    this.furlunits = 0;
    this.is_sail_transitioning = undefined;
    this.inst.removeTag('sail_transitioning');
    this.is_sail_raised = true;
    if (this.inverted) {
      this.inst.AnimState.PlayAnimation('closed', false);
    } else {
      this.inst.AnimState.PlayAnimation('open_loop', true);
    }
  }
  /** Instantly closes the sail to the "inactive state". */
  CloseSail(): void {
    // Lua 218-222
    if (this.inverted) {
      this.SailUnfurled();
    } else {
      this.SailFurled();
    }
  }

  SetRudderDirection(rudder_direction_x: number, rudder_direction_z: number): void {
    // Lua 230-231
    const { x, z } = this.inst.getPosition();
    this.inst.ForceFacePoint(rudder_direction_x + x, 0, rudder_direction_z + z);
  }
}
