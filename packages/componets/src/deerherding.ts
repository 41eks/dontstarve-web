import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { GetTime } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { FindWalkableOffset, type FanResult } from '../../behaviours/src/simutil';
import type { BrainWorld } from '../../behaviours/src/types';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { UpdatingComponent } from '../../prefab/src/update';
import { GetRandomWithVariance } from '../../prefab/src/util';
import type { DeerHerdSpawner } from './deerherdspawner';
import { luaFunction } from './luaTrace';

/** TheWorld as deerherding.lua reaches it. */
export interface DeerHerdingWorld extends Pick<BrainWorld, 'isAboveGroundAtPoint'> {
  /** EntityScript:StartUpdatingComponent of TheWorld. */
  StartUpdatingComponent(cmp: UpdatingComponent): void;
  /** TheSim:FindEntities. */
  FindEntities(
    position: Vector3,
    radius: number,
    mustTags?: readonly string[],
    cantTags?: readonly string[],
    oneOfTags?: readonly string[],
  ): readonly PrefabInstance[];
  /** simutil.lua FindPlayersInRange(x, y, z, range). */
  FindPlayersInRange(position: Vector3, range: number): readonly PrefabInstance[];
}

/** deerherding.lua OnSave, in world units. */
export interface DeerHerdingSave {
  herdhomelocation?: { x: number; z: number };
  herdlocation: { x: number; z: number };
  grazetimer: number;
  isgrazing: boolean;
}

// Lua 2-13
const UPDATE_RATE = 0.2;
const ACTIVE_HERD_RADIUS = dstUnitsToWorld(25);
// Not ported (Lua 4): WALKING_OFFSET, which nothing reads.
const INACTIVE_HERD_RADIUS = dstUnitsToWorld(35);
const NUM_STRUCTURES_FOR_URBAN = 20;
const STRUCTURES_FOR_URBAN_RADIUS = dstUnitsToWorld(10);
const ROAMING_TIME = 20;
const GRAZING_TIME = 20;
const ROAMING_FORMATION_DIST = dstUnitsToWorld(5);
/** TUNING.DEER_HERD_MOVE_DIST and TUNING.SALTLICK_CHECK_DIST. */
const DEER_HERD_MOVE_DIST = dstUnitsToWorld(10);
const SALTLICK_CHECK_DIST = dstUnitsToWorld(20);
const DEGREES = Math.PI / 180;

// Lua 125-128
const STRUCTURES_CANT_TAGS = ['INLIMBO', 'fire', 'burnt'];
const STRUCTURES_ONEOF_TAGS = ['wall', 'structure'];
const SALTLICK_MUST_TAGS = ['saltlick'];
const SALTLICK_CANT_TAGS = ['INLIMBO', 'fire', 'burnt'];

/** CalcHerdCenterPoint's results: the centre, and with `detailedinfo` the mean heading, squared spread and members. */
interface HerdCenter {
  center: Vector3;
  facing: number;
  max_dist: number;
  activedeer: PrefabInstance[];
}

/**
 * components/deerherding.lua `DeerHerding`, TheWorld's (forest.lua 652): where the herd is and whether it grazes. It
 * roams, grazes and flees as its members report through combat, fire and hauntable. SetValidAareaCheckFn (Lua 46-48)
 * and GetDebugString (Lua 320-331) are not ported: nothing in the source sets the one or prints the other here.
 */
export class DeerHerding implements UpdatingComponent {
  private readonly inst: DeerHerdingWorld;
  herdhomelocation?: Vector3;
  herdlocation = new Vector3(0, 0, 0);
  herdheading = 0;
  herdspawner?: Pick<DeerHerdSpawner, 'GetDeer'>;
  lastupdate = 0;
  /** Counts down with OnUpdate, and only while the herd is not spooked, as the source does. */
  grazetimer = GRAZING_TIME;
  isgrazing = false;
  isspooked?: boolean;
  keepheading?: boolean;
  grazing_time = GRAZING_TIME;
  roaming_time = ROAMING_TIME;
  disable_spooked = false;
  force_keep_herd_together = false;
  readonly alerttargets = new Map<PrefabInstance, PrefabInstance>();

  constructor(inst: DeerHerdingWorld) {
    this.inst = inst;
    // Lua 18: self.inst:StartUpdatingComponent(self)
    this.inst.StartUpdatingComponent(this);
  }

  /** Lua 40-44. */
  Init(startingpt: Vector3, herdspawner: Pick<DeerHerdSpawner, 'GetDeer'>): void {
    this.herdhomelocation = startingpt.clone();
    this.herdlocation = startingpt.clone();
    this.herdspawner = herdspawner;
  }

