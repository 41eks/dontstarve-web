import { createSignal, GetTime, readonlySignal, type GetWatchWorldContent } from '@dontstarve-web/signals';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import { SpringGrowthMod } from '../../prefab/src/simutil';

/** A stage of `growable.stages`: the Lua stagedata table. */
export interface GrowthStage {
  name?: string;
  /** timefn(inst, stage, stagedata): seconds to the next stage; it may return nil, which stops growing. */
  time?(inst: PrefabInstance, stage: number, stagedata: GrowthStage): number | undefined;
  /** Scales the saved time when `usetimemultiplier` is set. */
  multiplier?: number;
  fn?(inst: PrefabInstance, stage: number, stagedata: GrowthStage): void;
  pregrowfn?(inst: PrefabInstance, stage: number, stagedata: GrowthStage): void;
  /** DoGrowth passes (inst, stage, stagedata); LongUpdate passes only inst. */
  growfn?(inst: PrefabInstance, stage?: number, stagedata?: GrowthStage): void;
  /** farm_plants.lua's stages: whether the plant can be tended, which findfarmplant.lua reads off the stage data. */
  readonly tendable?: boolean;
}
export interface GrowableSave {
  stage: number;
  time?: number;
  sleeptime?: number;
  usetimemultiplier?: true;
}
/** self.targettime and self.pausedremaining: a growth deadline, a paused remainder, or neither. */
export type GrowableTimer =
  | { readonly status: 'stopped' }
  | { readonly status: 'scheduled'; readonly targettime: number }
  | { readonly status: 'paused'; readonly pausedremaining: number };

const STOPPED: GrowableTimer = Object.freeze({ status: 'stopped' });

/** Lua 1-4. */
function OnGrow(_inst: PrefabInstance, self: Growable): void {
  // Lua 2: self.task = nil
  self.task = undefined;
  // Lua 3: self:DoGrowth()
  self.DoGrowth();
}

// Lua 6: local FALLBACK_GROWTH_TIME = 10
const FALLBACK_GROWTH_TIME = 10;

/** Lua 223-225. */
function GetStageTimeMultiplier(self: Growable): number {
  // Lua 224: return self.stages and self.stages[self.stage] and self.stages[self.stage].multiplier or 1
  return self.stages?.[self.stage - 1]?.multiplier ?? 1;
}

/**
 * Lua 10-24: components/growable.lua `Growable`.
 */
export class Growable {
  readonly inst: PrefabInstance;
  stages?: readonly GrowthStage[];
  private readonly stageState = createSignal(1);
  readonly pausereasons = new Set<string>();
  loopstages = false;
  loopstages_start?: number;
  growonly = false;
  springgrowth = false;
  growoffscreen = false;
  magicgrowable = false;
  usetimemultiplier = false;
  domagicgrowthfn?: (inst: PrefabInstance, doer: PrefabInstance | undefined) => boolean;
  /** self.task: DoTaskInTime(time, OnGrow, self), which exists only while the entity is awake or growoffscreen. */
  task?: EntityTask;
  private readonly timerState = createSignal<GrowableTimer>(STOPPED);
  /** Read-only view of self.targettime and self.pausedremaining. */
  readonly timer = readonlySignal(this.timerState);
  /** self.sleeptime: when the entity fell asleep with a growth task, shifted back by LongUpdate while it sleeps. */
  private readonly sleeptimeState = createSignal<number | undefined>(undefined);
  /** simutil.lua SpringGrowthMod, reading the world's season when a growth time is set. */
  private readonly SpringGrowthMod: (amount: number) => number;

  constructor(inst: PrefabInstance, getWatchWorldContent?: GetWatchWorldContent) {
    // Lua 11: self.inst = inst
    this.inst = inst;
    // Lua 13: self.stages = nil — the prefab assigns `stages`.
    // Lua 14: self.stage = 1, and Lua 15: self.pausereasons = {} — the field initialisers.
    this.SpringGrowthMod = SpringGrowthMod(inst, getWatchWorldContent);
  }

