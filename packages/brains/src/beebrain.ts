import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FindFlower } from '../../behaviours/src/findflower';
import { Panic } from '../../behaviours/src/panic';
import { RunAway } from '../../behaviours/src/runaway';
import type { BrainEntity, Vec3 } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { SpringCombatMod } from '../../componets/src/combat';
import { GetTime } from '../../signals/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BeeInstance as Inst } from '../../prefab/src/bee';
import { BEE_CONFIG as CONFIG } from '../../prefab/src/generated/bee.schema';
import * as beecommon from './beecommon';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { FindEntity } from '../../behaviours/src/simutil';

/** brains/beebrain.lua. */

// Lua 10-16
const { MAX_CHASE_DIST, MAX_CHASE_TIME, RUN_AWAY_DIST, STOP_RUN_AWAY_DIST, MAX_WANDER_DIST_BEE_BEACON } =
  CONFIG.brains.bee;

// Lua 24-29
export const IsHomeOnFire = luaFunction('IsHomeOnFire', (inst: Inst): boolean | undefined => {
  const home = inst.components.homeseeker?.home as { components: { burnable?: { IsBurning(): boolean } } } | undefined;
  return inst.components.homeseeker && home && home.components.burnable && home.components.burnable.IsBurning();
});

// Lua 31-32
const FINDBEEBEACON_MUST_TAGS = ['beebeacon'];
const FINDBEEBEACON_CANT_TAGS = ['INLIMBO'];

// Lua 34-46
export const FindBeeBeacon = luaFunction('FindBeeBeacon', (self: BeeBrain): BrainEntity | undefined => {
  const t = GetTime();
  if (t >= self.beebeacontime) {
    self.lastbeebeacon = FindEntity(
      self.inst,
      dstUnitsToWorld(30),
      undefined,
      FINDBEEBEACON_MUST_TAGS,
      FINDBEEBEACON_CANT_TAGS,
    );
    self.beebeacontime = t + 2 + Math.random();
  } else if (
    self.lastbeebeacon !== undefined &&
    !(
      self.lastbeebeacon.isValid() &&
      self.lastbeebeacon.hasTag('beebeacon') &&
      self.inst.getPosition().distanceToSquared(self.lastbeebeacon.getPosition()) < dstUnitsToWorld(30) ** 2
    )
  ) {
    self.lastbeebeacon = undefined;
  }
  return self.lastbeebeacon;
});

// Lua 48-51
export const GetBeeBeaconPos = luaFunction('GetBeeBeaconPos', (self: BeeBrain): Vec3 | undefined => {
  const target = FindBeeBeacon(self);
  return target !== undefined ? target.getPosition() : undefined;
});

// Lua 53-55
export const GetRunAwayTarget = luaFunction('GetRunAwayTarget', (inst: Inst) => inst.components.combat.target);

/** Lua 18-22 */
export class BeeBrain extends Brain<Inst> {
  beebeacontime: number;
  lastbeebeacon?: BrainEntity;

  constructor(inst: Inst) {
    super(inst);
    this.beebeacontime = GetTime() + Math.random();
  }

  /** Lua 57-85 */
  protected override OnStart(): void {
    const inst = this.inst;
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),

        WhileNode(
          () => !inst.components.combat.HasTarget() || !inst.components.combat.InCooldown(),
          'AttackMomentarily',
          new ChaseAndAttack(inst, SpringCombatMod(MAX_CHASE_TIME), dstUnitsToWorld(SpringCombatMod(MAX_CHASE_DIST))),
        ),
        WhileNode(
          () => inst.components.combat.HasTarget() && inst.components.combat.InCooldown(),
          'Dodge',
          new RunAway(
            inst,
            { getfn: () => GetRunAwayTarget(inst) as BrainEntity | undefined },
            dstUnitsToWorld(RUN_AWAY_DIST),
            dstUnitsToWorld(STOP_RUN_AWAY_DIST),
          ),
        ),

        //ChaseAndAttack(self.inst, beecommon.MAX_CHASE_TIME),
        WhileNode(() => IsHomeOnFire(inst) === true, 'HomeOnFire', new Panic(inst)),
        IfNode(
          () => !(inst.iscaveday?.value ?? true) || !inst.IsInLight(),
          'IsNight',
          new DoAction(inst, () => beecommon.GoHomeAction(inst), 'go home', true),
        ),
        IfNode(
          () => inst.components.pollinator!.HasCollectedEnough(),
          'IsFullOfPollen',
          new DoAction(inst, () => beecommon.GoHomeAction(inst), 'go home', true),
        ),
        IfNode(
          () => inst.iswinter?.value ?? false,
          'IsWinter',
          new DoAction(inst, () => beecommon.GoHomeAction(inst), 'go home', true),
        ),

        IfNode(
          () => FindBeeBeacon(this) !== undefined,
          'bee beacon',
          new Wander(inst, () => GetBeeBeaconPos(this), dstUnitsToWorld(MAX_WANDER_DIST_BEE_BEACON)),
        ),

        new FindFlower(inst),
        new Wander(
          inst,
          () => inst.components.knownlocations.GetLocation('home'),
          dstUnitsToWorld(beecommon.MAX_WANDER_DIST),
        ),
      ],
      1,
    );

    this.bt = new BT(inst, root);
  }

  /** Lua 87-89 */
  protected override OnInitializationComplete(): void {
    this.inst.components.knownlocations.RememberLocation('home', this.inst.getPosition());
  }
}
