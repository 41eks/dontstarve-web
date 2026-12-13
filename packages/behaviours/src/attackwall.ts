import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import type { Combat, CombatInst } from '../../componets/src/combat';
import { BehaviourNode, FAILED, READY, RUNNING, SUCCESS, type BehaviourContext } from './behaviourtree';

interface Wall extends CombatInst {
  isValid(): boolean;
  IsVisible(): boolean;
}

export interface AttackWallInst extends BehaviourContext {
  readonly rotation: number;
  getPosition(): Vector3;
  getPhysicsRadius(): number;
  GetAngleToPoint(point: Vector3): number;
  isValid(): boolean;
  readonly TheSim: {
    /** The world's query returns nearby entities in distance order. */
    FindEntities(position: Vector3, radius: number, mustTags: readonly string[]): readonly Wall[];
  };
  readonly components: {
    readonly locomotor: { Stop(): void };
    readonly combat: Pick<Combat, 'CanTarget' | 'TryAttack'>;
  };
}

const ATTACKWALL_MUST_TAGS = ['wall'];

/** behaviours/attackwall.lua: choose a wall in front of the actor and ask combat to attack it. */
export class AttackWall extends BehaviourNode {
  private readonly inst: AttackWallInst;
  private target?: Wall;

  constructor(inst: AttackWallInst) {
    super('AttackWall');
    this.inst = inst;
  }

  override DBString(): string {
    return `target ${String(this.target)}`;
  }

  override Visit(): void {
    const { inst } = this;
    const { combat, locomotor } = inst.components;
    if (this.status === READY) {
      const rotation = inst.rotation;
      this.target = inst.isValid()
        ? inst.TheSim.FindEntities(
            inst.getPosition(),
            dstUnitsToWorld(1.5) + inst.getPhysicsRadius(),
            ATTACKWALL_MUST_TAGS,
          ).find(wall => {
            if (Object.is(wall, inst) || !wall.IsVisible()) {
              return false;
            }
            const delta = Math.abs((rotation - inst.GetAngleToPoint(wall.getPosition())) % 360);
            return Math.min(delta, 360 - delta) < 30 && combat.CanTarget(wall);
          })
        : undefined;

      if (this.target) {
        this.status = RUNNING;
        locomotor.Stop();
      } else {
        this.status = FAILED;
      }
    }

    if (this.status === RUNNING) {
      const target = this.target;
      if (!target?.isValid() || target.components.health?.IsDead()) {
        this.status = FAILED;
        locomotor.Stop();
      } else {
        this.status = combat.TryAttack(target) ? SUCCESS : FAILED;
        this.Sleep(1);
      }
    }
  }
}
