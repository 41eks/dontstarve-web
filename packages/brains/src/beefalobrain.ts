import { Brain } from './brain';
import { AttackWall } from '../../behaviours/src/attackwall';
import { BT, IfNode, PriorityNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow, type FollowTarget } from '../../behaviours/src/follow';
import { Wander } from '../../behaviours/src/wander';
import { GetClosestInstWithTag } from '../../behaviours/src/simutil';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BeefaloInstance as Inst } from '../../prefab/src/beefalo';
import { BEEFALO_CONFIG } from '../../prefab/src/generated/beefalo.schema';
import { ElectricFencePanicTrigger, IpecacsyrupPanicTrigger, PanicTrigger } from './braincommon';

/** What the brain follows: the player who holds the bell, or the bell itself. */
type BellOwner = FollowTarget & { IsOnValidGround(): boolean };
// Lua 24
const { MAX_CHASE_TIME } = BEEFALO_CONFIG.brainConstants;

// Lua 28-30
const MIN_BUDDY_DIST = 0;
const TARGET_BUDDY_DIST = 4;
const MAX_BUDDY_DIST = 18;

// Lua 188-190
function GetLeader(inst: Inst): BellOwner | undefined {
  return inst.components.follower.GetLeader() as BellOwner | undefined;
}

/** beefalobrain.lua's wild-adult branch; naming, hitching, domestication and salt are unported. */
export class BeefaloBrain extends Brain {
  private readonly beefalo: Inst;
  private readonly scale: number;
  constructor(inst: Inst, worldScale = 1) {
    super(inst);
    this.beefalo = inst;
    this.scale = worldScale;
  }

  protected override OnStart(): void {
    const inst = this.beefalo,
      scale = this.scale;
    this.bt = new BT(
      inst,
      new PriorityNode(
        [
          // Lua 203-208. Not ported (Lua 210-218): being named and hitched.
          PanicTrigger(inst),
          ElectricFencePanicTrigger(inst),
          IpecacsyrupPanicTrigger(inst),
          IfNode(
            luaFunction('hastarget', () => inst.components.combat.target !== undefined),
            'hastarget',
            new AttackWall(inst),
          ),
          new ChaseAndAttack(inst, MAX_CHASE_TIME),
          // Lua 216-220. The second Follow (Lua 221-229) is for a leader without the bell tag, which none ported is.
          new Follow(
            inst,
            () => {
              const bell_owner = (inst.GetBeefBellOwner() as BellOwner | undefined) ?? GetLeader(inst);
              return bell_owner?.IsOnValidGround() && !bell_owner.hasTag('pocketdimension_container')
                ? bell_owner
                : undefined;
            },
            MIN_BUDDY_DIST * scale,
            TARGET_BUDDY_DIST * scale,
            MAX_BUDDY_DIST * scale,
            true,
          ),
          new FaceEntity(
            inst,
            () => {
              const target = GetClosestInstWithTag(['player'], inst, 4 * scale);
              return target && !target.hasTag('notarget') && !target.hasTag('playerghost') ? target : undefined;
            },
            (_inst, target) =>
              inst.isValid() &&
              !target.hasTag('notarget') &&
              !target.hasTag('playerghost') &&
              inst.IsNear(target, 6 * scale),
          ),
          new Wander(
            inst,
            () => inst.components.knownlocations?.GetLocation('herd'),
            () => (inst.world.isDay ? 20 : 5) * scale,
            undefined,
            undefined,
            undefined,
            { wander_dist: 12 * scale },
          ),
        ],
        0.25,
      ),
    );
  }
}
