import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { customArriveCheck, extraArriveDist, type PlayerAction } from '@dontstarve-web/stategraphs/actionfns';
import { getActionDef } from '@dontstarve-web/stategraphs/actions';
import type { WilsonAction } from '@dontstarve-web/stategraphs/SGwilson';
import { ItemEntity } from '../../inventory/src/entity';
import { LocoMotorPath, type LocoMotorPathfinder, type PathCaps } from '../../componets/src/locomotor';
import type { GroundCreep, GroundCreepEntityInst } from '../../componets/src/groundcreep';
import type { Embarker } from '../../componets/src/embarker';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { TILE_SIZE, WORLD_SCALE } from './tile';
import type { EntityQuery, PrefabInstance } from './prefabInstance';
import { GetNearestPlatformInDirection, GetPlatformAtPoint, type PlatformEntity } from './walkablePlatformMap';

const OBSTACLE_CELL = 4;
const obstacleCell = (x: number, z: number) => Math.floor(x / OBSTACLE_CELL) * 0x10000 + Math.floor(z / OBSTACLE_CELL);

// A point check or a short clear segment scans the boxes; a path search buckets them after this many tests.
const LINEAR_TESTS = 16;

/**
 * Whether an XZ point lies within `margin` of a static collider. Cached AABBs are reused: Cannon and the
 * physics binding flag `aabbNeedsUpdate` whenever a body moves or changes shape.
 */
export function staticObstacleTest(bodies: Iterable<CANNON.Body>, margin: number): (point: THREE.Vector3) => boolean {
  const boxes: CANNON.AABB[] = [];
  for (const body of bodies) {
    if (
      body.type !== CANNON.Body.STATIC ||
      !body.collisionResponse ||
      !body.shapes.some(
        shape => shape instanceof CANNON.Box || shape instanceof CANNON.Sphere || shape instanceof CANNON.Trimesh,
      )
    ) {
      continue;
    }
    if (body.aabbNeedsUpdate) {
      body.updateAABB();
    }
    boxes.push(body.aabb);
  }
  const inside = (box: CANNON.AABB, point: THREE.Vector3) =>
    point.x >= box.lowerBound.x - margin &&
    point.x <= box.upperBound.x + margin &&
    point.z >= box.lowerBound.z - margin &&
    point.z <= box.upperBound.z + margin;
  let tests = 0;
  let cells: Map<number, CANNON.AABB[]> | undefined;
  const bucket = () => {
    const result = new Map<number, CANNON.AABB[]>();
    for (const box of boxes) {
      const x0 = Math.floor((box.lowerBound.x - margin) / OBSTACLE_CELL),
        x1 = Math.floor((box.upperBound.x + margin) / OBSTACLE_CELL);
      const z0 = Math.floor((box.lowerBound.z - margin) / OBSTACLE_CELL),
        z1 = Math.floor((box.upperBound.z + margin) / OBSTACLE_CELL);
      for (let x = x0; x <= x1; x++) {
        for (let z = z0; z <= z1; z++) {
          const key = x * 0x10000 + z;
          const cell = result.get(key);
          if (cell) {
            cell.push(box);
          } else {
            result.set(key, [box]);
          }
        }
      }
    }
    return result;
  };
  return point => {
    if (!cells && ++tests <= LINEAR_TESTS) {
      return boxes.some(box => inside(box, point));
    }
    cells ??= bucket();
    return cells.get(obstacleCell(point.x, point.z))?.some(box => inside(box, point)) ?? false;
  };
}

export interface LocomotorOptions {
  arriveDistance?: number;
  /** TheWorld.Pathfinder and locomotor.pathcaps; without one the body heads straight for its destination. */
  pathfinder?: LocoMotorPathfinder;
  pathcaps?: PathCaps;
  /** Ground-contact passability (land vs. ocean); blocked motion slides along the shore. */
  isPassable?: (x: number, z: number) => boolean;
  /** Map:IsPassableAtPoint for a destination, which a walkable platform makes passable; defaults to `isPassable`. */
  isDestinationPassable?: (x: number, z: number) => boolean;
  /** Leading-edge distance ahead of the body centre that must stay passable. */
  footprintRadius?: number;
  /** inst:GetPhysicsRadius(0) for GoToEntity's arrive distance; defaults to the footprint radius. */
  physicsRadius?: number;
}

