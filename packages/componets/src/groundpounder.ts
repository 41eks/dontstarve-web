import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { CombatInst } from './combat';
import { TheSim } from '../../prefab/src/TheSim';

const TWOPI = Math.PI * 2;

/** What a ground pound spawns: SpawnPrefab(prefab).Transform:SetPosition(position). */
export interface GroundPounderFx<Prefab extends string> {
  spawn(prefab: Prefab, position: Vector3): void;
}

/**
 * Lua 1-37: components/groundpounder.lua in ring mode: concentric rings searched one after another, whose damage is not
 * limited by combat attack range and hits a target once. Lengths are in DST units.
 */
export class GroundPounder<Prefab extends string = string> {
  readonly inst: PrefabInstance;
  // Lua 4-11
  numRings = 4;
  ringDelay = 0.2;
  initialRadius = 1;
  radiusStepDistance = 4;
  ringWidth = 3;
  pointDensity = 0.25;
  damageRings = 2;
  destructionRings = 3;
  // Lua 12: read once boats can be pushed (DestroyRing Lua 280-309).
  platformPushingRings = 2;
  // Lua 13-14
  fxRings?: number; //default to numRings
  fxRadiusOffset?: number; //ONLY supported for RingMode
  // Not ported (Lua 15): inventoryPushingRings = 0, no ported pounder pushes items.
  // Lua 16-20
  noTags: readonly string[] = ['FX', 'NOCLICK', 'DECOR', 'INLIMBO', 'groundpound_immune'];
  workefficiency?: number;
  destroyer = false;
  burner = false;
  // Lua 21-22: "groundpound_fx" and "groundpoundring_fx" by default; the latter is not ported, so the owner names both.
  groundpoundfx!: Prefab;
  groundpoundringfx!: Prefab;
  // Lua 23-24
  groundpounddamagemult = 1;
  groundpoundFn?: (inst: PrefabInstance) => void;
  private readonly fx: GroundPounderFx<Prefab>;

  constructor(inst: PrefabInstance, fx: GroundPounderFx<Prefab>) {
    // Lua 2
    this.inst = inst;
    this.fx = fx;
    // Not ported (Lua 26): self.usePointMode = true. Point mode is deprecated and no ported prefab uses it, so
    // UseRingMode (Lua 34-36) has nothing to switch.
  }

  /** Lua 38-74. */
  GetPoints(pt: Vector3): Vector3[][] {
    // Lua 39-41
    const points: Vector3[][] = [];
    let radius = this.initialRadius;
    const radiusOffset = this.fxRadiusOffset ?? 0;
    // Lua 43
    for (let i = 1; i <= this.numRings; i++) {
      // Lua 44-48
      const r = Math.max(0, radius + radiusOffset);
      let numPoints = Math.floor(TWOPI * r * this.pointDensity);
      if (i === 1 && numPoints <= 4) {
        numPoints = 1;
      }
      // Lua 50-52
      const ring: Vector3[] = [];
      points.push(ring);
      // Lua 54-65
      if (numPoints > 1) {
        for (let p = 1; p <= numPoints; p++) {
          const theta = (TWOPI / numPoints) * p;
          ring.push(
            new Vector3(pt.x + dstUnitsToWorld(r) * Math.cos(theta), 0, pt.z + dstUnitsToWorld(r) * Math.sin(theta)),
          );
        }
      } else {
        ring.push(new Vector3(pt.x, 0, pt.z));
      }
      // Lua 67
      radius = radius + this.radiusStepDistance;
    }
    // Lua 70
    return points;
  }

  // Not ported (Lua 76-184, 325-328, 383-446): DestroyPoints and OnDestroyPoints of the deprecated point mode, and
  // GroundPound_Offscreen, which the source calls deprecated and unused.

