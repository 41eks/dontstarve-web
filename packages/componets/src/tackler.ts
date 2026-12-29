import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { DEGREES } from '../../behaviours/src/simutil';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { Combat } from './combat';
import type { WorkAction } from './workable';
import { TheSim } from '../../prefab/src/TheSim';

/** TheWorld.Map as CheckEdge reads it. */
export interface TacklerMap {
  /** Map:IsAboveGroundAtPoint(x, 0, z): land, not ocean or void. */
  IsAboveGroundAtPoint(point: ReadonlyVector3): boolean;
  /** Map:IsGroundTargetBlocked(pt): a hole such as a sinkhole. */
  IsGroundTargetBlocked(point: ReadonlyVector3): boolean;
}

export type TacklerInst = PrefabInstance & { readonly components: { readonly combat?: Combat } };
export type OnStartTackleFn<Inst> = (inst: Inst) => boolean | undefined;
export type OnTackleHitFn<Inst> = (inst: Inst, other: PrefabInstance) => void;

const edgePoint = new Vector3();

/** Lua 149-154. `rot` is in degrees; the lengths are in world units. */
function _CheckEdge(map: TacklerMap, x: number, z: number, dist: number, rot: number): boolean {
  // Lua 150-152
  rot = rot * DEGREES;
  x = x + Math.cos(rot) * dist;
  z = z - Math.sin(rot) * dist;
  // Lua 153
  edgePoint.set(x, 0, z);
  return !map.IsAboveGroundAtPoint(edgePoint) || map.IsGroundTargetBlocked(edgePoint);
}

/**
 * Lua 1-18: components/tackler.lua `Tackler`: a charge that works what it runs into and tramples creatures. `GetHeading`
 * is Transform:GetRotation(), the player's logical heading in degrees.
 */
export class Tackler<Inst extends TacklerInst = TacklerInst> {
  readonly inst: Inst;
  private readonly GetHeading: () => number;
  private readonly GetMap: () => TacklerMap | undefined;
  private onstarttacklefn?: OnStartTackleFn<Inst>;
  // Lua 4: collisions
  private distance = dstUnitsToWorld(0.5);
  private radius = dstUnitsToWorld(0.75);
  private structure_damage_mult = 2;
  private readonly work_actions = new Map<WorkAction, number>();
  private readonly collide_tags = ['_combat'];
  // Lua 10-13: PVP is never enabled.
  private readonly no_collide_tags = ['NPC_workable', 'DIG_workable', 'FX', 'NOCLICK', 'DECOR', 'INLIMBO', 'player'];
  private oncollidefn?: OnTackleHitFn<Inst>;
  private ontramplefn?: OnTackleHitFn<Inst>;
  // Lua 16: edge
  private edgedistance = dstUnitsToWorld(5);

  constructor(inst: Inst, GetHeading: () => number, GetMap: () => TacklerMap | undefined) {
    // Lua 2
    this.inst = inst;
    this.GetHeading = GetHeading;
    this.GetMap = GetMap;
  }

  /** Lua 20-22. */
  SetOnStartTackleFn(fn: OnStartTackleFn<Inst> | undefined): void {
    this.onstarttacklefn = fn;
  }

  /** Lua 24-26. */
  StartTackle(): boolean {
    return this.onstarttacklefn?.(this.inst) ?? false;
  }

  /** Lua 28-30, in world units. */
  SetDistance(distance: number): void {
    this.distance = distance;
  }

  /** Lua 32-34, in world units. */
  SetRadius(radius: number): void {
    this.radius = radius;
  }

  /** Lua 36-38. */
  SetStructureDamageMultiplier(mult: number): void {
    this.structure_damage_mult = mult;
  }

  /** Lua 40-47. */
  AddWorkAction(action: WorkAction, amount = 1): void {
    // Lua 41-43
    if (!this.work_actions.has(action)) {
      this.collide_tags.push(`${action}_workable`);
    }
    // Lua 42, 45
    this.work_actions.set(action, amount);
  }

  /** Lua 49-51. */
  SetOnCollideFn(fn: OnTackleHitFn<Inst> | undefined): void {
    this.oncollidefn = fn;
  }

  /** Lua 53-55. */
  SetOnTrampleFn(fn: OnTackleHitFn<Inst> | undefined): void {
    this.ontramplefn = fn;
  }