  /** self.stage. */
  get stage(): number {
    return this.stageState.value;
  }
  private get targettime(): number | undefined {
    const timer = this.timerState.value;
    return timer.status === 'scheduled' ? timer.targettime : undefined;
  }
  private set targettime(targettime: number | undefined) {
    if (targettime !== undefined) {
      this.timerState.set(Object.freeze({ status: 'scheduled', targettime }));
    } else if (this.timerState.value.status === 'scheduled') {
      this.timerState.set(STOPPED);
    }
  }
  private get pausedremaining(): number | undefined {
    const timer = this.timerState.value;
    return timer.status === 'paused' ? timer.pausedremaining : undefined;
  }
  private set pausedremaining(pausedremaining: number | undefined) {
    if (pausedremaining !== undefined) {
      this.timerState.set(Object.freeze({ status: 'paused', pausedremaining }));
    } else if (this.timerState.value.status === 'paused') {
      this.timerState.set(STOPPED);
    }
  }
  private get sleeptime(): number | undefined {
    return this.sleeptimeState.value;
  }
  private set sleeptime(sleeptime: number | undefined) {
    this.sleeptimeState.set(sleeptime);
  }

  /** Lua 28-40. */
  StartGrowingTask(time: number): void {
    // Lua 29: time = math.max(0, time)
    time = Math.max(0, time);
    // Lua 31: self.targettime = GetTime() + time
    this.targettime = GetTime() + time;
    if (
      // Lua 33: self.growoffscreen or not self.inst:IsAsleep()
      this.growoffscreen ||
      !this.inst.IsAsleep()
    ) {
      if (
        // Lua 34: self.task ~= nil
        this.task !== undefined
      ) {
        // Lua 35: self.task:Cancel()
        this.task.Cancel();
      }
      // Lua 38: self.task = self.inst:DoTaskInTime(time, OnGrow, self)
      this.task = this.inst.DoTaskInTime(time, inst => OnGrow(inst, this));
    }
  }

  /** Lua 42-79. */
  StartGrowing(time?: number): void {
    // Lua 43: self.usetimemultiplier = false
    this.usetimemultiplier = false;
    const stages = this.stages!;
    if (
      // Lua 45: #self.stages == 0
      stages.length === 0
    ) {
      // Not ported (Lua 46): print("Growable component: Trying to grow without setting the stages table...") — there is
      // no game log.
      // Lua 48: return
      return;
    }
    if (
      // Lua 51: self.stage > #self.stages
      this.stage > stages.length
    ) {
      // Lua 52: return
      return;
    }
    // Lua 55: self:StopGrowing()
    this.StopGrowing();
    if (
      // Lua 57: time == nil
      time === undefined
    ) {
      // Lua 58: local stagedata = self:GetCurrentStageData()
      const stagedata = this.GetCurrentStageData();
      // Lua 59: local timefn = stagedata ~= nil and stagedata.time or nil
      const timefn = stagedata?.time;
      if (
        // Lua 61: timefn ~= nil
        timefn !== undefined
      ) {
        // Lua 62: time = timefn(self.inst, self.stage, stagedata)
        time = timefn.call(stagedata, this.inst, this.stage, stagedata!);
      } else {
        // Lua 64: time = FALLBACK_GROWTH_TIME
        time = FALLBACK_GROWTH_TIME;
      }
      // Lua 67: self.usetimemultiplier = stagedata ~= nil and stagedata.multiplier
      this.usetimemultiplier = stagedata?.multiplier !== undefined;
    }
    if (
      // Lua 70: time == nil
      time === undefined
    ) {
      // Lua 71: return
      return;
    }
    if (
      // Lua 74: self.springgrowth
      this.springgrowth
    ) {
      // Lua 75: time = SpringGrowthMod(math.max(0, time))
      time = this.SpringGrowthMod(Math.max(0, time));
    }
    // Lua 78: self:StartGrowingTask(time)
    this.StartGrowingTask(time);
  }

  /** Lua 81-89. */
  StopGrowing(): void {
    // Lua 82: self.targettime = nil
    this.targettime = undefined;
    // Lua 83: self.pausedremaining = nil
    this.pausedremaining = undefined;
    if (
      // Lua 85: self.task ~= nil
      this.task !== undefined
    ) {
      // Lua 86: self.task:Cancel()
      this.task.Cancel();
      // Lua 87: self.task = nil
      this.task = undefined;
    }
  }

  /** Lua 93-101. */
  GetNextStage(): number {
    // Lua 94: local stage = self.stage + 1
    const stage = this.stage + 1;
    if (
      // Lua 96: stage <= #self.stages
      stage <= this.stages!.length
    ) {
      // Lua 97: return stage
      return stage;
    }
    // Lua 100: return self.loopstages and (self.loopstages_start or 1) or #self.stages
    return this.loopstages ? (this.loopstages_start ?? 1) : this.stages!.length;
  }

