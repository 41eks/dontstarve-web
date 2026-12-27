import { BT, type BehaviourContext } from '../../behaviours/src/behaviourtree';
import type { BrainInst } from '../../behaviours/src/types';
import { GetTick, GetTickTime, scheduler } from '@dontstarve-web/signals';
import type { TickUpdate } from '../../signals/src/gameTimeScheduler';

type AnyBrain = Brain<BehaviourContext>;
/** A BrainWrangler list: updaters, hibernaters, or one tick's waiters. */
type BrainList = Set<AnyBrain>;

/**
 * brain.lua BrainWrangler: which brains update this tick, which sleep until a tick, and which hibernate. The scheduler
 * runs BrainManager on the ticks it has brains to update, after SGManager, as update.lua Update does.
 */
export class BrainWrangler implements TickUpdate {
  instances = new Map<AnyBrain, BrainList | undefined>();
  updaters: BrainList = new Set();
  /** NOTES(JBK): Internal use for safely iterating over self.updaters. */
  private readonly _safe_updaters: (AnyBrain | undefined)[] = [];
  tickwaiters = new Map<number, BrainList>();
  hibernaters: BrainList = new Set();

  /** Lua 12-17: mainfunctions.lua OnRemoveEntity. */
  OnRemoveEntity(inst: { readonly brain?: AnyBrain }): void {
    // Lua 14: inst.brain and self.instances[inst.brain]
    if (inst.brain && this.instances.get(inst.brain)) {
      // Lua 15: self:RemoveInstance(inst.brain)
      this.RemoveInstance(inst.brain);
    }
  }

  // Not ported (Lua 20-36): BrainWrangler:NameList, a debug name for a list.

  /** Lua 38-53. */
  SendToList(inst: AnyBrain, list: BrainList | undefined): void {
    // Lua 40: local old_list = self.instances[inst]
    const old_list = this.instances.get(inst);
    // Lua 42: old_list and old_list ~= list
    if (old_list && old_list !== list) {
      // Lua 43-45: old_list[inst] = nil
      old_list.delete(inst);
      // Lua 47: self.instances[inst] = list
      this.instances.set(inst, list);
      // Lua 49-51: list[inst] = true
      list?.add(inst);
    }
  }

  /** Lua 55-59. */
  Wake(inst: AnyBrain): void {
    // Lua 56: self.instances[inst]
    if (this.instances.get(inst)) {
      // Lua 57: self:SendToList(inst, self.updaters)
      this.SendToList(inst, this.updaters);
    }
  }

  /** Lua 61-65. */
  Hibernate(inst: AnyBrain): void {
    // Lua 62: self.instances[inst]
    if (this.instances.get(inst)) {
      // Lua 63: self:SendToList(inst, self.hibernaters)
      this.SendToList(inst, this.hibernaters);
    }
  }

  /** Lua 67-86. */
  Sleep(inst: AnyBrain, time_to_wait: number): void {
    // Lua 68: local sleep_ticks = time_to_wait/GetTickTime()
    let sleep_ticks = time_to_wait / GetTickTime();
    // Lua 69: if sleep_ticks == 0 then sleep_ticks = 1 end
    if (sleep_ticks === 0) {
      sleep_ticks = 1;
    }
    // Lua 71: local target_tick = math.floor(GetTick() + sleep_ticks)
    const target_tick = Math.floor(GetTick() + sleep_ticks);
    // Lua 73: target_tick > GetTick()
    if (target_tick > GetTick()) {
      // Lua 74: local waiters = self.tickwaiters[target_tick]
      let waiters = this.tickwaiters.get(target_tick);
      // Lua 76: not waiters
      if (!waiters) {
        // Lua 77-78
        waiters = new Set();
        this.tickwaiters.set(target_tick, waiters);
      }
      // Lua 82: self:SendToList(inst, waiters)
      this.SendToList(inst, waiters);
    }
  }

  /** Lua 89-97. */
  RemoveInstance(inst: AnyBrain): void {
    // Lua 90: self:SendToList(inst, nil)
    this.SendToList(inst, undefined);
    // Lua 91: self.updaters[inst] = nil
    this.updaters.delete(inst);
    // Lua 92: self.hibernaters[inst] = nil
    this.hibernaters.delete(inst);
    // Lua 93-95: pairs(self.tickwaiters)
    for (const v of this.tickwaiters.values()) {
      v.delete(inst);
    }
    // Lua 96: self.instances[inst] = nil
    this.instances.delete(inst);
  }

  /** Lua 99-103. */
  AddInstance(inst: AnyBrain): void {
    // Lua 101: self.instances[inst] = self.updaters
    this.instances.set(inst, this.updaters);
    // Lua 102: self.updaters[inst] = true
    this.updaters.add(inst);
  }