/** locomotor.lua ARRIVE_STEP (0.15), in world units. */
export const ARRIVE_STEP = 0.15 * WORLD_SCALE;

interface PendingAction {
  readonly action: PlayerAction<WilsonAction>;
  readonly arriveDistance: number;
  readonly getPosition: () => THREE.Vector3;
  readonly arrived?: () => boolean;
  readonly submit: (action: PlayerAction<WilsonAction>) => boolean;
}

/** What the locomotor reads and drives of the entity's physics body: its position, and its horizontal velocity. */
export interface LocomotorBody {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly velocity: { x: number; z: number };
}

/** What locomotor.lua reads and pushes on its inst while it walks on creep. */
export interface LocomotorCreepInst {
  hasTag(tag: string): boolean;
  PushEvent(name: string, data?: unknown): void;
}

/** The event data UpdateGroundSpeedMultiplier pushes as creepactivate and walkoncreep. */
export interface CreepActivateData {
  readonly target: LocomotorCreepInst;
  readonly spawners: readonly GroundCreepEntityInst[];
}

/** TUNING.DEFAULT_LOCOMOTOR_HOP_DISTANCE, in DST units. */
const DEFAULT_LOCOMOTOR_HOP_DISTANCE = 6;
/** TUNING.PLATFORM_HOP_DELAY_TICKS, counted in FRAMES. */
const PLATFORM_HOP_DELAY_TICKS = 8;
/** locomotor.lua PLATFORM_SCAN_STEP_SIZE and PLATFORM_SCAN_LANDING_RANGE, in DST units. */
const PLATFORM_SCAN_STEP_SIZE = 0.5;
const PLATFORM_SCAN_LANDING_RANGE = 1;
/** locomotor.lua IsAtEdge's edge_range, in DST units. */
const EDGE_RANGE = 0.25;
/** locomotor.lua INVALID_PLATFORM_ID: last_platform_visited matching no platform, nor the ground. */
const INVALID_PLATFORM_ID = Symbol('INVALID PLATFORM');
const WALL_TAGS = ['wall'] as const;

/** What locomotor.lua's platform hopping reaches on its inst. */
export interface PlatformHopInst {
  readonly TheSim: EntityQuery;
  GetCurrentPlatform(): PlatformEntity | undefined;
  readonly components: { readonly embarker?: Embarker };
  readonly sg?: { hasStateTag(tag: string): boolean };
  PushEvent(name: 'onhop'): void;
}

/** TheWorld.Map's ground test the hop scan reads, at world-unit points. */
export interface PlatformHopMap {
  IsVisualGroundAtPoint(x: number, z: number): boolean;
}

/** locomotor.lua's default slowmultiplier, the ground speed on creep. */
const CREEP_SLOW_MULTIPLIER = 0.6;

