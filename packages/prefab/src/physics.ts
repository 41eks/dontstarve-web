import * as THREE from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { LootLaunch } from '../../componets/src/inventoryphysics';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/**
 * physics.lua's launch helpers: TryTeleportToLaunchPos, Launch, Launch2 and LaunchAt. Only an inventory item's body
 * (inventoryphysics) flies in this port, so `inst.Physics` is that body, and for any other inst `inst.Physics ~= nil`
 * is false and the call does nothing. Lua positions are the scene's ground positions; Lua lengths, heights and speeds
 * are DST units, which the body scales.
 */

const DEGREES = Math.PI / 180;
const TWOPI = 2 * Math.PI;

/** The inst a launch moves: an inventory item with its body, and the world it reads TheWorld from. */
export interface LaunchedInst {
  readonly isRemoved: boolean;
  readonly inlimbo?: boolean;
  getPosition(): ReadonlyVector3;
  setPosition(x: number, y: number, z: number): void;
  readonly components: { readonly inventoryphysics?: { Launch(launch: LootLaunch): void } };
  readonly worldServices?: Partial<Pick<PrefabWorldContext, 'map' | 'isCave' | 'TheCamera'>>;
}

/** The launcher, whose Transform the launch starts from. A launcher without a position is `nil`. */
export interface Launcher {
  getPosition?(): { readonly x: number; readonly z: number };
}

/** LaunchAt's target, whose angle to the launcher it reads. A target without a position is `nil`. */
export type LaunchTarget = Launcher;

/**
 * EntityScript:GetAngleToPoint(x, y, z) in degrees, from the target's position. At the target's own position it is its
 * rotation, which a target known only by its position does not have, so that case gives 0.
 */
function GetAngleToPoint(target: { readonly x: number; readonly z: number }, x: number, z: number): number {
  return Math.atan2(target.z - z, x - target.x) / DEGREES;
}

/**
 * inst.Physics as the launches use it. Teleport puts the body at a ground point and keeps its height, from which SetVel
 * starts the flight; a flight that Teleport did not move starts from the ground where the body is.
 */
class LaunchPhysics {
  private readonly inst: LaunchedInst;
  private readonly body: { Launch(launch: LootLaunch): void };
  private height = 0;

  constructor(inst: LaunchedInst, body: { Launch(launch: LootLaunch): void }) {
    this.inst = inst;
    this.body = body;
  }

  /** Physics:IsActive: the body is in the world, not removed or taken into an inventory. */
  IsActive(): boolean {
    return !this.inst.isRemoved && !this.inst.inlimbo;
  }

  /** Physics:Teleport(x, y, z): `x` and `z` in scene units, `y` the height in DST units. */
  Teleport(x: number, y: number, z: number): void {
    this.inst.setPosition(x, 0, z);
    this.height = y;
  }

  /** Physics:SetVel in DST units per second. */
  SetVel(vx: number, vy: number, vz: number): void {
    this.body.Launch({
      angle: Math.atan2(vz, vx),
      height: this.height,
      speed: { min: Math.hypot(vx, vz), range: 0 },
      ySpeed: { min: vy, range: 0 },
    });
    this.height = 0;
  }
}

const physicsBodies = new WeakMap<LaunchedInst, LaunchPhysics>();

/** inst.Physics: undefined for an inst without an inventory item's body. */
export function Physics(inst: LaunchedInst): LaunchPhysics | undefined {
  const body = inst.components.inventoryphysics;
  if (!body) {
    return undefined;
  }
  let physics = physicsBodies.get(inst);
  if (!physics) {
    physics = new LaunchPhysics(inst, body);
    physicsBodies.set(inst, physics);
  }
  return physics;
}

/** physics.lua TryTeleportToLaunchPos: `x` and `z` in scene units, `y` the height in DST units. */
export function TryTeleportToLaunchPos(inst: LaunchedInst, x: number, y: number, z: number): boolean {
  //Don't do the teleport if it would push us out into void in caves
  // Lua 57: TheWorld.has_ocean is the forest's, which is not a cave; a world that does not say counts as the forest.
  if (inst.worldServices?.isCave !== true || inst.worldServices.map?.isLandTileAtPoint(new THREE.Vector3(x, 0, z))) {
    // Lua 58
    Physics(inst)?.Teleport(x, y, z);
    // Lua 59
    return true;
  }
  // Lua 61
  return false;
}