  /** Lua 103-105. */
  GetStage(): number {
    // Lua 104: return self.stage
    return this.stage;
  }

  /** Lua 107-109. */
  GetCurrentStageData(): GrowthStage | undefined {
    // Lua 108: return self.stages[self.stage]
    return this.stages![this.stage - 1];
  }

  /** Lua 111-113. */
  IsGrowing(): boolean {
    // Lua 112: return self.targettime ~= nil
    return this.targettime !== undefined;
  }

  /** Lua 117-119. */
  DoMagicGrowth(doer?: PrefabInstance): boolean {
    // Lua 118: return self.domagicgrowthfn ~= nil and self.domagicgrowthfn(self.inst, doer)
    return this.domagicgrowthfn !== undefined && this.domagicgrowthfn(this.inst, doer);
  }

  /** Lua 121-151. */
  DoGrowth(skipgrownfn?: boolean): boolean {
    if (
      // Lua 122: self.targettime == nil and self.pausedremaining == nil
      this.targettime === undefined &&
      this.pausedremaining === undefined
    ) {
      // Lua 124: return false
      return false;
    }
    // Lua 127: local stage = self:GetNextStage()
    const stage = this.GetNextStage();
    // Lua 128: local stagedata = self.stages[stage]
    const stagedata = this.stages![stage - 1];
    if (
      // Lua 130: stagedata ~= nil and stagedata.pregrowfn ~= nil
      stagedata?.pregrowfn !== undefined
    ) {
      // Lua 131: stagedata.pregrowfn(self.inst, stage, stagedata)
      stagedata.pregrowfn(this.inst, stage, stagedata);
    }
    if (
      // Lua 134: not self.growonly
      !this.growonly
    ) {
      // Lua 135: self:SetStage(stage)
      this.SetStage(stage);
    }
    if (
      // Lua 138: self.inst:IsValid()
      this.inst.isValid()
    ) {
      if (
        // Lua 139: not skipgrownfn and stagedata ~= nil and stagedata.growfn ~= nil
        !skipgrownfn &&
        stagedata?.growfn !== undefined
      ) {
        // Lua 140: stagedata.growfn(self.inst, stage, stagedata)
        stagedata.growfn(this.inst, stage, stagedata);
      }
      if (
        // Lua 143: (self.stage < #self.stages) or self.loopstages
        this.stage < this.stages!.length ||
        this.loopstages
      ) {
        // Lua 144: self:StartGrowing()
        this.StartGrowing();
      } else {
        // Lua 146: self:StopGrowing()
        this.StopGrowing();
      }
    }
    // Lua 150: return true
    return true;
  }

  /** Lua 155-175. */
  Pause(reason?: string): void {
    if (
      // Lua 156: self.pausedremaining == nil
      this.pausedremaining === undefined
    ) {
      // Lua 157: local time = GetTime()
      const time = GetTime();
      if (
        // Lua 160: self.sleeptime ~= nil
        this.sleeptime !== undefined
      ) {
        // Lua 161: local dt = GetTime() - self.sleeptime
        const dt = GetTime() - this.sleeptime;
        // Lua 162: self.sleeptime = nil
        this.sleeptime = undefined;
        // Lua 164: self:LongUpdate(dt)
        this.LongUpdate(dt);
      }
      // Lua 167: local targettime = self.targettime
      const targettime = this.targettime;
      // Lua 168: self:StopGrowing()
      this.StopGrowing();
      // Lua 169: self.pausedremaining = targettime ~= nil and math.floor(targettime - time) or nil
      this.pausedremaining = targettime !== undefined ? Math.floor(targettime - time) : undefined;
    }
    if (
      // Lua 172: reason
      reason !== undefined
    ) {
      // Lua 173: self.pausereasons[reason] = true
      this.pausereasons.add(reason);
    }
  }

  /** Lua 177-190. */
  Resume(reason?: string): boolean {
    if (
      // Lua 178: reason
      reason !== undefined
    ) {
      // Lua 179: self.pausereasons[reason] = nil
      this.pausereasons.delete(reason);
    }
    // Lua 182: local paused = next(self.pausereasons) ~= nil
    const paused = this.pausereasons.size > 0;
    const pausedremaining = this.pausedremaining;
    if (
      // Lua 184: not paused and self.pausedremaining ~= nil
      !paused &&
      pausedremaining !== undefined
    ) {
      // Lua 185: self:StartGrowingTask(self.pausedremaining)
      this.StartGrowingTask(pausedremaining);
      // Lua 186: self.pausedremaining = nil — StartGrowingTask's targettime already replaced it.
      this.pausedremaining = undefined;
      // Lua 188: return true
      return true;
    }
    return false;
  }