/** Owns movement destinations and horizontal physics velocity, like DST's locomotor. */
export class Locomotor {
  /** locomotor.lua triggerscreep: walking onto creep alerts its spawners and slows the walker. */
  triggerscreep = true;
  slowmultiplier = CREEP_SLOW_MULTIPLIER;
  /** locomotor.lua groundspeedmultiplier, part of GetSpeedMultiplier; UpdateGroundSpeedMultiplier sets it. */
  groundspeedmultiplier = 1;
  enablegroundspeedmultiplier = true;
  private wasoncreep = false;
  /** OnUpdate's lastpos: the tile the ground speed was last updated on. */
  private lastTile?: { readonly col: number; readonly row: number };
  private creep?: {
    readonly world: Pick<GroundCreep, 'OnCreep' | 'GetTriggeredCreepSpawners'>;
    readonly inst: LocomotorCreepInst;
  };
  private readonly body: LocomotorBody;
  private readonly arriveDistance: number;
  private readonly pathing?: LocoMotorPath;
  private readonly isPassable?: LocomotorOptions['isPassable'];
  private readonly isDestinationPassable?: LocomotorOptions['isPassable'];
  private readonly footprintRadius: number;
  private readonly physicsRadius: number;
  private pending?: PendingAction;
  /** Dest(pt); a walked-to action's Dest(target) follows its target instead. */
  private point?: THREE.Vector3;
  private runningInDirection = false;
  private readonly runDirection = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  /** SetAllowPlatformHopping. */
  allow_platform_hopping?: boolean;
  hop_distance = DEFAULT_LOCOMOTOR_HOP_DISTANCE;
  hop_distance_fn?: (speed_mult: number) => number;
  /** Set by StartHopping until the embarker lands or cancels (FinishHopping); OnUpdate does nothing meanwhile. */
  hopping = false;
  time_before_next_hop_is_allowed = 0;
  private last_platform_visited: PlatformEntity | undefined | typeof INVALID_PLATFORM_ID = INVALID_PLATFORM_ID;
  /** EnableHopDelay: the pending hop's platforms and the game time its delay started and was last pushed. */
  private hop_delay?: {
    toplatform?: PlatformEntity;
    fromplatform?: PlatformEntity;
    starttime: number;
    lasttime: number;
  };
  /** GetTime() for the hop delay: the sum of update dts. */
  private time = 0;
  private hop?: {
    readonly inst: PlatformHopInst;
    readonly map: PlatformHopMap;
    readonly getSpeedMultiplier: () => number;
  };

  constructor(body: LocomotorBody, options: LocomotorOptions = {}) {
    this.body = body;
    this.arriveDistance = options.arriveDistance ?? 0.25;
    if (!Number.isFinite(this.arriveDistance) || this.arriveDistance <= 0) {
      throw new RangeError('Invalid arrival distance');
    }
    this.pathing = options.pathfinder && new LocoMotorPath(options.pathfinder, options.pathcaps, ARRIVE_STEP);
    this.isPassable = options.isPassable;
    this.isDestinationPassable = options.isDestinationPassable ?? options.isPassable;
    this.footprintRadius = options.footprintRadius ?? 0;
    this.physicsRadius = options.physicsRadius ?? this.footprintRadius;
  }

  /** The destination's action until it is handed to the entity's buffer. */
  get bufferedAction(): PlayerAction<WilsonAction> | undefined {
    return this.pending?.action;
  }

  /** locomotor.lua PushAction sends actions on arrival, or immediately if no movement is needed. */
  PushAction(action: PlayerAction<WilsonAction>, submit: PendingAction['submit']): boolean {
    if (!action.isValid()) {
      return false;
    }
    const { target, pos, doer } = action;
    const { distance: defaultDistance, mindistance, instant, arrive_anywhere } = getActionDef(action.action) ?? {};
    const point = pos && new THREE.Vector3(pos.x, pos.y, pos.z);
    const getPosition = target
      ? () =>
          (target instanceof ItemEntity ? target.components.inventoryitem.GetHeldPosition() : undefined) ??
          target.getPosition()
      : () => point!;

    if (action.action === 'WALKTO') {
      return target || point ? this.goToPoint(getPosition()) : false;
    }
    if (instant) {
      if (target || point) {
        this.faceActionPoint(action, getPosition());
      }
      return submit(action);
    }

    this.stop();
    if (!target && !point) {
      return submit(action);
    }

    const physical = ARRIVE_STEP + (target?.getPhysicsRadius() ?? 0) + this.physicsRadius;
    const distance = action.distance ?? defaultDistance;
    const arriveDistance =
      distance === undefined
        ? Math.max(physical, (mindistance ?? 0) * WORLD_SCALE)
        : Math.max(physical, distance * WORLD_SCALE + extraArriveDist(action));
    const combat = doer?.components.combat;
    const attackRange =
      action.action === 'ATTACK' && target && doer && combat
        ? () => doer.getPosition().distanceToSquared(target.getPosition()) <= combat.CalcAttackRangeSq(target)
        : undefined;
    const arrived = customArriveCheck(action) ?? (arrive_anywhere ? () => true : attackRange);
    const pending: PendingAction = { action, arriveDistance, getPosition, arrived, submit };
    if (this.hasArrived(pending)) {
      return this.arrive(pending);
    }
    this.pending = pending;
    this.pathing?.FindPath(this.body.position, getPosition());
    return true;
  }

