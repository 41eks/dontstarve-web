import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import { ActionNode, BT, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack, type ChaseAndAttackInst } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { Follow, type FollowTarget } from '../../behaviours/src/follow';
import { DEGREES } from '../../behaviours/src/simutil';
import type { BrainInst } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import type { Combat, CombatInst } from '../../componets/src/combat';
import type { ShadowDominanceTarget, ShadowSubmissive } from '../../componets/src/shadowsubmissive';
import { Brain } from './brain';
import { PanicTriggerShadowCreature, type ShadowCreaturePanicInst } from './braincommon';

/** shadowcreaturebrain.lua, in DST units. */
const MIN_FOLLOW = 5;
const MED_FOLLOW = 15;
const MAX_FOLLOW = 30;

const HARASS_MIN = 0;
const HARASS_MED = 4;
const HARASS_MAX = 5;

/** A combat target the brain harasses: Follow and Wander follow it, and the submission test reads its dominance. */
export type ShadowCreatureTarget = FollowTarget &
  CombatInst &
  ShadowDominanceTarget & {
    GetAngleToPoint(x: number, y: number, z: number): number;
  };

export type ShadowCreatureBrainInst = BrainInst &
  ShadowCreaturePanicInst &
  ChaseAndAttackInst & {
    getPosition(): Vector3;
    GetCurrentPlatform(): unknown;
    ForceFacePoint(point: Vector3): void;
    /** inst:ListenForEvent("onremove", fn, target) for the followed player. */
    ListenForEvent(name: 'onremove', fn: () => void, source: FollowTarget): () => void;
    readonly sg?: { hasStateTag(tag: string): boolean; readonly stateName: string };
    /** shadowcreaturespawner's player the creature was spawned for; nothing spawns one with it yet. */
    readonly spawnedforplayer?: FollowTarget;
    /** shadowcreature.lua: terrorbeak follows its target to sea only in a world with an ocean. */
    readonly followtosea?: boolean;
    /** TheWorld.Map:IsVisualGroundAtPoint, for targetatsea. */
    IsVisualGroundAtPoint?(point: Vector3): boolean;
    readonly components: BrainInst['components'] & {
      readonly combat: ChaseAndAttackInst['components']['combat'] & Pick<Combat, 'nextbattlecrytime'>;
      readonly locomotor: NonNullable<BrainInst['components']['locomotor']>;
      readonly shadowsubmissive: Pick<ShadowSubmissive, 'ShouldSubmitToTarget'>;
    };
  };

/**
 * brains/shadowcreaturebrain.lua: attack the combat target unless it holds shadow dominance, else harass it (follow,
 * battle cry, loiter around it), else follow and wander around the player the creature was spawned for.
 */
export class ShadowCreatureBrain extends Brain<ShadowCreatureBrainInst> {
  mytarget?: FollowTarget;
  private stopListening?: () => void;
  _harasstarget?: ShadowCreatureTarget;

  SetTarget(target: FollowTarget | undefined): void {
    if (target !== undefined && !target.isValid()) {
      target = undefined;
    }
    if (target !== this.mytarget) {
      this.stopListening?.();
      this.stopListening = undefined;
      if (target !== undefined) {
        this.stopListening = this.inst.ListenForEvent(
          'onremove',
          () => {
            this.mytarget = undefined;
          },
          target,
        );
      }
      this.mytarget = target;
    }
  }

  protected override OnStop(): void {
    this.SetTarget(undefined);
  }

  private ShouldAttack(): boolean {
    const target = this.inst.components.combat.target as ShadowCreatureTarget | undefined;
    if (this.inst.components.shadowsubmissive.ShouldSubmitToTarget(target)) {
      this._harasstarget = target;
      return false;
    }
    this._harasstarget = undefined;
    return true;
  }

  private ShouldHarass(): boolean {
    const { nextbattlecrytime } = this.inst.components.combat;
    return (
      this._harasstarget !== undefined &&
      this._harasstarget.isValid() &&
      (nextbattlecrytime === undefined || nextbattlecrytime < this.inst.getTime())
    );
  }

  private ShouldChaseAndHarass(): boolean {
    return (
      this.inst.components.locomotor.walkspeed < dstUnitsToWorld(5) ||
      !this.inst.IsNear(this._harasstarget!, dstUnitsToWorld(HARASS_MED))
    );
  }

  private GetHarassWanderDir(): number {
    const { x, y, z } = this.inst.getPosition();
    return (this._harasstarget!.GetAngleToPoint(x, y, z) - 60 + this.inst.random() * 120) * DEGREES;
  }

  private targetatsea(): boolean {
    const target = this.inst.components.combat.target;
    return (
      target !== undefined &&
      this.inst.followtosea === true &&
      !(this.inst.IsVisualGroundAtPoint?.(target.getPosition()) ?? true)
    );
  }

  private teleport(): void {
    this.inst.PushEvent('teleport_to_sea');
  }

  protected override OnStart(): void {
    const inst = this.inst;
    // The brain is restarted when we wake up. The player may be gone by then
    this.SetTarget(inst.spawnedforplayer);

    const root = new PriorityNode(
      [
        PanicTriggerShadowCreature(inst),
        IfNode(
          () => this.targetatsea(),
          'target on land',
          new DoAction(inst, () => {
            this.teleport();
            return undefined;
          }),
        ),
        WhileNode(() => this.ShouldAttack(), 'Attack', new ChaseAndAttack(inst, 100)),
        WhileNode(
          () => this.ShouldHarass(),
          'Harass',
          new PriorityNode(
            [
              WhileNode(
                () => this.ShouldChaseAndHarass(),
                'ChaseAndHarass',
                new Follow(
                  inst,
                  () => this._harasstarget,
                  dstUnitsToWorld(HARASS_MIN),
                  dstUnitsToWorld(HARASS_MED),
                  dstUnitsToWorld(HARASS_MAX),
                ),
              ),
              new ActionNode(() => {
                inst.components.combat.BattleCry();
                if (inst.sg?.stateName === 'taunt') {
                  inst.ForceFacePoint(this._harasstarget!.getPosition());
                }
              }),
            ],
            0.25,
          ),
        ),
        WhileNode(
          () => this._harasstarget !== undefined && this._harasstarget.isValid(),
          'LoiterAndHarass',
          new Wander(
            inst,
            () => this._harasstarget!.getPosition(),
            dstUnitsToWorld(20),
            { minwaittime: 0, randwaittime: 0.3 },
            () => this.GetHarassWanderDir(),
          ),
        ),
        new Follow(
          inst,
          () => this.mytarget,
          dstUnitsToWorld(MIN_FOLLOW),
          dstUnitsToWorld(MED_FOLLOW),
          dstUnitsToWorld(MAX_FOLLOW),
        ),
        new Wander(inst, () => this.mytarget?.getPosition(), dstUnitsToWorld(20)),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }
}