  /** Lua 192-194. */
  IsPaused(): boolean {
    // Lua 193: return self.pausedremaining ~= nil
    return this.pausedremaining !== undefined;
  }

  /** Lua 198-205. */
  ExtendGrowTime(extra_time: number): void {
    const pausedremaining = this.pausedremaining;
    if (
      // Lua 199: self.pausedremaining ~= nil
      pausedremaining !== undefined
    ) {
      // Lua 200: self.pausedremaining = self.pausedremaining + extra_time
      this.pausedremaining = pausedremaining + extra_time;
    } else if (
      // Lua 202: self:IsGrowing()
      this.IsGrowing()
    ) {
      // Lua 203: self:StartGrowingTask(self.targettime - GetTime() + extra_time)
      this.StartGrowingTask(this.targettime! - GetTime() + extra_time);
    }
  }

  /** Lua 207-219. */
  SetStage(stage: number): void {
    if (
      // Lua 208: stage > #self.stages
      stage > this.stages!.length
    ) {
      // Lua 209: stage = #self.stages
      stage = this.stages!.length;
    }
    // Lua 212: self.stage = stage
    this.stageState.set(stage);
    // Lua 214: local stagedata = self.stages[stage]
    const stagedata = this.stages![stage - 1];
    if (
      // Lua 216: stagedata ~= nil and stagedata.fn ~= nil
      stagedata?.fn !== undefined
    ) {
      // Lua 217: stagedata.fn(self.inst, stage, stagedata)
      stagedata.fn(this.inst, stage, stagedata);
    }
  }

  /** Lua 227-247. */
  OnSave(): GrowableSave {
    const pausedremaining = this.pausedremaining,
      targettime = this.targettime,
      sleeptime = this.sleeptime;
    // Lua 228: local time = (self.pausedremaining ~= nil and math.floor(self.pausedremaining)) or (self.targettime ~= nil and math.floor(self.targettime - GetTime())) or nil
    let time =
      pausedremaining !== undefined
        ? Math.floor(pausedremaining)
        : targettime !== undefined
          ? Math.floor(targettime - GetTime())
          : undefined;
    if (
      // Lua 231: time ~= nil
      time !== undefined
    ) {
      // Lua 232: time = math.max(0, time)
      time = Math.max(0, time);
      if (
        // Lua 234: self.usetimemultiplier
        this.usetimemultiplier
      ) {
        // Lua 235: time = time / GetStageTimeMultiplier(self)
        time = time / GetStageTimeMultiplier(this);
      }
    }
    // Lua 229 and 239-246: the record; a false usetimemultiplier is left out like a nil.
    return {
      stage: this.stage,
      ...(time === undefined ? {} : { time }),
      ...(sleeptime === undefined ? {} : { sleeptime: Math.max(0, Math.floor(GetTime() - sleeptime)) }),
      ...(this.usetimemultiplier ? { usetimemultiplier: true } : {}),
    };
  }

  /** Lua 249-269. */
  OnLoad(data: GrowableSave): void {
    // Lua 250-252: a nil data loads nothing; the caller passes only a saved record.
    // Lua 254: self:SetStage(data.stage or 1)
    this.SetStage(data.stage);
    if (
      // Lua 256: data.sleeptime ~= nil
      data.sleeptime !== undefined
    ) {
      // Lua 257: self.sleeptime = GetTime() - data.sleeptime
      this.sleeptime = GetTime() - data.sleeptime;
    }
    if (
      // Lua 260: data.time ~= nil
      data.time !== undefined
    ) {
      let time = data.time;
      if (
        // Lua 261: data.usetimemultiplier
        data.usetimemultiplier
      ) {
        // Lua 262: self.usetimemultiplier = true — StartGrowing(time) below clears it, as in the Lua.
        this.usetimemultiplier = true;
        // Lua 264: data.time = data.time * GetStageTimeMultiplier(self)
        time = time * GetStageTimeMultiplier(this);
      }
      // Lua 267: self:StartGrowing(data.time)
      this.StartGrowing(time);
    }
  }

