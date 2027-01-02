import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '../../animation/src/units';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import { TheSim } from '../../prefab/src/TheSim';
import { GetTime } from '../../signals/src/gameTimeScheduler';
import type { LuaFn } from './luaFn';
import type { Witherable } from './witherable';

const FRAMES = 1 / 30;
// Lua 1-5
const NOTAGS = ['FX', 'NOCLICK', 'DECOR', 'INLIMBO', 'burnt', 'player', 'monster', 'shadow_fire', 'gestaltflame'];
const EMERGENCYTAGS = ['structure', 'wall', 'tree', 'pickable', 'witherable', 'readyforharvest', 'notreadyforharvest'];
const NONEMERGENCYTAGS = ['witherable', 'fire', 'smolder'];
const NONEMERGENCY_FIREONLY_TAGS = ['fire', 'smolder'];
const TURN_ON_DELAY = 13 * FRAMES;
// Lua 182
const FIRE_TAGS = ['fire'];

/** tuning.lua 2320-2326. The range is in DST units. */
const FIRE_DETECTOR_PERIOD = 1;
const FIRE_DETECTOR_RANGE = 15;
const EMERGENCY_BURNT_NUMBER = 2;
const EMERGENCY_BURNING_NUMBER = 5; // number of fires to maintain warning level one automatically
const EMERGENCY_WARNING_TIME = 3; // minimum length of warning period
const EMERGENCY_RESPONSE_TIME = 15; // BURNT_NUMBER structures must burn within this time period to trigger flingomatic emergency response
const EMERGENCY_SHUT_OFF_TIME = 30; // stay on for this length of time

type Target = PrefabInstance & { readonly components: { readonly witherable?: Witherable } };
type Watch = { readonly onburnt: () => void; readonly onremove: () => void };

export type FireDetectorOnFindFireFn<Inst> = LuaFn<[inst: Inst, firePos: Vector3]>;
export type FireDetectorLevelFn<Inst> = LuaFn<[inst: Inst, level: number]>;

/** Lua 78-99 */
function Cancel<Inst extends PrefabInstance>(inst: Inst, self: FireDetector<Inst>): void {
  // Lua 79-82
  if (self.detectTask !== undefined) {
    self.detectTask.Cancel();
    self.detectTask = undefined;
  }
  // Lua 83-87
  if (self.emergencyShutdownTask !== undefined) {
    self.emergencyShutdownTask.Cancel();
    self.emergencyShutdownTask = undefined;
    self.emergencyShutdownTime = undefined;
  }
  // Lua 88-94
  if (self.emergencyWatched !== undefined) {
    for (const [k, v] of self.emergencyWatched) {
      inst.RemoveEventCallback('onburnt', v.onburnt, k);
      inst.RemoveEventCallback('onremove', v.onremove, k);
    }
    self.emergencyWatched = undefined;
  }
  // Lua 95-98
  self.emergencyBurnt = undefined;
  self.emergencyLevel = 0;
  self.emergency = false;
  self.warningStartTime = undefined;
}

/** Lua 108-110 */
function OnDetectedItemTimeOut<Inst extends PrefabInstance>(self: FireDetector<Inst>, target: PrefabInstance): void {
  // Lua 109
  self.detectedItems.delete(target);
}

/** Lua 112-114 */
function RegisterDetectedItem<Inst extends PrefabInstance>(
  inst: Inst,
  self: FireDetector<Inst>,
  target: PrefabInstance,
): void {
  // Lua 113
  self.detectedItems.set(
    target,
    inst.DoTaskInTime(2, () => OnDetectedItemTimeOut(self, target)),
  );
}

/** Lua 119-137: the score, and whether it is the highest there is. */
function CheckTargetScore(target: Target): [score: number, force?: boolean] {
  const { burnable, witherable } = target.components;
  // Lua 120-128
  if (!target.isValid()) {
    return [0];
  } else if (burnable !== undefined) {
    if (burnable.IsBurning()) {
      return [10, true]; //Burning, highest priority so no need to keep testing others
    } else if (burnable.IsSmoldering()) {
      return [9]; //Smoldering
    }
  }
  // Lua 129-135
  if (witherable === undefined || witherable.IsProtected()) {
    return [0];
  } else if (witherable.CanWither()) {
    return [8]; //Withering
  } else if (witherable.CanRejuvenate()) {
    return [7]; //Withered but can be rejuvenated
  }
  // Lua 136
  return [0];
}