  /** locomotor:Clear: drop the destination and fail the walked-to action. */
  Clear(): void {
    this.stop();
  }

  /** OnUpdate's reached_dest: within the arrive distance, or half this frame's run distance when that is longer. */
  private hasArrived(pending: PendingAction, runDistance = 0): boolean {
    if (pending.arrived) {
      return pending.arrived();
    }
    const target = pending.getPosition();
    return (
      (target.x - this.body.position.x) ** 2 + (target.z - this.body.position.z) ** 2 <=
      Math.max(pending.arriveDistance, runDistance * 0.5) ** 2
    );
  }

  private faceActionPoint(action: PlayerAction<WilsonAction>, point: THREE.Vector3): void {
    const doer = action.doer;
    doer?.sprite?.facePoint(doer.getPosition(), point);
  }

  private arrive(pending: PendingAction): boolean {
    this.pending = undefined;
    this.halt();
    const { action } = pending;
    this.faceActionPoint(action, pending.getPosition());
    return pending.submit(action);
  }

  get destination(): THREE.Vector3 | undefined {
    return this.point?.clone() ?? this.pending?.getPosition().clone();
  }

  WantsToMoveForward(): boolean {
    return this.runningInDirection ? this.runDirection.lengthSq() > 0 : !!(this.point || this.pending);
  }

  get hasRunDirection(): boolean {
    return this.runningInDirection;
  }

  /** Directional input replaces the path once and can turn every frame without starting another search. */
  RunInDirection(direction: THREE.Vector3): void {
    if (!this.runningInDirection) {
      this.stop();
      this.runningInDirection = true;
    }
    this.runDirection.copy(direction);
  }

  /** Releasing a directional input leaves a later destination or buffered action intact. */
  StopRunningInDirection(): void {
    if (this.runningInDirection) {
      this.halt();
    }
  }

  /**
   * GoToPoint replaces any walked-to action. A point off the ground is refused: walking towards it would only
   * stop at the shore. FindPath's result arrives on a later update, and the body heads for the point until then.
   */
  goToPoint(target: THREE.Vector3): boolean {
    this.StopRunningInDirection();
    this.failPending();
    if (
      ![target.x, target.y, target.z].every(Number.isFinite) ||
      this.isDestinationPassable?.(target.x, target.z) === false
    ) {
      this.halt();
      return false;
    }
    this.point = target.clone();
    this.pathing?.FindPath(this.body.position, target);
    return true;
  }

  stop(): void {
    this.halt();
    this.failPending();
  }

  /** Stops moving before the pending action's callbacks run. */
  private halt(): void {
    this.runningInDirection = false;
    this.point = undefined;
    this.pathing?.Stop();
    this.body.velocity.x = 0;
    this.body.velocity.z = 0;
  }

  private failPending(): void {
    this.ResetLastPlatformVisited();
    const pending = this.pending;
    this.pending = undefined;
    pending?.action.fail();
  }

  /** A supplied manual direction cancels automatic travel, even when opposite keys cancel out. */
  /** The inst and map platform hopping reads, with locomotor:GetSpeedMultiplier; returns the unbind. */
  BindPlatformHopping(inst: PlatformHopInst, map: PlatformHopMap, getSpeedMultiplier: () => number): () => void {
    const hop = { inst, map, getSpeedMultiplier };
    this.hop = hop;
    return () => {
      if (this.hop === hop) {
        this.hop = undefined;
      }
    };
  }

  SetAllowPlatformHopping(enabled: boolean): void {
    this.allow_platform_hopping = enabled;
    if (enabled) {
      this.last_platform_visited = INVALID_PLATFORM_ID;
    }
  }

