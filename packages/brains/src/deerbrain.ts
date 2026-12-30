import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { AttackWall } from '../../behaviours/src/attackwall';
import {
  ActionNode,
  BT,
  FailIfSuccessDecorator,
  PriorityNode,
  SequenceNode,
  WaitNode,
  WhileNode,
} from '../../behaviours/src/behaviourtree';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Leash } from '../../behaviours/src/leash';
import { Panic } from '../../behaviours/src/panic';
import { RunAway } from '../../behaviours/src/runaway';
import { StandStill } from '../../behaviours/src/standstill';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import type { DeerInstance as Inst } from '../../prefab/src/deer';
import { DEER_CONFIG } from '../../prefab/src/generated/deer.schema';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import { GetRandomWithVariance } from '../../prefab/src/util';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { TheWorld } from '../../prefab/src/TheWorld';

// Lua 16-23, 100. Not ported (Lua 13, 24, 52-54, 62-65): WANDER_DIST_DAY, KEEP_ALERT_DIST, GetWanderDistFn and
// ShouldMoveAsHerd, which the source's tree does not use.
const { brain: CONFIG } = DEER_CONFIG;
const SOLO_START_FACE_DIST = dstUnitsToWorld(CONFIG.soloFace.start);
const SOLO_KEEP_FACE_DIST = dstUnitsToWorld(CONFIG.soloFace.keep);
const HERD_KEEPUP_DIST = dstUnitsToWorld(CONFIG.herdKeepup);
const START_ALERT_DIST = dstUnitsToWorld(CONFIG.startAlert);
const DEER_ATTACKER_REMEMBER_DIST = dstUnitsToWorld(CONFIG.attackerRememberDistance);
const DEGREES = Math.PI / 180;

// Lua 25-29
const ResetData = luaFunction('ResetData', (inst: Inst): void => {
  if (TheWorld.components.deerherding !== undefined) {
    TheWorld.components.deerherding.SetHerdAlertTarget(inst, FindClosestPlayerToInst(inst, START_ALERT_DIST, true));
  }
});

// Lua 31-35
const GetAlertTargetFn = luaFunction('GetAlertTargetFn', (inst: Inst): BrainEntity | undefined => {
  if (inst.isValid()) {
    return TheWorld.components.deerherding!.GetClosestHerdAlertTarget(inst) as unknown as BrainEntity | undefined;
  }
  return undefined;
});

// Lua 37-41
const KeepAlertTargetFn = luaFunction('KeepAlertTargetFn', (inst: Inst, _target: BrainEntity): boolean => {
  if (inst.isValid()) {
    return TheWorld.components.deerherding!.HerdHasAlertTarget();
  }
  return false;
});

// Lua 43-45
const GetNonHerdingFaceTargetFn = luaFunction(
  'GetNonHerdingFaceTargetFn',
  (inst: Inst): BrainEntity | undefined =>
    FindClosestPlayerToInst(inst, SOLO_START_FACE_DIST, true) as unknown as BrainEntity | undefined,
);

// Lua 47-50
const KeepNonHerdingFaceTargetFn = luaFunction(
  'KeepNonHerdingFaceTargetFn',
  (inst: Inst, target: BrainEntity): boolean =>
    !target.hasTag('notarget') && inst.IsNear(target as never, SOLO_KEEP_FACE_DIST),
);

/** herdpt + offset * scale, or nothing while the deer has no place in the herd. */
function herdLocation(inst: Inst, scale: number): Vector3 | undefined {
  const herdpt = TheWorld.components.deerherding!.herdlocation;
  const offset = inst.components.knownlocations.GetLocation('herdoffset');
  return offset && new Vector3(offset.x, offset.y, offset.z).multiplyScalar(scale).add(herdpt);
}

// Lua 56-60
const GetLocationInHerd = luaFunction('GetLocationInHerd', (inst: Inst): Vector3 | undefined => herdLocation(inst, 1));