/** Lua 139-165 */
function LookForFiresAndFirestarters<Inst extends PrefabInstance>(
  inst: Inst,
  self: FireDetector<Inst>,
  force?: boolean,
): void {
  // Lua 140-142
  if (!force && inst.sg?.hasStateTag('busy')) {
    return;
  }
  // Lua 143-144
  const { x, y, z } = inst.getPosition();
  const ents = TheSim.FindEntities<Target>(
    x,
    y,
    z,
    dstUnitsToWorld(self.range),
    undefined,
    NOTAGS,
    self.fireOnly ? NONEMERGENCY_FIREONLY_TAGS : NONEMERGENCYTAGS,
  );
  // Lua 145-146
  let target: Target | undefined;
  let targetscore = 0;
  // Lua 147-158
  for (const v of ents) {
    if (!self.detectedItems.has(v)) {
      const [score, force] = CheckTargetScore(v);
      if (force) {
        target = v;
        break;
      } else if (score > targetscore) {
        targetscore = score;
        target = v;
      }
    }
  }
  // Lua 159-164
  if (target !== undefined) {
    RegisterDetectedItem(inst, self, target);
    self.onfindfire?.(inst, target.getPosition().clone());
  }
}

/** Lua 175-180. Cancel has put the level back to 0. */
function OnEndEmergency<Inst extends PrefabInstance>(inst: Inst, self: FireDetector<Inst>): void {
  Cancel(inst, self);
  self.onendemergency?.(inst, self.emergencyLevel);
}

/** Lua 183-191 */
function DetectFireEmergency<Inst extends PrefabInstance>(
  inst: Inst,
  self: FireDetector<Inst>,
): PrefabInstance | undefined {
  // Lua 184-185
  const { x, y, z } = inst.getPosition();
  const ents = TheSim.FindEntities(x, y, z, dstUnitsToWorld(self.range), FIRE_TAGS, NOTAGS);
  // Lua 186-190
  for (const v of ents) {
    if (!self.detectedItems.has(v) && v.isValid()) {
      return v;
    }
  }
  return undefined;
}

/** Lua 193-212 */
function LookForFireEmergencies<Inst extends PrefabInstance>(
  inst: Inst,
  self: FireDetector<Inst>,
  force?: boolean,
): void {
  // Lua 194-196
  if (!force && inst.sg?.hasStateTag('busy')) {
    return;
  }
  // Lua 197-211
  const target = DetectFireEmergency(inst, self);
  if (target !== undefined) {
    RegisterDetectedItem(inst, self, target);
    if (self.emergencyShutdownTask !== undefined) {
      self.emergencyShutdownTask.Cancel();
      self.emergencyShutdownTask = undefined;
      self.emergencyShutdownTime = undefined;
    }
    self.onfindfire?.(inst, target.getPosition().clone());
  } else if (self.emergencyShutdownTask === undefined) {
    self.emergencyShutdownTask = inst.DoTaskInTime(self.emergencyShutdownPeriod, () => OnEndEmergency(inst, self));
    self.emergencyShutdownTime = GetTime() + self.emergencyShutdownPeriod;
  }
}

/** Lua 215-266 */
function EmergencyResponse<Inst extends PrefabInstance>(
  inst: Inst,
  self: FireDetector<Inst>,
  target?: PrefabInstance,
): void {
  // Lua 216-220
  if (target !== undefined) {
    const watched = self.emergencyWatched!.get(target)!;
    inst.RemoveEventCallback('onburnt', watched.onburnt, target);
    inst.RemoveEventCallback('onremove', watched.onremove, target);
    self.emergencyWatched!.delete(target);
  }
  // Lua 221
  if (self.emergencyBurnt !== undefined) {
    // Lua 222-232
    if (target !== undefined) {
      if (self.emergencyBurnt.length < self.emergencyLevelMax) {
        self.emergencyBurnt.push(0);
      }
      self.ResetEmergencyCooldown();
    } else {
      const t = GetTime() - self.emergencyResponsePeriod;
      while (self.emergencyBurnt.length > 0 && self.emergencyBurnt[0] <= t) {
        self.emergencyBurnt.shift();
      }
    }

    // Lua 234-244
    if (
      self.warningStartTime !== undefined &&
      self.emergencyBurnt.length >= self.emergencyLevelMax &&
      GetTime() - self.warningStartTime > EMERGENCY_WARNING_TIME &&
      DetectFireEmergency(inst, self) !== undefined
    ) {
      Cancel(inst, self);
      self.emergencyLevel = self.emergencyLevelMax;
      self.emergency = true;
      self.detectTask = inst.DoPeriodicTask(self.detectPeriod, () => LookForFireEmergencies(inst, self), TURN_ON_DELAY);
      self.onbeginemergency?.(inst, self.emergencyLevel);
    } else if (self.emergencyBurnt.length > 0) {
      // Lua 245-257
      if (self.emergencyLevel <= 0) {
        self.emergencyLevel = self.emergencyBurnt.length;
        self.warningStartTime = GetTime();
        self.onbeginwarning?.(inst, self.emergencyLevel);
      } else if (self.emergencyLevel !== self.emergencyBurnt.length) {
        self.emergencyLevel = self.emergencyBurnt.length;
        self.onupdatewarning?.(inst, self.emergencyLevel);
      }
    } else if (self.emergencyLevel > 0) {
      // Lua 258-264
      self.emergencyLevel = 0;
      self.warningStartTime = undefined;
      self.onendwarning?.(inst, self.emergencyLevel);
    }
  }
}