  EnableHopDelay(enable: boolean): void {
    if (!enable) {
      this.hop_delay = undefined;
    } else {
      this.hop_delay ??= { starttime: -1, lasttime: -1 };
    }
  }

  GetSpeedMultiplier(): number {
    return this.hop?.getSpeedMultiplier() ?? this.groundspeedmultiplier;
  }

  GetHopDistance(speed_mult?: number): number {
    return this.hop_distance_fn !== undefined ? this.hop_distance_fn(speed_mult ?? 1) : this.hop_distance;
  }

  /** SetBufferedAction's reset: a new destination, action or direct walk may hop back to the last platform. */
  private ResetLastPlatformVisited(): void {
    if (this.allow_platform_hopping) {
      this.last_platform_visited = INVALID_PLATFORM_ID;
    }
  }

  FinishHopping(): void {
    this.hopping = false;
    // reserved_platform: no platform here reserves itself (TryToReservePlatform).
  }

  private IsValidDestinationPlatform(my_platform: PlatformEntity | undefined, dest_platform: PlatformEntity): boolean {
    if (dest_platform === my_platform) {
      return true;
    }
    // player_only lets the player on; no_mounts needs a rider, which is not ported.
    return !dest_platform.components.walkableplatform.IsFull();
  }

  private CheckEdge(
    hop: NonNullable<Locomotor['hop']>,
    my_platform: PlatformEntity | undefined,
    my_x: number,
    my_z: number,
    dir_x: number,
    dir_z: number,
    radius: number,
  ): boolean {
    const pt_x = my_x + dir_x * radius;
    const pt_z = my_z + dir_z * radius;
    const platform = GetPlatformAtPoint(hop.inst.TheSim, pt_x, pt_z);
    const is_water = !hop.map.IsVisualGroundAtPoint(pt_x, pt_z);
    return (is_water && platform === undefined) || platform !== my_platform;
  }

  /** IsAtEdge: water or another platform at the body's rim, or a quarter unit inside or outside it. */
  private IsAtEdge(
    hop: NonNullable<Locomotor['hop']>,
    my_platform: PlatformEntity | undefined,
    my_x: number,
    my_z: number,
    dir_x: number,
    dir_z: number,
  ): boolean {
    const radius = this.physicsRadius;
    const edge_range = EDGE_RANGE * WORLD_SCALE;
    return (
      this.CheckEdge(hop, my_platform, my_x, my_z, dir_x, dir_z, radius) ||
      this.CheckEdge(hop, my_platform, my_x, my_z, dir_x, dir_z, radius - edge_range) ||
      this.CheckEdge(hop, my_platform, my_x, my_z, dir_x, dir_z, radius + edge_range)
    );
  }

  /**
   * ScanForPlatformInDir_Internal, not from floating: steps out from the walker for the first point off its platform
   * that is ground or another platform; the first such point is passed over and the second is the hop. A visible wall
   * with active physics on the ground stops the scan, and the hop delay holds a hop the walker keeps pushing towards.
   */
  private ScanForPlatformInDir(
    hop: NonNullable<Locomotor['hop']>,
    my_platform: PlatformEntity | undefined,
    my_x: number,
    my_z: number,
    dir_x: number,
    dir_z: number,
    steps: number,
  ): { x: number; z: number; platform?: PlatformEntity } | undefined {
    if (!this.IsAtEdge(hop, my_platform, my_x, my_z, dir_x, dir_z)) {
      return undefined;
    }
    const { inst, map } = hop;
    const step_size = PLATFORM_SCAN_STEP_SIZE * WORLD_SCALE;
    let is_first_hop_point = true;
    for (let i = 1; i <= steps; i++) {
      const pt_x = my_x + dir_x * i * step_size;
      const pt_z = my_z + dir_z * i * step_size;
      let platform = GetPlatformAtPoint(inst.TheSim, pt_x, pt_z);
      if (platform && !this.IsValidDestinationPlatform(my_platform, platform)) {
        platform = undefined;
      }
      // prevent jumping back onto the same platform because if you click an action and land near the edge of a
      // platform you would sometimes turn around and jump right back
      if (this.last_platform_visited === platform) {
        continue;
      }
      const is_water = !map.IsVisualGroundAtPoint(pt_x, pt_z);
      if (!is_water) {
        // search for nearby walls and fences with active physics.
        const center = new THREE.Vector3(
          Math.floor(pt_x / WORLD_SCALE) * WORLD_SCALE,
          0,
          Math.floor(pt_z / WORLD_SCALE) * WORLD_SCALE,
        );
        const blocked = inst.TheSim.FindEntities(center, 1 * WORLD_SCALE, WALL_TAGS).some(
          (v: PrefabInstance) =>
            v !== (inst as unknown) &&
            v.IsVisible() &&
            // A placer is never a world entity here.
            v.parent === undefined &&
            v.physics.IsActive(),
        );
        if (blocked) {
          return undefined;
        }
      }
      if (platform !== my_platform && (platform !== undefined || !is_water)) {
        if (this.hop_delay && !this.destination && !this.HopDelayPassed(my_platform, platform)) {
          return undefined;
        }
        if (is_first_hop_point) {
          is_first_hop_point = false;
        } else {
          return { x: pt_x, z: pt_z, platform };
        }
      }
    }
    return undefined;
  }