/** physics.lua Launch: thrown away from `launcher` at `basespeed` (default 5) plus up to 2. */
export function Launch(inst: LaunchedInst | undefined, launcher: Launcher | undefined, basespeed?: number): void {
  const physics = inst && Physics(inst);
  const launcherPosition = launcher?.getPosition?.();
  // Lua 65
  if (inst !== undefined && physics !== undefined && physics.IsActive() && launcherPosition !== undefined) {
    // Lua 66-68
    const { x, z } = inst.getPosition();
    const { x: x1, z: z1 } = launcherPosition;
    const vx = x - x1,
      vz = z - z1;
    // Lua 69
    let spd = Math.sqrt(vx * vx + vz * vz);
    // Lua 70-73
    const angle =
      spd > 0 ? Math.atan2(vz / spd, vx / spd) + (Math.random() * 20 - 10) * DEGREES : Math.random() * TWOPI;
    // Lua 74
    spd = (basespeed ?? 5) + Math.random() * 2;
    // Lua 75
    physics.Teleport(x, 0.1, z);
    // Lua 76
    physics.SetVel(Math.cos(angle) * spd, 10, Math.sin(angle) * spd);
  }
}

/**
 * physics.lua Launch2: thrown from `startradius` (DST units) around `launcher`, away from it or along `force_angle`
 * (degrees). Returns the angle in radians, or 0 when nothing was launched.
 */
export function Launch2(
  inst: LaunchedInst | undefined,
  launcher: Launcher | undefined,
  basespeed: number,
  speedmult: number,
  startheight: number,
  startradius: number,
  vertical_speed?: number,
  force_angle?: number,
): number {
  const physics = inst && Physics(inst);
  const launcherPosition = launcher?.getPosition?.();
  // Lua 81
  if (inst !== undefined && physics !== undefined && physics.IsActive() && launcherPosition !== undefined) {
    // Lua 82
    const { x, z } = launcherPosition;
    // Lua 83
    let angle = force_angle !== undefined ? force_angle * DEGREES : undefined;
    // Lua 84
    if (angle === undefined) {
      // Lua 85-87
      const { x: x1, z: z1 } = inst.getPosition();
      const dx = x1 - x,
        dz = z1 - z;
      const dsq = dx * dx + dz * dz;
      // Lua 88
      if (dsq > 0) {
        // Lua 89
        const dist = Math.sqrt(dsq);
        // Lua 90
        angle = Math.atan2(dz / dist, dx / dist) + (Math.random() * 20 - 10) * DEGREES;
      } else {
        // Lua 92
        angle = TWOPI * Math.random();
      }
    }
    // Lua 95
    const sina = Math.sin(angle),
      cosa = Math.cos(angle);
    // Lua 96
    const speed = basespeed + Math.random() * speedmult;
    // Lua 97
    const verticalSpeed = vertical_speed ?? speed * 5 + Math.random() * 2;
    // Lua 98
    // Units: startradius
    const radius = dstUnitsToWorld(startradius);
    TryTeleportToLaunchPos(inst, x + radius * cosa, startheight, z + radius * sina);
    // Lua 99
    physics.SetVel(cosa * speed, verticalSpeed, sina * speed);
    // Lua 100
    return angle;
  }
  // Lua 102
  return 0;
}

/**
 * physics.lua LaunchAt: thrown from `launcher` toward `target` (a negative `speedmult` throws away from it), or toward
 * the bottom of the screen without one, within `randomangleoffset` degrees (default 30). `startradius` is in DST units.
 */
export function LaunchAt(
  inst: LaunchedInst | undefined,
  launcher: Launcher | undefined,
  target: LaunchTarget | undefined,
  speedmult?: number,
  startheight?: number,
  startradius?: number,
  randomangleoffset?: number,
): void {
  const physics = inst && Physics(inst);
  const launcherPosition = launcher?.getPosition?.();
  const targetPosition = target?.getPosition?.();
  // Lua 106
  if (inst !== undefined && physics !== undefined && physics.IsActive() && launcherPosition !== undefined) {
    // Lua 107
    const { x, z } = launcherPosition;
    // Lua 108
    const angleoffset = randomangleoffset ?? 30;
    // Lua 109
    let angle: number;
    // Lua 110
    if (targetPosition !== undefined) {
      // Lua 111
      const start_angle = 180 - angleoffset;
      // Lua 112
      angle = (start_angle + Math.random() * angleoffset * 2 - GetAngleToPoint(targetPosition, x, z)) * DEGREES;
    } else {
      // Lua 114
      const down = inst.worldServices?.TheCamera?.GetDownVec();
      // Lua 115: TheCamera:GetDownVec(); with no camera bound, the default heading's down vector (1, 0, 0).
      angle = Math.atan2(down?.z ?? 0, down?.x ?? 1) + (Math.random() * angleoffset * 2 - angleoffset) * DEGREES;
    }
    // Lua 117
    const sina = Math.sin(angle),
      cosa = Math.cos(angle);
    // Lua 118
    const spd = (Math.random() * 2 + 1) * (speedmult ?? 1);
    // Lua 119
    // Units: startradius
    const radius = dstUnitsToWorld(startradius ?? 0);
    TryTeleportToLaunchPos(inst, x + radius * cosa, startheight ?? 0.1, z + radius * sina);
    // Lua 120
    physics.SetVel(spd * cosa, Math.random() * 2 + 4 + 2 * (speedmult ?? 1), spd * sina);
  }
}