/** Lua 268-308 */
function OnDetectEmergencyTargets<Inst extends PrefabInstance>(inst: Inst, self: FireDetector<Inst>): void {
  // Lua 269-270
  const { x, y, z } = inst.getPosition();
  const ents = TheSim.FindEntities(x, y, z, dstUnitsToWorld(self.range), undefined, NOTAGS, EMERGENCYTAGS);
  // Lua 271
  let firecount = 0;
  // Lua 272-298
  for (const v of ents) {
    const watched = self.emergencyWatched!.get(v);
    if (!v.isValid()) {
      //Just in case didn't clean up properly
      if (watched !== undefined) {
        inst.RemoveEventCallback('onburnt', watched.onburnt, v);
        inst.RemoveEventCallback('onremove', watched.onremove, v);
        self.emergencyWatched!.delete(v);
      }
    } else if (v.components.burnable !== undefined) {
      if (watched === undefined) {
        const watch: Watch = {
          onburnt: () => EmergencyResponse(inst, self, v),
          onremove: () => self.emergencyWatched!.delete(v),
        };
        self.emergencyWatched!.set(v, watch);
        inst.ListenForEvent('onburnt', watch.onburnt, v);
        inst.ListenForEvent('onremove', watch.onremove, v);
      }
      if (v.components.burnable.IsBurning()) {
        firecount = firecount + 1;
      }
    }
  }
  // Lua 299-306
  if (firecount >= self.emergencyLevelFireThreshold && self.emergencyBurnt !== undefined) {
    if (self.emergencyLevel < Math.min(1, self.emergencyLevelMax)) {
      self.emergencyBurnt.push(0);
      self.ResetEmergencyCooldown();
    } else if (self.emergencyLevel === 1) {
      self.ResetEmergencyCooldown();
    }
  }
  // Lua 307
  EmergencyResponse(inst, self);
}

/**
 * components/firedetector.lua. Active, it looks once a second for the fire, smoldering or withering thing nearest to
 * harm. Otherwise it watches what can burn: things that burn down raise its warning level, and with a fire left in range
 * at the highest level it is an emergency.
 */
export class FireDetector<Inst extends PrefabInstance = PrefabInstance> {
  private readonly inst: Inst;
  /** In DST units. */
  range = FIRE_DETECTOR_RANGE;
  detectPeriod = FIRE_DETECTOR_PERIOD;
  onfindfire?: FireDetectorOnFindFireFn<Inst>;
  onbeginemergency?: FireDetectorLevelFn<Inst>;
  onendemergency?: FireDetectorLevelFn<Inst>;
  onbeginwarning?: FireDetectorLevelFn<Inst>;
  onupdatewarning?: FireDetectorLevelFn<Inst>;
  onendwarning?: FireDetectorLevelFn<Inst>;
  /** What it has just reported, for 2 seconds each. */
  readonly detectedItems = new Map<PrefabInstance, EntityTask>();
  detectTask?: EntityTask;
  fireOnly?: boolean;
  emergencyResponsePeriod = EMERGENCY_RESPONSE_TIME;
  emergencyShutdownPeriod = EMERGENCY_SHUT_OFF_TIME;
  emergencyLevelMax = EMERGENCY_BURNT_NUMBER;
  emergencyLevelFireThreshold = EMERGENCY_BURNING_NUMBER;
  emergencyLevel = 0;
  private emergencyValue = false;
  emergencyWatched?: Map<PrefabInstance, Watch>;
  /** The times the things that burnt down count from. */
  emergencyBurnt?: number[];
  emergencyShutdownTask?: EntityTask;
  emergencyShutdownTime?: number;
  warningStartTime?: number;

  /** Lua 15-44 */
  constructor(inst: Inst) {
    this.inst = inst;
  }

  get emergency(): boolean {
    return this.emergencyValue;
  }
  /** Lua 7-13: onemergency */
  set emergency(emergency: boolean) {
    this.emergencyValue = emergency;
    if (emergency) {
      this.inst.addTag('emergency');
    } else {
      this.inst.removeTag('emergency');
    }
  }

