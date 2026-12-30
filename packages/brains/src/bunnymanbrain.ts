import { ItemEntity } from '@dontstarve-web/inventory';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { BUNNYMAN_CONFIG as CONFIG } from '../../prefab/src/generated/bunnyman.schema';
import type { BunnymanInstance as Inst } from '../../prefab/src/bunnyman';
import { luaFunction } from '../../componets/src/luaTrace';
import { Brain } from './brain';
import { PanicWhenScared, ShouldAvoidElectricFence } from './braincommon';
import { BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow } from '../../behaviours/src/follow';
import { Leash } from '../../behaviours/src/leash';
import { Panic } from '../../behaviours/src/panic';
import { AvoidElectricFence } from '../../behaviours/src/avoidelectricfence';
import { RunAway } from '../../behaviours/src/runaway';
import { Wander } from '../../behaviours/src/wander';
import type { BrainEntity } from '../../behaviours/src/types';
import { FindEntity } from '../../behaviours/src/simutil';
const config = CONFIG.brain['brains/bunnymanbrain.lua'];

// Lua 40-54
const GetTraderFn = luaFunction('GetTraderFn', (inst: Inst) =>
  FindEntity(inst, config.TRADE_DIST * WORLD_SCALE, player => KeepTraderFn(inst, player), ['player']),
);
const KeepTraderFn = luaFunction('KeepTraderFn', (inst: Inst, target: BrainEntity) =>
  inst.components.trader.IsTryingToTradeWithMe(
    target as Parameters<typeof inst.components.trader.IsTryingToTradeWithMe>[0],
  ),
);
// Lua 56-92
const FindFoodAction = luaFunction('FindFoodAction', (inst: Inst) => {
  if (inst.sg.hasStateTag('busy')) {
    return;
  }
  const { inventory, eater } = inst.components;
  let target = inventory.FindItem(item => eater.CanEat(item));
  if (!target) {
    const time_since_eat = eater.TimeSinceLastEating();
    if (time_since_eat === undefined || time_since_eat > 2 * CONFIG.tuning.PIG_MIN_POOP_PERIOD) {
      const noveggie = time_since_eat !== undefined && time_since_eat < CONFIG.tuning.PIG_MIN_POOP_PERIOD * 4;
      const found = FindEntity(
        inst,
        config.SEE_FOOD_DIST * WORLD_SCALE,
        item => {
          if (!(item instanceof ItemEntity)) {
            return false;
          }
          const p = item.getPosition();
          return (
            // conventions-allow prefab-id-branch: Lua FindFoodAction excludes mandrake.
            item.prefab !== 'mandrake' &&
            !!item.components.edible &&
            (!noveggie || item.components.edible.foodtype === 'MEAT') &&
            eater.CanEat(item) &&
            item.GetTimeAlive() >= 8 &&
            inst.world.isAboveGroundAtPoint(p.x, p.y, p.z)
          );
        },
        undefined,
        ['INLIMBO', 'outofreach'],
      );
      if (found instanceof ItemEntity) {
        target = found;
      }
    }
  }
  return target && CreateBufferedAction(inst, target, 'EAT');
});
// Lua 94-100
const HasValidHome = luaFunction('HasValidHome', (inst: Inst) => {
  const home = inst.components.homeseeker?.home;
  return !!home && home.isValid() && !home.components.burnable?.IsBurning() && !home.hasTag('burnt');
});
const GetLeader = luaFunction('GetLeader', (inst: Inst) => inst.components.follower.GetLeader());
// Lua 106-113
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst) => {
  if (!GetLeader(inst) && !inst.components.combat.target && HasValidHome(inst)) {
    return CreateBufferedAction(inst, inst.components.homeseeker?.home, 'GOHOME');
  }
  return undefined;
});
// Lua 115-122
const IsHomeOnFire = luaFunction('IsHomeOnFire', (inst: Inst) => {
  const home = inst.components.homeseeker?.home;
  return (
    !!home &&
    !!home.components.burnable?.IsBurning() &&
    inst.getPosition().distanceToSquared(home.getPosition()) < (20 * WORLD_SCALE) ** 2
  );
});
const GetHomePos = luaFunction('GetHomePos', (inst: Inst) =>
  HasValidHome(inst) ? inst.components.homeseeker?.GetHomePos() : undefined,
);
const GetNoLeaderHomePos = luaFunction('GetNoLeaderHomePos', (inst: Inst) =>
  GetLeader(inst) ? undefined : GetHomePos(inst),
);
// Not ported (Lua 136-151): FindNearbyScarer, never referenced by OnStart.
export class BunnymanBrain extends Brain<Inst> {
  protected override OnStart() {
    OnStart(this);
  }
}
const OnStart = luaFunction('BunnymanBrain:OnStart', (self: BunnymanBrain) => {
  const inst = self.inst;
  // Lua 163-196. ChattyNode speech wrappers are not ported; keep the underlying priority and actions.
  const root = new PriorityNode(
    [
      PanicWhenScared(inst, 0.25),
      WhileNode(() => !!inst.components.hauntable.panic, 'PanicHaunted', new Panic(inst)),
      WhileNode(() => !!inst.components.health.takingfiredamage, 'OnFire', new Panic(inst)),
      WhileNode(() => ShouldAvoidElectricFence(inst), 'Shocked', new AvoidElectricFence(inst)),
      WhileNode(
        () => inst.components.health.GetPercent() < CONFIG.tuning.BUNNYMAN_PANIC_THRESH,
        'LowHealth',
        new RunAway(inst, 'scarytoprey', config.SEE_PLAYER_DIST * WORLD_SCALE, config.STOP_RUN_DIST * WORLD_SCALE),
      ),
      new ChaseAndAttack(inst, config.MAX_CHASE_TIME, config.MAX_CHASE_DIST * WORLD_SCALE),
      // Not ported (Lua 155-160): hunterparams seeequipped, the shared RunAway implementation only searches ground entities.
      new RunAway(
        inst,
        { tags: ['manrabbitscarer'], notags: ['NOCLICK'] },
        CONFIG.tuning.RABBITKINGSPEAR_SCARE_RADIUS * WORLD_SCALE,
        (CONFIG.tuning.RABBITKINGSPEAR_SCARE_RADIUS + 6) * WORLD_SCALE,
      ),
      WhileNode(() => IsHomeOnFire(inst), 'OnFire', new Panic(inst)),
      WhileNode(
        () => inst.acidRain?.value === true,
        'IsAcidRaining',
        new DoAction(inst, () => GoHomeAction(inst), 'go home', true),
      ),
      new FaceEntity(
        inst,
        () => GetTraderFn(inst),
        (_, target) => KeepTraderFn(inst, target),
      ),
      new DoAction(inst, () => FindFoodAction(inst)),
      new Follow(
        inst,
        () => GetLeader(inst),
        config.MIN_FOLLOW_DIST * WORLD_SCALE,
        config.TARGET_FOLLOW_DIST * WORLD_SCALE,
        config.MAX_FOLLOW_DIST * WORLD_SCALE,
      ),
      WhileNode(
        () => !inst.beardlord && inst.world.isDay,
        'IsDay',
        new DoAction(inst, () => GoHomeAction(inst), 'go home', true),
      ),
      new Leash(
        inst,
        () => GetNoLeaderHomePos(inst),
        config.LEASH_MAX_DIST * WORLD_SCALE,
        config.LEASH_RETURN_DIST * WORLD_SCALE,
      ),
      new Wander(inst, () => GetNoLeaderHomePos(inst), config.MAX_WANDER_DIST * WORLD_SCALE),
    ],
    0.5,
  );
  self.bt = new BT(inst, root);
});