  /**
   * The hop delay: PLATFORM_HOP_DELAY_TICKS of pushing towards the same hop, restarted when the platforms change or a
   * tick passes without the push. A hop between two platforms (boat bridges) has no delay when both are still;
   * boats do not move in this port, and from the ground (no platform) the delay always applies.
   */
  private HopDelayPassed(my_platform: PlatformEntity | undefined, platform: PlatformEntity | undefined): boolean {
    const hop_delay = this.hop_delay!;
    if (my_platform !== undefined && platform !== undefined) {
      return true;
    }
    const now = this.time;
    if (
      platform !== hop_delay.toplatform ||
      my_platform !== hop_delay.fromplatform ||
      now > hop_delay.lasttime + 1.5 * FRAMES
    ) {
      hop_delay.toplatform = platform;
      hop_delay.fromplatform = my_platform;
      hop_delay.starttime = now;
    }
    hop_delay.lasttime = now;
    return now - hop_delay.starttime >= PLATFORM_HOP_DELAY_TICKS * FRAMES;
  }

  /** ScanForPlatform: towards the target, as far as hop_distance or the target plus the landing range. */
  private ScanForPlatform(
    hop: NonNullable<Locomotor['hop']>,
    my_platform: PlatformEntity | undefined,
    target_x: number,
    target_z: number,
    hop_distance: number,
  ): { x: number; z: number; platform?: PlatformEntity } | undefined {
    const { x: my_x, z: my_z } = this.body.position;
    let dir_x = target_x - my_x;
    let dir_z = target_z - my_z;
    const dir_length = Math.hypot(dir_x, dir_z);
    dir_x /= dir_length;
    dir_z /= dir_length;
    const step_count =
      Math.min(dir_length / WORLD_SCALE + PLATFORM_SCAN_LANDING_RANGE, hop_distance) / PLATFORM_SCAN_STEP_SIZE;
    // TestForBlocked is commented out in the source.
    return this.ScanForPlatformInDir(hop, my_platform, my_x, my_z, dir_x, dir_z, step_count);
  }

  /** StartHopping: the embarker heads for the platform's rim or the landing point, and the stategraph hops. */
  private StartHopping(inst: PlatformHopInst, x: number, z: number, target_platform: PlatformEntity | undefined): void {
    const embarker = inst.components.embarker;
    if (embarker !== undefined) {
      if (target_platform !== undefined) {
        embarker.SetEmbarkable(target_platform);
      } else {
        embarker.SetDisembarkPos(x, z);
      }
      if (!inst.sg?.hasStateTag('jumping')) {
        inst.PushEvent('onhop');
      }
    }
    this.hopping = true;
    // Don't allow the player to hop for another ~200ms.
    this.time_before_next_hop_is_allowed = 0.2;
  }