  /** Lua 52-74 */
  SetOnFindFireFn(fn: FireDetectorOnFindFireFn<Inst>): void {
    this.onfindfire = fn;
  }
  SetOnBeginEmergencyFn(fn: FireDetectorLevelFn<Inst>): void {
    this.onbeginemergency = fn;
  }
  SetOnEndEmergencyFn(fn: FireDetectorLevelFn<Inst>): void {
    this.onendemergency = fn;
  }
  SetOnBeginWarningFn(fn: FireDetectorLevelFn<Inst>): void {
    this.onbeginwarning = fn;
  }
  SetOnUpdateWarningFn(fn: FireDetectorLevelFn<Inst>): void {
    this.onupdatewarning = fn;
  }
  SetOnEndWarningFn(fn: FireDetectorLevelFn<Inst>): void {
    this.onendwarning = fn;
  }

  /** Lua 101-106: OnRemoveFromEntity */
  dispose(): void {
    Cancel(this.inst, this);
    for (const v of this.detectedItems.values()) {
      v.Cancel();
    }
  }

  /** Lua 167-170 */
  Activate(randomizedStartTime?: boolean): void {
    Cancel(this.inst, this);
    this.detectTask = this.inst.DoPeriodicTask(
      this.detectPeriod,
      () => LookForFiresAndFirestarters(this.inst, this),
      randomizedStartTime ? TURN_ON_DELAY + Math.random() * this.detectPeriod : TURN_ON_DELAY,
    );
  }

  /** Lua 310-315 */
  ActivateEmergencyMode(randomizedStartTime?: boolean): void {
    Cancel(this.inst, this);
    this.emergencyBurnt = [];
    this.emergencyWatched = new Map();
    this.detectTask = this.inst.DoPeriodicTask(
      this.detectPeriod,
      () => OnDetectEmergencyTargets(this.inst, this),
      randomizedStartTime ? Math.random() * this.detectPeriod : 0,
    );
  }

  /** Lua 317-327 */
  IsEmergency(): boolean {
    return this.emergency;
  }
  GetEmergencyLevel(): number {
    return this.emergencyLevel;
  }
  GetMaxEmergencyLevel(): number {
    return this.emergencyLevelMax;
  }

  /** Lua 329-341 */
  ResetEmergencyCooldown(): void {
    if (this.emergencyBurnt !== undefined) {
      let t = GetTime();
      for (let i = 0; i < this.emergencyBurnt.length; i++) {
        this.emergencyBurnt[i] = t;
        t = t + this.emergencyResponsePeriod;
      }
    } else if (this.emergencyShutdownTask !== undefined) {
      this.emergencyShutdownTask.Cancel();
      this.emergencyShutdownTask = this.inst.DoTaskInTime(this.emergencyShutdownPeriod, () =>
        OnEndEmergency(this.inst, this),
      );
      this.emergencyShutdownTime = GetTime() + this.emergencyShutdownPeriod;
    }
  }

  /** Lua 343-351 */
  RaiseEmergencyLevel(numlevels?: number): void {
    if (this.emergencyBurnt !== undefined) {
      const last = Math.min(numlevels ?? 1, this.emergencyLevelMax - this.emergencyBurnt.length);
      for (let i = 1; i <= last; i++) {
        this.emergencyBurnt.push(0);
      }
      this.ResetEmergencyCooldown();
      EmergencyResponse(this.inst, this);
    }
  }

  /** Lua 353-361 */
  LowerEmergencyLevel(numlevels?: number): void {
    if (this.emergencyBurnt !== undefined) {
      for (let i = Math.min(this.emergencyBurnt.length, numlevels ?? 1); i >= 1; i--) {
        this.emergencyBurnt.pop();
      }
      this.ResetEmergencyCooldown();
      EmergencyResponse(this.inst, this);
    }
  }

  /** Lua 365-377 */
  Deactivate(): void {
    if (this.emergency) {
      Cancel(this.inst, this);
      this.onendemergency?.(this.inst, this.emergencyLevel);
    } else if (this.emergencyBurnt === undefined) {
      Cancel(this.inst, this);
    } else if (this.emergencyBurnt.length > 0) {
      this.emergencyBurnt = [];
      EmergencyResponse(this.inst, this);
    }
  }

  /** Lua 382-390: exposed for stategraph to trigger shooting at its own rate */
  DetectFire(): void {
    if (this.detectTask !== undefined) {
      if (this.emergency) {
        LookForFireEmergencies(this.inst, this, true);
      } else if (this.emergencyBurnt === undefined) {
        LookForFiresAndFirestarters(this.inst, this, true);
      }
    }
  }

  // Not ported (Lua 395-409): GetDebugString; there is no debug string view.
}
