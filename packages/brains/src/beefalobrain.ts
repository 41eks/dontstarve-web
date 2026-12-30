import { Brain } from './brain';
import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { FaceEntity, type FaceEntityInst } from '../../behaviours/src/faceentity';
import { Follow, type FollowTarget } from '../../behaviours/src/follow';
import type { BrainInst } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { GetClosestInstWithTag } from '../../behaviours/src/simutil';

/** What the brain follows: the player who holds the bell, or the bell itself. */
type BellOwner = FollowTarget & { IsOnValidGround(): boolean };
export interface BeefaloBrainInst extends FaceEntityInst {
  getPosition(): ReturnType<FollowTarget['getPosition']>;
  GetCurrentPlatform(): unknown;
  GetBeefBellOwner(): BellOwner | undefined;
  readonly components: BrainInst['components'] & {
    readonly follower: { GetLeader(): BellOwner | undefined };
    readonly locomotor: NonNullable<BrainInst['components']['locomotor']>;
  };
}

// Lua 28-30
const MIN_BUDDY_DIST = 0;
const TARGET_BUDDY_DIST = 4;
const MAX_BUDDY_DIST = 18;

// Lua 188-190
function GetLeader(inst: BeefaloBrainInst): BellOwner | undefined {
  return inst.components.follower.GetLeader();
}

/** beefalobrain.lua's passive wild-adult branch; combat, domestication and salt are unported. */
export class BeefaloBrain extends Brain {
  private readonly beefalo: BeefaloBrainInst;
  private readonly scale: number;
  constructor(inst: BeefaloBrainInst, worldScale = 1) {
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
          // Lua 216-220. The second Follow (Lua 221-229) is for a leader without the bell tag, which none ported is.
          new Follow(
            inst,
            () => {
              const bell_owner = inst.GetBeefBellOwner() ?? GetLeader(inst);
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