  /** Lua 186-323. */
  DestroyRing(
    pt: Vector3,
    radius: number,
    points: readonly Vector3[],
    breakobjects: boolean,
    dodamage: boolean,
    spawnfx: boolean,
    ents_hit: Set<PrefabInstance>,
  ): void {
    // Lua 187-188
    const getEnts = breakobjects || dodamage;
    const map = this.inst.worldServices?.map;
    const combat = this.inst.components.combat!;
    if (dodamage) {
      // Not ported (Lua 190, 320): combat:EnableAreaDamage; area damage is not ported, so there is none to hold back.
      // Lua 191
      combat.ignorehitrange = true;
    }
    if (getEnts) {
      // Lua 197
      const ents = TheSim.FindEntities(pt.x, pt.y, pt.z, dstUnitsToWorld(radius + this.ringWidth), [], this.noTags);
      // Lua 200-207: the nearest first, so those from i0 on are in the ring.
      const min_range_sq = dstUnitsToWorld(Math.max(0, radius - this.ringWidth)) ** 2;
      const i0 = ents.findIndex(v2 => v2.getPosition().distanceToSquared(pt) >= min_range_sq);
      const ring = i0 < 0 ? [] : ents.slice(i0);
      // Lua 209
      if (breakobjects) {
        for (const v2 of ring) {
          if (v2 !== this.inst && !v2.isRemoved) {
            const { workable } = v2.components;
            // Don't net any insects when we do work
            // Lua 214-224
            if (
              (this.destroyer || this.workefficiency !== undefined) &&
              workable !== undefined &&
              workable.CanBeWorked() &&
              workable.GetWorkAction() !== 'NET'
            ) {
              if (this.workefficiency !== undefined) {
                workable.WorkedBy(this.inst as never, this.workefficiency);
              } else {
                workable.Destroy(this.inst as never);
              }
            }
            // Lua 225-233
            const { burnable } = v2.components;
            if (
              !v2.isRemoved && //might've changed after work?
              !v2.inlimbo && //might've changed after work?
              this.burner &&
              v2.components.fueled === undefined &&
              burnable !== undefined &&
              !burnable.IsBurning() &&
              !v2.hasTag('burnt')
            ) {
              burnable.Ignite();
            }
          }
        }
      }
      // Lua 237
      if (dodamage) {
        for (const v2 of ring) {
          const target = v2 as unknown as CombatInst;
          // Lua 240-247. Not ported (Lua 247): a player's allies; no player pounds the ground yet.
          if (
            v2 !== this.inst &&
            !ents_hit.has(v2) &&
            !v2.isRemoved &&
            v2.components.health !== undefined &&
            !v2.components.health.IsDead() &&
            combat.CanTarget(target)
          ) {
            // Lua 248-249
            ents_hit.add(v2);
            combat.DoAttack(target, undefined, undefined, undefined, this.groundpounddamagemult);
          }
        }
      }
      // Not ported (Lua 253-263): pushinventoryitems, with inventoryPushingRings above.
    }

    // Not ported (Lua 268-309): pushing the boats in range; boatphysics:ApplyForce is not ported.
    //   if pushplatforms then
    //     local platform_ents = TheSim:FindEntities(pt.x, pt.y, pt.z, radius + platform_radius, WALKABLEPLATFORM_TAGS, self.noTags)
    //     p_ent.components.boatphysics:ApplyForce(normalx, normalz, 3)

    // Lua 311-317. Docks (IsDockAtPoint) are not ported.
    if (spawnfx) {
      for (const v of points) {
        if (map?.isLandTileAtPoint(v) ?? true) {
          this.fx.spawn(this.groundpoundfx, v);
        }
      }
    }
    // Lua 319-322
    if (dodamage) {
      combat.ignorehitrange = false;
    }
  }

  /** Lua 334-381. */
  GroundPound(pt: Vector3 = this.inst.getPosition(), ents_hit = new Set<PrefabInstance>()): void {
    // Lua 335: the rings go on around where it started.
    const centre = new Vector3(pt.x, pt.y, pt.z);
    // Lua 337-338
    this.fx.spawn(this.groundpoundringfx, new Vector3(centre.x, 0, centre.z));
    // Not ported (Lua 340-349): scaling the default groundpoundring_fx to the hit radius.
    // Lua 351-353
    const points = this.GetPoints(centre);
    let delay = 0;
    let radius = this.initialRadius;
    // Lua 358-378, and OnDestroyRing (Lua 330-332)
    for (let i = 1; i <= this.numRings; i++) {
      const ringRadius = radius;
      this.inst.DoTaskInTime(delay, () =>
        this.DestroyRing(
          centre,
          ringRadius,
          points[i - 1],
          i <= this.destructionRings,
          i <= this.damageRings,
          i <= (this.fxRings ?? this.numRings),
          ents_hit,
        ),
      );
      radius = radius + this.radiusStepDistance;
      delay = delay + this.ringDelay;
    }
    // Lua 380-382
    this.groundpoundFn?.(this.inst);
  }
}
