import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AttackWall } from '../../behaviours/src/attackwall';
import { ActionNode, BT, PriorityNode, SequenceNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { Leash } from '../../behaviours/src/leash';
import { Panic } from '../../behaviours/src/panic';
import { StandStill } from '../../behaviours/src/standstill';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { MOONHOUND_CONFIG as CONFIG } from '../../prefab/src/generated/moonhound.schema';
import type { HoundInstance as Inst } from '../../prefab/src/hound';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, IpecacsyrupPanicTrigger, PanicTrigger } from './braincommon';
import { FindEntity } from '../../behaviours/src/simutil';

/** brains/moonbeastbrain.lua, which the moonhound shares with the unported moonpig. */
// Lua 7-15
const WORK_DIST = dstUnitsToWorld(CONFIG.brainConstants.WORK_DIST); //must be greater than physics radii
const LOST_DIST = dstUnitsToWorld(CONFIG.brainConstants.LOST_DIST);
const RETURN_DIST = dstUnitsToWorld(CONFIG.brainConstants.RETURN_DIST);
const BASE_DIST = dstUnitsToWorld(CONFIG.brainConstants.BASE_DIST);
const { LOST_TIME, AGGRO_TIME, PETRIFY_TIME, PETRIFY_TIME_VAR } = CONFIG.brainConstants;

// Lua 27-29
const GetMoonBase = luaFunction('GetMoonBase', (inst: Inst): PrefabInstance | undefined =>
  inst.components.entitytracker.GetEntity('moonbase'),
);

// Lua 31-41
const LostMoonBase = luaFunction('LostMoonBase', (self: MoonBeastBrain, inst: Inst): boolean => {
  const moonbase = GetMoonBase(inst);
  if (moonbase !== undefined && inst.IsNear(moonbase, LOST_DIST)) {
    self._losttime = undefined;
    return false;
  } else if (self._losttime === undefined) {
    self._losttime = GetTime();
    return false;
  }
  return GetTime() - self._losttime > LOST_TIME;
});

/** moonbase.components.timer ~= nil and moonbase.components.timer:TimerExists("mooncharge") */
const isCharging = (moonbase: PrefabInstance): boolean =>
  moonbase.components.timer !== undefined && moonbase.components.timer.TimerExists('mooncharge');

// Lua 43-55
const LostMoonCharge = luaFunction('LostMoonCharge', (self: MoonBeastBrain, inst: Inst): boolean => {
  const moonbase = GetMoonBase(inst);
  if (moonbase === undefined || isCharging(moonbase)) {
    self._petrifytime = undefined;
    return false;
  } else if (self._petrifytime === undefined) {
    // GetRandomWithVariance(PETRIFY_TIME, PETRIFY_TIME_VAR)
    self._petrifytime = GetTime() + PETRIFY_TIME + (inst.random() * 2 - 1) * PETRIFY_TIME_VAR;
    return false;
  }
  return GetTime() > self._petrifytime;
});

// Lua 57-65
const ShouldTargetMoonBase = luaFunction('ShouldTargetMoonBase', (inst: Inst): boolean => {
  const moonbase = GetMoonBase(inst);
  return (
    moonbase !== undefined &&
    moonbase.components.workable !== undefined &&
    moonbase.components.workable.CanBeWorked() &&
    isCharging(moonbase) &&
    GetTime() - inst.components.combat.GetLastAttackedTime() > AGGRO_TIME
  );
});

// Lua 67-70
const GetMoonBasePos = luaFunction('GetMoonBasePos', (inst: Inst) => {
  const moonbase = GetMoonBase(inst);
  return moonbase !== undefined ? moonbase.getPosition() : undefined;
});

// Lua 72-74
const WorkMoonBase = luaFunction('WorkMoonBase', (inst: Inst): void => {
  inst.PushEvent('workmoonbase', { moonbase: GetMoonBase(inst) });
});

// Lua 76-82
const BREAKSKELETONS_MUST_TAGS = ['playerskeleton', 'HAMMER_workable'];
const BreakSkeletons = luaFunction('BreakSkeletons', (inst: Inst): void => {
  const skel = FindEntity(inst, dstUnitsToWorld(1.25), undefined, BREAKSKELETONS_MUST_TAGS) as
    | PrefabInstance
    | undefined;
  if (skel !== undefined) {
    skel.components.workable!.WorkedBy(inst, 1);
  }
});

export class MoonBeastBrain extends Brain<Inst> {
  _losttime?: number;
  _petrifytime?: number;

  /** Lua 23-25. */
  ForcePetrify(): void {
    this._petrifytime = GetTime() + this.inst.random();
  }

  /** Lua 84-126. */
  protected override OnStart(): void {
    const inst = this.inst;
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        IpecacsyrupPanicTrigger(inst),
        ElectricFencePanicTrigger(inst),

        //Teleported away, or moonbase got removed
        WhileNode(() => LostMoonBase(this, inst), 'Lost Moonbase', new ActionNode(() => inst.components.health.Kill())),

        //Mooncharge ended
        WhileNode(() => LostMoonCharge(this, inst), 'Petrify', new ActionNode(() => inst.PushEvent('moonpetrify'))),

        new SequenceNode([
          new ActionNode(() => BreakSkeletons(inst)),
          new AttackWall(inst),
          new ActionNode(() => inst.components.combat.ResetCooldown()),
        ]),

        WhileNode(
          () => ShouldTargetMoonBase(inst),
          'MoonCharge',
          new PriorityNode([
            new Leash(inst, () => GetMoonBase(inst)!.getPosition(), WORK_DIST, WORK_DIST),
            new ActionNode(() => WorkMoonBase(inst)),
            new StandStill(inst),
          ]),
        ),

        new ChaseAndAttack(inst, 100),
        new Leash(inst, () => GetMoonBasePos(inst), RETURN_DIST, BASE_DIST),
        new Panic(inst),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }
}