  /** Lua 105-157: update.lua Update runs it for each tick since the last update. */
  Update(current_tick: number): void {
    // Lua 123: local waiters = self.tickwaiters[current_tick]
    const waiters = this.tickwaiters.get(current_tick);
    // Lua 124: waiters
    if (waiters) {
      // Lua 125: pairs(waiters)
      for (const k of waiters) {
        // Lua 127: self.updaters[k] = true
        this.updaters.add(k);
        // Lua 128: self.instances[k] = self.updaters
        this.instances.set(k, this.updaters);
      }
      // Lua 130: self.tickwaiters[current_tick] = nil
      this.tickwaiters.delete(current_tick);
    }
    // Lua 135: local count = 0
    let count = 0;
    // Lua 136: pairs(self.updaters)
    for (const k of this.updaters) {
      // Lua 137: k.inst.entity:IsValid() and not k.inst:IsAsleep()
      if (k.inst.isValid?.() !== false && !k.inst.IsAsleep?.()) {
        // Lua 138: count = count + 1
        count = count + 1;
        // Lua 139: self._safe_updaters[count] = k
        this._safe_updaters[count - 1] = k;
      }
    }
    // Lua 142: for i = 1, count
    for (let i = 1; i <= count; i++) {
      // Lua 143: local k = self._safe_updaters[i]
      const k = this._safe_updaters[i - 1]!;
      // Lua 144: self._safe_updaters[i] = nil
      this._safe_updaters[i - 1] = undefined;
      // Lua 146: k:OnUpdate()
      k.OnUpdate();
      // Lua 147: local sleep_amount = k:GetSleepTime()
      const sleep_amount = k.GetSleepTime();
      // Lua 148: sleep_amount
      if (sleep_amount !== undefined) {
        // Lua 149: sleep_amount > GetTickTime()
        if (sleep_amount > GetTickTime()) {
          // Lua 150: self:Sleep(k, sleep_amount)
          this.Sleep(k, sleep_amount);
        }
      } else {
        // Lua 154: self:Hibernate(k)
        this.Hibernate(k);
      }
    }
    this._safe_updaters.length = 0;
  }

  /** A world session starts with no brains, as main.lua starts with a new BrainManager. */
  Reset(): void {
    this.instances.clear();
    this.updaters.clear();
    this.tickwaiters.clear();
    this.hibernaters.clear();
    this._safe_updaters.length = 0;
  }

  /** The next tick with a brain to update: the coming one while there are updaters, else the first sleeper's. */
  nextTick(coming: number): number {
    if (this.updaters.size) {
      return coming;
    }
    let next = Infinity;
    for (const tick of this.tickwaiters.keys()) {
      next = Math.min(next, tick);
    }
    return next;
  }
}

/** brain.lua: `BrainManager = BrainWrangler()`, which update.lua Update runs after SGManager on each tick. */
export const BrainManager = new BrainWrangler();
scheduler.tickUpdates[1] = BrainManager;

/** scripts/brain.lua Brain: its tree updates when BrainManager has it among its updaters. */
export abstract class Brain<Inst extends BehaviourContext = BrainInst> {
  readonly inst: Inst;
  bt?: BT;
  stopped = true;
  paused = false;
  /** brain.lua self.events: AddEventHandler's handlers, which inst:PushEvent reaches. */
  private readonly events = new Map<string, (data: unknown) => void>();

  constructor(inst: Inst) {
    this.inst = inst;
  }

  protected abstract OnStart(): void;
  protected OnInitializationComplete?(): void;
  protected OnStop?(): void;
  protected DoUpdate?(): void;

  protected get context(): BehaviourContext {
    return this.inst;
  }

  /** Brain:AddEventHandler(event, fn). */
  AddEventHandler(event: string, fn: (data: unknown) => void): void {
    this.events.set(event, fn);
  }
  /** Brain:PushEvent: the handler for the event, if any, with the event's data. */
  PushEvent(event: string, data?: unknown): void {
    this.events.get(event)?.(data);
  }

  /** Lua 170-176. */
  ForceUpdate(): void {
    // Lua 171-173: self.bt:ForceUpdate()
    this.bt?.ForceUpdate();
    // Lua 175: BrainManager:Wake(self)
    BrainManager.Wake(this);
  }

  GetSleepTime(): number | undefined {
    return this.bt ? this.bt.GetSleepTime() : 0;
  }

  /** Lua 205-227: only EntityScript calls it. */
  _Start_Internal(): void {
    // Lua 206: not self.stopped
    if (!this.stopped) {
      return;
    }
    // Lua 208-209: self.OnStart
    this.OnStart();
    // Lua 211: self.stopped = false
    this.stopped = false;
    // Lua 212: not self.paused
    if (!this.paused) {
      // Lua 213: BrainManager:AddInstance(self)
      BrainManager.AddInstance(this);
    }
    // Lua 215-217: self.OnInitializationComplete
    this.OnInitializationComplete?.();
    // Not ported (Lua 219-225): modpostinitfns, as there are no mods.
  }

  /** Lua 245-258: only EntityScript calls it. */
  _Stop_Internal(): void {
    // Lua 246: self.stopped
    if (this.stopped) {
      return;
    }
    // Lua 248-249: self.OnStop
    this.OnStop?.();
    // Lua 251-253: self.bt:Stop()
    this.bt?.Stop();
    // Lua 254: self.stopped = true
    this.stopped = true;
    // Lua 255: not self.paused (already removed if paused)
    if (!this.paused) {
      // Lua 256: BrainManager:RemoveInstance(self)
      BrainManager.RemoveInstance(this);
    }
  }

  /** Lua 268-275. */
  Pause(): void {
    // Lua 269: not self.paused
    if (!this.paused) {
      // Lua 270: self.paused = true
      this.paused = true;
      // Lua 271: not self.stopped
      if (!this.stopped) {
        // Lua 272: BrainManager:RemoveInstance(self)
        BrainManager.RemoveInstance(this);
      }
    }
  }
  /** Lua 277-284. */
  Resume(): void {
    // Lua 278: self.paused
    if (this.paused) {
      // Lua 279: self.paused = false
      this.paused = false;
      // Lua 280: not self.stopped
      if (!this.stopped) {
        // Lua 281: BrainManager:AddInstance(self)
        BrainManager.AddInstance(this);
      }
    }
  }

  OnUpdate(): void {
    this.DoUpdate?.();
    this.bt?.Update();
  }
}