  /**
   * OnUpdate's platform hop while the motor runs along `forward_x, forward_z`: the walker hops off its platform (or the
   * ground) at the edge onto the platform or ground ahead. Players find the platform with
   * GetNearestPlatformInDirection; a destination on the walker's own platform never hops. True when a hop started.
   */
  private UpdatePlatformHop(forward_x: number, forward_z: number): boolean {
    const hop = this.hop;
    // The bufferedaction's disable_platform_hopping belongs to ocean fishing, WATER_TOSS and CAST_NET, none ported.
    if (!hop || !this.allow_platform_hopping) {
      return false;
    }
    const { x: mypos_x, z: mypos_z } = this.body.position;
    let hop_distance = this.GetHopDistance(this.GetSpeedMultiplier());
    const my_platform = hop.inst.GetCurrentPlatform();
    const max_hop_distance = my_platform?.components.walkableplatform.max_hop_distance;
    if (max_hop_distance !== undefined) {
      hop_distance = Math.min(hop_distance, max_hop_distance);
    }

    let other_platform: PlatformEntity | undefined;
    let destpos_x: number | undefined;
    let destpos_z: number | undefined;
    const dest = this.destination;
    if (dest && my_platform === GetPlatformAtPoint(hop.inst.TheSim, dest.x, dest.z)) {
      destpos_x = dest.x;
      destpos_z = dest.z;
      other_platform = my_platform;
    }
    if (other_platform === undefined) {
      const nearest = GetNearestPlatformInDirection(
        hop.inst.TheSim,
        mypos_x,
        mypos_z,
        forward_x,
        forward_z,
        hop_distance,
      );
      if (nearest && this.IsValidDestinationPlatform(my_platform, nearest.platform)) {
        other_platform = nearest.platform;
        destpos_x = nearest.x;
        destpos_z = nearest.z;
      } else {
        other_platform = undefined;
        destpos_x = forward_x * hop_distance * WORLD_SCALE + mypos_x;
        destpos_z = forward_z * hop_distance * WORLD_SCALE + mypos_z;
      }
    }

    if (my_platform === other_platform || this.time_before_next_hop_is_allowed > 0) {
      return false;
    }
    const found = this.ScanForPlatform(hop, my_platform, destpos_x!, destpos_z!, hop_distance);
    if (!found) {
      return false;
    }
    this.last_platform_visited = my_platform;
    this.StartHopping(hop.inst, found.x, found.z, found.platform);
    return true;
  }

  BindGroundCreep(
    world: Pick<GroundCreep, 'OnCreep' | 'GetTriggeredCreepSpawners'>,
    inst: LocomotorCreepInst,
  ): () => void {
    const creep = { world, inst };
    this.creep = creep;
    this.lastTile = undefined;
    return () => {
      if (this.creep === creep) {
        this.creep = undefined;
        this.wasoncreep = false;
        this.groundspeedmultiplier = 1;
      }
    };
  }

  /**
   * LocoMotor:UpdateGroundSpeedMultiplier. Stepping onto creep pushes creepactivate to the spawners it triggers and
   * walkoncreep to the walker once, then slows it unless it has vigorbuff; stepping off pushes walkoffcreep. Faster
   * tiles, roads and fasteroncreep are not ported, so off creep the multiplier is 1.
   */
  UpdateGroundSpeedMultiplier(): void {
    const creep = this.creep;
    if (!creep) {
      return;
    }
    const position = this.body.position;
    const point = new THREE.Vector3(position.x, 0, position.z);
    const oncreep = creep.world.OnCreep(point);
    if (oncreep && this.triggerscreep) {
      if (!this.wasoncreep) {
        const spawners = creep.world.GetTriggeredCreepSpawners(point);
        const eventdata: CreepActivateData = { target: creep.inst, spawners };
        for (const spawner of spawners) {
          spawner.PushEvent('creepactivate', eventdata);
        }
        creep.inst.PushEvent('walkoncreep', eventdata);
        this.wasoncreep = true;
      }
      if (!creep.inst.hasTag('vigorbuff')) {
        this.groundspeedmultiplier = this.slowmultiplier;
      }
    } else {
      if (this.wasoncreep && this.triggerscreep) {
        creep.inst.PushEvent('walkoffcreep');
      }
      this.wasoncreep = false;
      this.groundspeedmultiplier = 1;
    }
  }

