import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AvoidElectricFence } from '../../behaviours/src/avoidelectricfence';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Leash } from '../../behaviours/src/leash';
import { StandStill } from '../../behaviours/src/standstill';
import { BT, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { DoAction } from '../../behaviours/src/doaction';
import { Panic } from '../../behaviours/src/panic';
import { RunAway } from '../../behaviours/src/runaway';
import { Wander } from '../../behaviours/src/wander';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { luaFunction } from '../../componets/src/luaTrace';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { CarratInstance as Inst } from '../../prefab/src/carrat';
import { CARRAT_CONFIG } from '../../prefab/src/generated/carrat.schema';
import { Brain } from './brain';
import { ShouldAvoidElectricFence } from './braincommon';
import { TheSim } from '../../prefab/src/TheSim';

const { brain } = CARRAT_CONFIG;
const avoid = dstUnitsToWorld(brain.AVOID_PLAYER_DIST);

// Lua 28-41
const racing_get_checkpoint = luaFunction(
  'racing_get_checkpoint',
  (inst: Inst) => inst.components.yotc_racecompetitor?.next_checkpoint,
);
const racing_get_checkpoint_pt = luaFunction('racing_get_checkpoint_pt', (inst: Inst) => {
  const { yotc_racestats: stats, yotc_racecompetitor: racer } = inst.components;
  if (racer && (!stats || (stats.GetSpeedModifier() === 0 && !racer.walkspeechdone))) {
    racer.walkspeechdone = true;
    inst.PushEvent('carrat_error_walking');
  }
  return racing_get_checkpoint(inst)?.getPosition();
});
// Lua 43-60
const get_race_direction = luaFunction('get_race_direction', (inst: Inst) => {
  const dest = racing_get_checkpoint_pt(inst);
  if (!dest) {
    return;
  }
  const point = inst.getPosition();
  const direction_stat = inst.components.yotc_racestats?.GetDirectionModifier() ?? 0;
  const { YOTC_RACER_DIRECTION_BAD: bad, YOTC_RACER_DIRECTION_GOOD: good } = CARRAT_CONFIG.race;
  const delta_heading = bad + (good - bad) * direction_stat;
  const heading = -Math.atan2(dest.z - point.z, dest.x - point.x);
  return heading + ((inst.random() * 2 - 1) * delta_heading * Math.PI) / 180;
});
// Lua 62-82
const is_racecompetitor = luaFunction(
  'is_racecompetitor',
  (inst: Inst) => inst.components.yotc_racecompetitor !== undefined,
);
const is_waiting_for_race_to_start = luaFunction(
  'is_waiting_for_race_to_start',
  (inst: Inst) => inst.components.yotc_racecompetitor?.racestate === 'prerace',
);
const get_trainer = luaFunction('get_trainer', (inst: Inst) =>
  inst.components.entitytracker?.GetEntity('yotc_trainer'),
);
const get_nearby_trainer_pt = luaFunction('get_nearby_trainer_pt', (inst: Inst) => {
  const trainer = get_trainer(inst);
  if (trainer && inst.IsNear(trainer, dstUnitsToWorld(CARRAT_CONFIG.race.YOTC_RACER_TRAINER_DIST))) {
    return trainer.getPosition();
  }
  return undefined;
});

// Lua 84-89
const edible = luaFunction('edible', (inst: Inst, item: PrefabInstance) => {
  const point = item.getPosition();
  return (
    inst.components.eater.CanEat(item) &&
    !!item.components.bait &&
    !item.hasTag('planted') &&
    item.components.inventoryitem?.owner == null &&
    inst.world.isAboveGroundAtPoint(point.x, point.y, point.z) &&
    item.GetCurrentPlatform() === inst.GetCurrentPlatform()
  );
});

// Lua 93-151. FindEntities returns nearest first. Threats screen the food even when too far to trigger RunAway.
const eat_food_action = luaFunction('eat_food_action', (inst: Inst) => {
  if (!inst?.isValid()) {
    return;
  }
  const { x, y, z } = inst.getPosition();
  const ents_nearby = TheSim.FindEntities(x, y, z, dstUnitsToWorld(brain.SEE_BAIT_DIST) + avoid, undefined, [
    'INLIMBO',
    'outofreach',
  ]);
  const foods: PrefabInstance[] = [],
    scaries: PrefabInstance[] = [];
  for (const ent of ents_nearby) {
    if (ent !== inst && ent.IsVisible()) {
      if (ent.hasTag('scarytoprey')) {
        scaries.push(ent);
      } else if (edible(inst, ent)) {
        foods.push(ent);
      }
    }
  }
  if (!foods.length) {
    return;
  }
  let target: PrefabInstance | undefined;
  if (!scaries.length) {
    target = foods[0];
  } else {
    for (const food of foods) {
      let scary_thing_nearby = false;
      for (const scary_thing of scaries) {
        if (food.GetDistanceSqToPoint(scary_thing.getPosition()) < avoid * avoid) {
          scary_thing_nearby = true;
          break;
        }
      }
      if (!scary_thing_nearby) {
        target = food;
        break;
      }
    }
  }
  if (target) {
    const validfn = luaFunction('validfn', () => target.components.inventoryitem?.owner == null);
    return CreateBufferedAction(inst, target, 'EAT', undefined, undefined, validfn);
  }
  return undefined;
});

// Lua 156-169
const returntobeefalo = luaFunction('returntobeefalo', (inst: Inst) => {
  if (inst.beefalo_carrat) {
    const { x, y, z } = inst.getPosition();
    const [target] = TheSim.FindEntities(x, y, z, dstUnitsToWorld(20), ['beefalo'], ['baby', 'HasCarrat']);
    if (target) {
      return CreateBufferedAction(inst, target, 'GOHOME');
    }
  }
  return undefined;
});

export class CarratBrain extends Brain<Inst> {
  // Lua 171-230
  protected override OnStart() {
    const inst = this.inst;
    // Lua 172-209. The world must register a racer before these nodes can run.
    const checkpoint = () => racing_get_checkpoint_pt(inst);
    const trainer = () => get_nearby_trainer_pt(inst);
    const faceTrainer = () =>
      new FaceEntity(
        inst,
        () => get_trainer(inst),
        () => !!get_trainer(inst),
      );
    const race_brain = WhileNode(
      () => is_racecompetitor(inst),
      'Is Racing',
      new PriorityNode(
        [
          new RunAway(
            inst,
            { tags: ['scarytoprey'], notags: ['character'] },
            avoid,
            dstUnitsToWorld(brain.AVOID_PLAYER_STOP),
            // Not ported (Lua 174): RunAway fix_overhang requires FindNearbyLand.
          ),
          WhileNode(
            () => is_waiting_for_race_to_start(inst),
            'Pre-Race',
            new PriorityNode(
              [
                new Leash(inst, checkpoint, dstUnitsToWorld(2.5), dstUnitsToWorld(1.5), true),
                new FaceEntity(
                  inst,
                  () => racing_get_checkpoint(inst),
                  () => !!racing_get_checkpoint(inst),
                ),
                new StandStill(inst),
              ],
              0.1,
            ),
          ),
          WhileNode(
            () => inst.components.yotc_racecompetitor?.racestate === 'postrace',
            'Post-Race',
            new PriorityNode(
              [
                new Leash(inst, checkpoint, dstUnitsToWorld(2.5), dstUnitsToWorld(1.25), true),
                faceTrainer(),
                new StandStill(inst),
              ],
              0.1,
            ),
          ),
          WhileNode(
            () => inst.components.yotc_racecompetitor?.racestate === 'raceover',
            'Race-Over',
            new PriorityNode(
              [
                new Leash(inst, trainer, dstUnitsToWorld(2.5), dstUnitsToWorld(1.25), true),
                IfNode(
                  () => !trainer(),
                  'Trainer Is Not Nearby',
                  new Leash(inst, checkpoint, dstUnitsToWorld(2.5), dstUnitsToWorld(1.25), true),
                ),
                faceTrainer(),
                new StandStill(inst),
              ],
              0.1,
            ),
          ),
          WhileNode(
            () => inst.components.yotc_racecompetitor?.racestate === 'racing',
            'Racing',
            new PriorityNode(
              [
                WhileNode(
                  () => !!inst.components.yotc_racecompetitor?.IsStartingLate(),
                  'PanicRaceStart',
                  new Panic(inst),
                ),
                new Wander(
                  inst,
                  checkpoint,
                  dstUnitsToWorld(brain.RACE_WANDER_MAX_DIST),
                  brain.RACE_WANDER_TIMES,
                  () => get_race_direction(inst),
                  undefined,
                  {
                    // Lua 19-22
                    should_run: () =>
                      !inst.components.yotc_racestats || inst.components.yotc_racestats.GetSpeedModifier() > 0,
                    wander_dist: () => {
                      const target = inst.components.yotc_racecompetitor?.next_checkpoint;
                      return Math.max(
                        dstUnitsToWorld(2),
                        target
                          ? inst.getPosition().distanceTo(target.getPosition()) - dstUnitsToWorld(1)
                          : dstUnitsToWorld(brain.RACE_WANDER_MAX_DIST),
                      );
                    },
                  },
                ),
              ],
              0.1,
            ),
          ),
        ],
        0.1,
      ),
    );
    this.bt = new BT(
      inst,
      new PriorityNode(
        [
          WhileNode(
            () => !!inst.components.health.takingfiredamage || inst.components.burnable.IsBurning(),
            'OnFire',
            new Panic(inst),
          ),
          WhileNode(() => ShouldAvoidElectricFence(inst), 'AvoidElectricFence', new AvoidElectricFence(inst)),
          race_brain,
          WhileNode(() => !!inst.components.hauntable.panic, 'PanicHaunted', new Panic(inst)),
          new RunAway(inst, 'scarytoprey', avoid, dstUnitsToWorld(brain.AVOID_PLAYER_STOP)),
          new DoAction(inst, () => eat_food_action(inst), 'eat food'),
          new DoAction(inst, () => returntobeefalo(inst), 'go home'),
          new Wander(inst, undefined, dstUnitsToWorld(brain.MAX_WANDER_DIST)),
        ],
        brain.period,
      ),
    );
  }
}