  /** The conditions Lua 81-87 and 121-126 share. Not ported: inst.TargetForceAttackOnly, which no player has. */
  private CanHit(v: PrefabInstance): boolean {
    const { combat } = this.inst.components;
    return (
      v.components.combat !== undefined &&
      v.components.health !== undefined &&
      !v.components.health.IsDead() &&
      combat !== undefined &&
      combat.CanTarget(v) &&
      !combat.IsAlly(v)
    );
  }

  /** Lua 57-139. */
  CheckCollision(ignores?: Set<PrefabInstance>): boolean {
    // Lua 58-61
    const pos = this.inst.getPosition();
    const angle = this.GetHeading() * DEGREES;
    const pos1 = new Vector3(pos.x + Math.cos(angle) * this.distance, 0, pos.z - Math.sin(angle) * this.distance);
    // Lua 62-65
    let target: PrefabInstance | undefined;
    let targetdist = Infinity;
    let targetworkable = false;
    const trample: { readonly inst: PrefabInstance; readonly dist: number }[] = [];
    // Lua 66
    for (const v of TheSim.FindEntities(
      pos1.x,
      pos1.y,
      pos1.z,
      this.radius + dstUnitsToWorld(3),
      undefined,
      this.no_collide_tags,
      this.collide_tags,
    )) {
      // Lua 67
      if (v === this.inst || ignores?.has(v)) {
        continue;
      }
      // Lua 68-71
      const pos2 = v.getPosition();
      const r = v.getPhysicsRadius(0);
      if (pos1.distanceToSquared(pos2) >= (this.radius + r) ** 2) {
        continue;
      }
      // Lua 72-73
      const d = Math.sqrt(pos2.distanceToSquared(pos)) - r;
      if (d >= targetdist) {
        continue;
      }
      // Lua 74-77
      const { workable } = v.components;
      const action = workable?.CanBeWorked() ? workable.GetWorkAction() : undefined;
      if (action !== undefined && this.work_actions.has(action) && !v.hasTag('smallcreature')) {
        // Lua 78-80
        target = v;
        targetdist = d;
        targetworkable = true;
      } else if (this.CanHit(v)) {
        if (v.hasTag('structure')) {
          // Lua 90-92
          target = v;
          targetdist = d;
          targetworkable = false;
        } else {
          // Lua 94
          trample.push({ inst: v, dist: d });
        }
      }
    }

    // Lua 102
    if (target !== undefined) {
      // Lua 103-108
      ignores?.add(target);
      this.oncollidefn?.(this.inst, target);
      if (targetworkable) {
        // Lua 110
        const workable = target.components.workable!;
        workable.WorkedBy(this.inst, this.work_actions.get(workable.GetWorkAction()!));
      } else {
        // Lua 112-114
        const combat = this.inst.components.combat!;
        combat.externaldamagemultipliers.SetModifier(this.inst, this.structure_damage_mult, 'tackler');
        combat.DoAttack(target);
        combat.externaldamagemultipliers.RemoveModifier(this.inst, 'tackler');
      }
    }

    // Lua 118-136
    for (const v of trample) {
      if (v.dist < targetdist && v.inst.isValid() && this.CanHit(v.inst)) {
        ignores?.add(v.inst);
        this.ontramplefn?.(this.inst, v.inst);
        this.inst.components.combat!.DoAttack(v.inst);
      }
    }
    // Lua 138
    return target !== undefined;
  }

  /** Lua 141-143, in world units. */
  SetEdgeDistance(distance: number): void {
    this.edgedistance = distance;
  }

  // Not ported (Lua 145-147): NoHoles, which the module does not call.
  //   local function NoHoles(pt)
  //     return not TheWorld.Map:IsGroundTargetBlocked(pt)
  //   end

  /** Lua 156-163: only true if it detects an edge at all 3 angles. */
  CheckEdge(): boolean {
    const map = this.GetMap();
    if (map === undefined) {
      return false;
    }
    // Lua 157-158
    const { x, z } = this.inst.getPosition();
    const rot = this.GetHeading();
    // Lua 160-162
    return (
      _CheckEdge(map, x, z, this.edgedistance, rot) &&
      _CheckEdge(map, x, z, this.edgedistance, rot + 30) &&
      _CheckEdge(map, x, z, this.edgedistance, rot - 30)
    );
  }
}