  /** OnUpdate: the ground speed follows the walker's tile, updated only when it changes tiles. */
  private updateGroundSpeed(): void {
    if (!this.enablegroundspeedmultiplier) {
      return;
    }
    const col = Math.floor(this.body.position.x / TILE_SIZE),
      row = Math.floor(this.body.position.z / TILE_SIZE);
    if (col !== this.lastTile?.col || row !== this.lastTile?.row) {
      this.UpdateGroundSpeedMultiplier();
      this.lastTile = { col, row };
    }
  }

  update(speed: number, dt: number, manualDirection?: THREE.Vector3): void {
    if (this.hopping) {
      return;
    }
    if (Number.isFinite(dt) && dt > 0) {
      this.time += dt;
      this.time_before_next_hop_is_allowed = Math.max(this.time_before_next_hop_is_allowed - dt, 0);
    }
    this.updateGroundSpeed();
    if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(dt) || dt < 0) {
      this.stop();
      return;
    }
    const direction = this.runningInDirection ? this.runDirection : manualDirection;
    const pending = this.pending;
    if (pending && !direction) {
      if (!pending.action.isValid()) {
        this.stop();
        return;
      }
      if (this.hasArrived(pending, speed * dt)) {
        this.arrive(pending);
        return;
      }
    }
    this.direction.set(0, 0, 0);
    if (direction) {
      if (!this.runningInDirection) {
        this.failPending();
        this.point = undefined;
        this.pathing?.Stop();
      }
      this.direction.set(direction.x, 0, direction.z).normalize();
    } else {
      const destination = this.destination;
      if (!destination) {
        this.stop();
        return;
      }
      const position = this.body.position;
      if (
        !pending &&
        (destination.x - position.x) ** 2 + (destination.z - position.z) ** 2 <= this.arriveDistance ** 2
      ) {
        this.stop();
        return;
      }
      this.pathing?.UpdateSearch();
      const step = this.pathing?.GetMoveStep(position, destination, this.physicsRadius) ?? destination;
      this.direction.set(step.x - position.x, 0, step.z - position.z);
      const distance = this.direction.length();
      if (distance === 0) {
        this.body.velocity.x = 0;
        this.body.velocity.z = 0;
        return;
      }
      // Slow the last step so it cannot overshoot the point.
      speed = Math.min(speed, distance / Math.max(dt, 1 / 60));
      this.direction.divideScalar(distance);
    }
    // OnUpdate's hop while the motor runs, before the shore stops the body.
    if (speed > 0 && this.UpdatePlatformHop(this.direction.x, this.direction.z)) {
      this.body.velocity.x = 0;
      this.body.velocity.z = 0;
      return;
    }
    let vx = this.direction.x * speed;
    let vz = this.direction.z * speed;
    if (this.isPassable && (vx !== 0 || vz !== 0)) {
      // Probe the leading edge one step ahead; drop the blocked axis so the body slides along the shore.
      const length = Math.hypot(vx, vz);
      const reach = this.footprintRadius / length;
      const px = this.body.position.x;
      const pz = this.body.position.z;
      const free = (mx: number, mz: number) => this.isPassable!(px + mx * (dt + reach), pz + mz * (dt + reach));
      if (!free(vx, vz)) {
        const slideX = vx !== 0 && free(vx, 0);
        const slideZ = vz !== 0 && free(0, vz);
        if (slideX && !slideZ) {
          vz = 0;
        } else if (slideZ && !slideX) {
          vx = 0;
        } else {
          vx = 0;
          vz = 0;
        }
        if (vx === 0 && vz === 0 && !direction) {
          this.stop();
          return;
        }
      }
    }
    this.body.velocity.x = vx;
    this.body.velocity.z = vz;
    // Keep vertical velocity for gravity and jumping.
  }
}