  /** Lua 50-78. */
  CalcHerdCenterPoint(detailedinfo?: boolean): HerdCenter | undefined {
    const activedeer: PrefabInstance[] = [];
    let count = 0;
    const center = new Vector3(0, 0, 0);
    let facing = 0;
    // Lua 55: minimum max dist is 3, compared with squared distances.
    let max_dist = 3 * WORLD_SCALE * WORLD_SCALE;

    for (const k of this.herdspawner!.GetDeer().keys()) {
      if (k.isValid()) {
        const dist = k.getPosition().distanceToSquared(this.herdlocation);
        if (dist < ACTIVE_HERD_RADIUS * ACTIVE_HERD_RADIUS) {
          center.add(k.getPosition());
          count = count + 1;

          if (detailedinfo) {
            activedeer.push(k);
            facing = facing + k.rotation;
            max_dist = Math.max(max_dist, dist);
          }
        }
      }
    }

    if (count === 0) {
      return undefined;
    }

    return { center: center.divideScalar(count), facing: facing / count, max_dist, activedeer };
  }

  /** Lua 80-119. */
  UpdateHerdLocation(radius: number): void {
    const herd = this.CalcHerdCenterPoint(true);
    if (herd === undefined) {
      return;
    }
    const { center, activedeer } = herd;

    // Lua 86-89: not moving herd, too many members are far away. The source compares a squared distance with a length.
    if (!this.isspooked && center.distanceToSquared(this.herdlocation) > radius * 2.8 * WORLD_SCALE) {
      return;
    }

    // psudo flocking
    const max_dist = Math.sqrt(herd.max_dist);
    for (const v of activedeer) {
      const offset = v.getPosition().clone().sub(center).divideScalar(max_dist).multiplyScalar(ROAMING_FORMATION_DIST);
      v.components.knownlocations!.RememberLocation('herdoffset', offset);
    }

    let { facing } = herd;
    if (this.keepheading) {
      facing = this.herdheading;
    }
    facing = GetRandomWithVariance(facing, 50);

    // Lua 103-106: a second search ignores walls. FindWalkableOffset has no line of sight against walls, so the first
    // already does.
    const result: FanResult | undefined = FindWalkableOffset(this.inst, center, facing * DEGREES, radius, 8);

    if (result !== undefined) {
      this.herdlocation = new Vector3(
        center.x + result.offset.x,
        center.y + result.offset.y,
        center.z + result.offset.z,
      );
      this.herdheading = result.angle / DEGREES;
    }

    for (const v of activedeer) {
      (v.brain as { ForceUpdate(): void } | undefined)?.ForceUpdate();
    }
  }

  /** Lua 121-123. */
  IsActiveInHerd = luaFunction(
    'IsActiveInHerd',
    (deer: PrefabInstance): boolean => this.herdspawner?.GetDeer().get(deer) === true,
  );

  /** Lua 130-153. */
  UpdateDeerHerdingStatus(): void {
    const herd_center = this.CalcHerdCenterPoint()?.center;

    const alldeer = this.herdspawner!.GetDeer();
    for (const [deer, wasactive] of alldeer) {
      let isactive = true;
      if (!deer.isValid()) {
        isactive = false;
      } else {
        const position = deer.getPosition();
        if (
          herd_center === undefined ||
          position.distanceToSquared(herd_center) > INACTIVE_HERD_RADIUS * INACTIVE_HERD_RADIUS ||
          this.inst.FindEntities(
            position,
            STRUCTURES_FOR_URBAN_RADIUS,
            undefined,
            STRUCTURES_CANT_TAGS,
            STRUCTURES_ONEOF_TAGS,
          ).length > NUM_STRUCTURES_FOR_URBAN ||
          this.inst.FindEntities(position, SALTLICK_CHECK_DIST, SALTLICK_MUST_TAGS, SALTLICK_CANT_TAGS).length > 0
        ) {
          isactive = false;
        }
      }

      if (isactive !== wasactive) {
        alldeer.set(deer, isactive);
      }
    }
  }

  /** Lua 155-173. */
  CalcIsHerdSpooked(): boolean {
    if (this.disable_spooked) {
      return false;
    }

    for (const deer of this.herdspawner!.GetDeer().keys()) {
      if (deer.isValid() && this.IsActiveInHerd(deer)) {
        const { health, combat, hauntable } = deer.components;
        if (health?.takingfiredamage || combat?.HasTarget() || hauntable?.panic) {
          return true;
        }
      }
    }

    return false;
  }

  /** Lua 175-182. */
  IsAnyEntityAsleep(): boolean {
    for (const [deer, isactive] of this.herdspawner!.GetDeer()) {
      if (isactive && deer.IsAsleep()) {
        return true;
      }
    }
    return false;
  }

