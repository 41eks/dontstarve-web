import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import { ActionNode, BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack, type ChaseAndAttackInst } from '../../behaviours/src/chaseandattack';
import { Follow } from '../../behaviours/src/follow';
import { DEGREES } from '../../behaviours/src/simutil';
import type { BrainInst } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import type { Combat } from '../../componets/src/combat';
import type { KnownLocations } from '../../componets/src/knownlocations';
import type { ShadowSubmissive } from '../../componets/src/shadowsubmissive';
import { Brain } from './brain';
import { PanicTriggerShadowCreature, type ShadowCreaturePanicInst } from './braincommon';
import type { ShadowCreatureTarget } from './shadowcreaturebrain';

/** nightmarecreaturebrain.lua, in DST units. Not ported (Lua 6-8): MIN_FOLLOW / MED_FOLLOW / MAX_FOLLOW, which it never reads. */
const HARASS_MIN = 0;
const HARASS_MED = 4;
const HARASS_MAX = 5;

export type NightmareCreatureBrainInst = BrainInst &
  ShadowCreaturePanicInst &
  ChaseAndAttackInst & {
    getPosition(): Vector3;
    ForceFacePoint(point: Vector3): void;
    GetCurrentPlatform(): unknown;
    readonly sg?: { hasStateTag(tag: string): boolean; readonly stateName: string };
    readonly components: BrainInst['components'] & {
      readonly combat: ChaseAndAttackInst['components']['combat'] & Pick<Combat, 'nextbattlecrytime'>;
      readonly locomotor: NonNullable<BrainInst['components']['locomotor']>;
      readonly shadowsubmissive: Pick<ShadowSubmissive, 'ShouldSubmitToTarget'>;
      readonly knownlocations: Pick<KnownLocations, 'GetLocation'>;
    };
  };

/**
 * brains/nightmarecreaturebrain.lua: attack the combat target unless it holds shadow dominance, else harass it (follow,
 * battle cry, loiter around it), else wander around the war home or home the spawner remembered.
 */
export class NightmareCreatureBrain extends Brain<NightmareCreatureBrainInst> {
  _harasstarget?: ShadowCreatureTarget;

  /** Lua 14-21. */
  private ShouldAttack(): boolean {
    const target = this.inst.components.combat.target as ShadowCreatureTarget | undefined;
    if (this.inst.components.shadowsubmissive.ShouldSubmitToTarget(target)) {
      this._harasstarget = target;
      return false;
    }
    this._harasstarget = undefined;
    return true;
  }

  /** Lua 23-27. */
  private ShouldHarass(): boolean {
    const { nextbattlecrytime } = this.inst.components.combat;
    return (
      this._harasstarget !== undefined && (nextbattlecrytime === undefined || nextbattlecrytime < this.inst.getTime())
    );
  }

  /** Lua 29-32. */
  private ShouldChaseAndHarass(): boolean {
    return (
      this.inst.components.locomotor.walkspeed < dstUnitsToWorld(5) ||
      (this._harasstarget !== undefined &&
        this._harasstarget.isValid() &&
        !this.inst.IsNear(this._harasstarget, dstUnitsToWorld(HARASS_MED)))
    );
  }

  /** Lua 34-36. */
  private GetHarassWanderDir(): number {
    const { x, y, z } = this.inst.getPosition();
    return (this._harasstarget!.GetAngleToPoint(x, y, z) - 60 + this.inst.random() * 120) * DEGREES;
  }

  /** Lua 42-64. */
  protected override OnStart(): void {
    const inst = this.inst;
    const root = new PriorityNode(
      [
        PanicTriggerShadowCreature(inst),
        WhileNode(() => this.ShouldAttack(), 'Attack', new ChaseAndAttack(inst, 40)),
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
          () => this._harasstarget !== undefined,
          'LoiterAndHarass',
          new Wander(
            inst,
            () => this._harasstarget!.getPosition(),
            dstUnitsToWorld(20),
            { minwaittime: 0, randwaittime: 0.3 },
            () => this.GetHarassWanderDir(),
          ),
        ),
        new Wander(
          inst,
          () =>
            inst.components.knownlocations.GetLocation('war_home') ??
            inst.components.knownlocations.GetLocation('home'),
          dstUnitsToWorld(20),
        ),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }
}