// Lua 67-71
const GetGrazingLocation = luaFunction('GetGrazingLocation', (inst: Inst): Vector3 | undefined =>
  herdLocation(inst, 2),
);

// Lua 73-76
const GetGrazingAngle = luaFunction('GetGrazingAngle', (inst: Inst): number => {
  const offset = inst.components.knownlocations.GetLocation('herdoffset')!;
  return GetRandomWithVariance(Math.atan2(offset.z, offset.x), 66 * DEGREES);
});

// Lua 78-81
const IsHerdGrazing = luaFunction('IsHerdGrazing', (_self: DeerBrain): boolean =>
  TheWorld.components.deerherding!.IsGrazing(),
);

// Lua 83-86
const GetRunAwayTarget = luaFunction('GetRunAwayTarget', (inst: Inst): BrainEntity | undefined => {
  const target = inst.components.combat.target as unknown as BrainEntity | undefined;
  return target?.hasTag('player') ? target : undefined;
});

/** brains/deerbrain.lua, with its distances in world units. */
export class DeerBrain extends Brain<Inst> {
  protected override OnStart(): void {
    OnStart(this);
  }
}

/** Lua 92-139: DeerBrain:OnStart. */
const OnStart = luaFunction('DeerBrain:OnStart', (self: DeerBrain): void => {
  const { inst } = self;
  const solomentality = new PriorityNode([
    //NOTE: haunt is the only panic trigger higher priority than fleeing
    WhileNode(
      luaFunction('function@96', () => !!inst.components.hauntable?.panic),
      'PanicHaunted',
      new Panic(inst),
    ),
    WhileNode(
      luaFunction('function@97', () => inst.components.combat.HasTarget()),
      'Flee',
      new PriorityNode([
        new AttackWall(inst),
        new RunAway(
          inst,
          { getfn: hunter => GetRunAwayTarget(hunter as unknown as Inst) },
          DEER_ATTACKER_REMEMBER_DIST,
          DEER_ATTACKER_REMEMBER_DIST,
        ),
      ]),
    ),
    PanicTrigger(inst),
    ElectricFencePanicTrigger(inst),

    new FaceEntity(
      inst,
      () => GetNonHerdingFaceTargetFn(inst),
      (_, target) => KeepNonHerdingFaceTargetFn(inst, target),
    ),
    // Not ported (Lua 106): BrainCommon.AnchorToSaltlick(self.inst), without salt licks.
    new Wander(inst),
  ]);

  const herdmentality = new PriorityNode([
    new Leash(inst, () => GetLocationInHerd(inst), HERD_KEEPUP_DIST, dstUnitsToWorld(5), true),
    new FaceEntity(
      inst,
      () => GetAlertTargetFn(inst),
      (_, target) => KeepAlertTargetFn(inst, target),
      0.25,
    ),
    WhileNode(
      luaFunction('function@116', () => IsHerdGrazing(self)),
      'Grazing',
      new SequenceNode([
        new WaitNode(2),
        new Wander(
          inst,
          () => GetGrazingLocation(inst),
          dstUnitsToWorld(2),
          undefined,
          () => GetGrazingAngle(inst),
        ),
      ]),
    ),
    new Leash(inst, () => GetLocationInHerd(inst), dstUnitsToWorld(2), dstUnitsToWorld(2), false),
  ]);

  const root = new PriorityNode(
    [
      new FailIfSuccessDecorator(
        new ActionNode(
          luaFunction('function@128', () => ResetData(inst)),
          'Reset Data',
        ),
      ),

      WhileNode(
        luaFunction(
          'function@130',
          () => TheWorld.components.deerherding !== undefined && TheWorld.components.deerherding.IsActiveInHerd(inst),
        ),
        'Herd Mentality',
        herdmentality,
      ),
      solomentality,

      new StandStill(inst),
    ],
    CONFIG.period,
  );

  self.bt = new BT(inst, root);
});