  /** Lua 185-246. */
  OnUpdate(dt: number): void {
    if (this.herdspawner === undefined) {
      return;
    }

    const curtime = GetTime();

    const was_spooked = this.isspooked;
    this.isspooked = this.CalcIsHerdSpooked();

    if (!this.isspooked) {
      if (!this.isgrazing && this.IsAnyEntityAsleep()) {
        this.isgrazing = true;
      }
      this.grazetimer = this.grazetimer - dt;
      if (this.grazetimer <= 0) {
        this.isgrazing = !this.isgrazing || this.IsAnyEntityAsleep();
        this.grazetimer = this.isgrazing ? this.grazing_time : this.roaming_time;
      }
    } else if (was_spooked !== this.isspooked) {
      this.isgrazing = false;
      this.grazetimer = this.roaming_time * 0.5;
      this.lastupdate = curtime;
    }

    if (curtime - this.lastupdate < UPDATE_RATE) {
      return;
    }
    this.lastupdate = curtime + Math.random() * 2;

    if (!this.force_keep_herd_together) {
      this.UpdateDeerHerdingStatus();
    }

    if (this.isspooked) {
      const herd_center = this.CalcHerdCenterPoint()?.center;
      if (herd_center !== undefined) {
        const threats = this.inst.FindPlayersInRange(herd_center, DEER_HERD_MOVE_DIST * 2);
        if (threats.length > 0) {
          const spookdir = new Vector3(0, 0, 0);
          for (const v of threats) {
            spookdir.add(v.getPosition());
          }
          spookdir.divideScalar(threats.length);

          this.herdheading = Math.atan2(spookdir.z - herd_center.z, herd_center.x - spookdir.x) / DEGREES;
        }

        this.keepheading = true;

        this.UpdateHerdLocation(DEER_HERD_MOVE_DIST * 2);
      }
    } else if (!this.isgrazing) {
      this.UpdateHerdLocation(DEER_HERD_MOVE_DIST);
      this.keepheading = false;
    }
  }

  /** Lua 248-250. */
  IsGrazing = luaFunction('IsGrazing', (): boolean => this.isgrazing);

  /** Lua 252-262. */
  SetHerdAlertTarget = luaFunction(
    'SetHerdAlertTarget',
    (deer: PrefabInstance, target: PrefabInstance | undefined): void => {
      if (this.herdspawner?.GetDeer().get(deer) && target !== undefined) {
        this.alerttargets.set(deer, target);
      } else {
        this.alerttargets.delete(deer);
      }

      // Lua 256-258, for a member of the herd only.
      if (this.herdspawner?.GetDeer().get(deer) && this.alerttargets.size === 0) {
        this.keepheading = true;
      }
    },
  );

  /** Lua 264-277. The source's closest_dist of 500 bounds a squared distance. */
  GetClosestHerdAlertTarget = luaFunction(
    'GetClosestHerdAlertTarget',
    (deer: PrefabInstance): PrefabInstance | undefined => {
      let closest: PrefabInstance | undefined;
      let closest_dist = 500 * WORLD_SCALE * WORLD_SCALE;
      for (const v of this.alerttargets.values()) {
        if (v.isValid()) {
          const dist = deer.getPosition().distanceToSquared(v.getPosition());
          if (dist < closest_dist) {
            closest_dist = dist;
            closest = v;
          }
        }
      }
      return closest;
    },
  );

  /** Lua 279-281. */
  HerdHasAlertTarget = luaFunction('HerdHasAlertTarget', (): boolean => this.alerttargets.size > 0);

  // Not ported (Lua 283-290): IsAHerdAlertTarget, which nothing calls.

  /** Lua 292-303. */
  OnSave(): DeerHerdingSave | undefined {
    if (this.herdspawner === undefined) {
      return undefined;
    }

    const { herdhomelocation, herdlocation, grazetimer, isgrazing } = this;
    return {
      ...(herdhomelocation === undefined ? {} : { herdhomelocation: { x: herdhomelocation.x, z: herdhomelocation.z } }),
      herdlocation: { x: herdlocation.x, z: herdlocation.z },
      grazetimer,
      isgrazing,
    };
  }

  /** Lua 305-312. */
  OnLoad(data: DeerHerdingSave | undefined): void {
    if (data !== undefined) {
      this.herdlocation = new Vector3(data.herdlocation.x, 0, data.herdlocation.z);
      this.herdhomelocation = data.herdhomelocation && new Vector3(data.herdhomelocation.x, 0, data.herdhomelocation.z);
      this.grazetimer = data.grazetimer;
      this.isgrazing = data.isgrazing;
    }
  }

  /** Lua 314-318: LoadPostPass, with TheWorld.components.deerherdspawner. */
  LoadPostPass(deerherdspawner: Pick<DeerHerdSpawner, 'GetDeer'>): void {
    if (this.herdspawner === undefined) {
      this.herdspawner = deerherdspawner;
    }
  }
}