  /** Lua 273-311. */
  LongUpdate(dt: number): void {
    if (
      // Lua 274: not self:IsGrowing()
      !this.IsGrowing()
    ) {
      // Lua 275: return
      return;
    }
    if (
      // Lua 278: self.sleeptime ~= nil
      this.sleeptime !== undefined
    ) {
      // Lua 279: self.sleeptime = self.sleeptime - dt
      this.sleeptime = this.sleeptime - dt;
      // Lua 281: return
      return;
    }
    // Lua 284: local currentstage = self.stage
    let currentstage = this.stage;
    while (
      // Lua 286: dt > 0 and self.inst:IsValid() and self:IsGrowing()
      dt > 0 &&
      this.inst.isValid() &&
      this.IsGrowing()
    ) {
      // Lua 287: local timeleft = self.targettime - GetTime()
      const timeleft = this.targettime! - GetTime();
      if (
        // Lua 289: (timeleft - dt) > 0
        timeleft - dt >
        0
      ) {
        // Lua 290: self:StartGrowingTask(timeleft - dt)
        this.StartGrowingTask(timeleft - dt);
        // Lua 292: dt = 0
        dt = 0;
      } else {
        // Lua 294: dt = dt - timeleft
        dt = dt - timeleft;
        // Lua 296: local grew = self:DoGrowth(true)
        const grew = this.DoGrowth(true);
        if (
          // Lua 298: grew and self.growonly
          grew &&
          this.growonly
        ) {
          // Lua 299: currentstage = math.min(currentstage + 1, #self.stages)
          currentstage = Math.min(currentstage + 1, this.stages!.length);
        }
      }
    }
    if (
      // Lua 304: self.inst:IsValid() and currentstage ~= self.stage
      this.inst.isValid() &&
      currentstage !== this.stage
    ) {
      // Lua 305: local stagedata = self.stages[self.growonly and currentstage or self.stage]
      const stagedata = this.stages![(this.growonly ? currentstage : this.stage) - 1];
      const growfn = stagedata?.growfn;
      if (
        // Lua 307: stagedata ~= nil and stagedata.growfn ~= nil
        growfn !== undefined
      ) {
        // Lua 308: stagedata.growfn(self.inst). Unlike the Lua, its transition is not played out: the growth happened
        // while nobody saw it, and the entity wakes at the edge of the view, so it would play as it comes into sight.
        this.inst.sprite.unseen(() => growfn.call(stagedata, this.inst));
      }
    }
  }

  /** Lua 313-322. */
  OnEntitySleep(): void {
    if (
      // Lua 314: self.task == nil or self.growoffscreen
      this.task === undefined ||
      this.growoffscreen
    ) {
      // Lua 315: return
      return;
    }
    // Lua 318: self.task:Cancel()
    this.task.Cancel();
    // Lua 319: self.task = nil
    this.task = undefined;
    // Lua 321: self.sleeptime = GetTime()
    this.sleeptime = GetTime();
  }

  /** Lua 324-339. */
  OnEntityWake(): void {
    const targettime = this.targettime;
    if (
      // Lua 325: self.targettime == nil or self.growoffscreen
      targettime === undefined ||
      this.growoffscreen
    ) {
      // Lua 326: return
      return;
    }
    // Lua 329: local time = GetTime()
    const time = GetTime();
    // Lua 330: local dt = self.sleeptime ~= nil and (time - self.sleeptime) or 0
    const dt = this.sleeptime !== undefined ? time - this.sleeptime : 0;
    if (
      // Lua 332: dt > 0
      dt > 0
    ) {
      // Lua 333: self.sleeptime = nil
      this.sleeptime = undefined;
      // Lua 335: self:LongUpdate(dt)
      this.LongUpdate(dt);
    } else {
      // Lua 337: self:StartGrowingTask(self.targettime - time)
      this.StartGrowingTask(targettime - time);
    }
  }

  // Not ported (Lua 343-361): the project has no component debug view.
  // /** Lua 343-361. */
  // GetDebugString(): string {
  //   // Lua 344: local sleeptime = self.sleeptime ~= nil and (GetTime() - self.sleeptime) or 0
  //   // Lua 346-360: "Growing! Stage: %d  |  Timeleft: %2.2fs ...", "Paused! Stage: ..." or "Not Growing"
  // }

  /** Lua 365: Growable.OnRemoveFromEntity = Growable.StopGrowing */
  OnRemoveFromEntity(): void {
    this.StopGrowing();
  }
}
