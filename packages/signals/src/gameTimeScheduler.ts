interface ScheduledTask {
  at: number;
  order: number;
  /** -1 after cancellation or execution, so retained cancellation handles stay harmless. */
  index: number;
  run?: () => void;
}

/**
 * update.lua Update: what follows RunScheduler on a tick (SGManager, then BrainManager). Ticks are the scheduler's
 * whole numbers; a manager never works one out from the game time.
 */
export interface TickUpdate {
  /** The next tick with work, `coming` being the first whose update has not run; Infinity while there is none. */
  nextTick(coming: number): number;
  Update(tick: number): void;
  /** A new session drops the graphs of the previous one, as the scheduler drops its tasks. */
  Reset(): void;
}

/** TheSim:GetTickTime() */
const TICK_TIME = 1 / 30;
/** Slack, in ticks, between a sum of frame times and the tick it stands for: scheduler.lua 282's 0.0001. */
const TICK_EPSILON = 1e-4;

/**
 * scheduler.lua Scheduler: the game-time task queue. There is one, `scheduler`, as the Lua's global; time advances only
 * with active game time.
 */
class GameTimeScheduler {
  private time = 0;
  /** TheSim:GetTick(): the tick `time` is in. Only this class turns game time into ticks. */
  private tick = 0;
  /** update.lua last_tick_seen: the updates of the ticks up to it are over, even for what was added to them since. */
  private last_tick_seen = 0;
  private readonly tasks: ScheduledTask[] = [];
  private nextOrder = 0;
  /** Counts Reset calls: an advance stops where a task or tick reset the session under it. */
  private session = 0;
  /**
   * What runs on each tick one of them asks for, after the tasks due by that tick, in update.lua's order: 0 is
   * SGManager:Update(i), 1 is BrainManager:Update(i). Each runs on that tick only if it has work on it.
   */
  readonly tickUpdates: (TickUpdate | undefined)[] = [];

  /**
   * A world session starts: TheSim's clock restarts at `time` (a save's elapsed seconds, or 0), and the previous
   * session's tasks and graphs are dropped. Their cancellation handles stay harmless.
   */
  Reset(time = 0): void {
    if (!Number.isFinite(time) || time < 0) {
      throw new RangeError('Invalid game time');
    }
    for (const task of this.tasks) {
      task.index = -1;
      task.run = undefined;
    }
    this.tasks.length = 0;
    this.time = time;
    this.tick = Math.floor(time / TICK_TIME + TICK_EPSILON);
    this.last_tick_seen = this.tick;
    this.session++;
    for (const update of this.tickUpdates) {
      update?.Reset();
    }
  }

  get now(): number {
    return this.time;
  }
  /** TheSim:GetTick() */
  GetTick(): number {
    return this.tick;
  }

  /**
   * scheduler.lua GetListForTimeFromNow: the time of the tick a task `delay` from now runs on. Tasks run on whole ticks,
   * the next one at the earliest, and count from the tick the game time is in: the Lua's GetTime() has no part of one.
   */
  GetTimeFromNow(delay: number): number {
    const wakeuptick = Math.ceil(this.tick + delay / TICK_TIME - TICK_EPSILON);
    return Math.max(wakeuptick, this.tick + 1) * TICK_TIME;
  }

  /** Run `run` on the tick `delay` seconds from now falls on, as GetTimeFromNow rounds it. */
  schedule(delay: number, run: () => void): () => void {
    if (!Number.isFinite(delay) || delay < 0) {
      throw new RangeError('Invalid task delay');
    }
    const task: ScheduledTask = {
      at: this.GetTimeFromNow(delay),
      order: this.nextOrder++,
      index: this.tasks.length,
      run,
    };
    this.tasks.push(task);
    this.siftUp(task.index);
    return () => {
      if (task.index < 0) {
        return;
      }
      this.removeTask(task.index);
      task.run = undefined;
    };
  }

  advance(dt: number): void {
    this.advanceTo(this.time + dt);
  }

  advanceTo(time: number): void {
    if (!Number.isFinite(time) || time < this.time) {
      throw new RangeError('Game time must be monotonic');
    }
    const session = this.session;
    const target = Math.floor(time / TICK_TIME + TICK_EPSILON);
    // Callbacks observe their actual deadline, even when one frame crosses several tasks.
    while (session === this.session) {
      const next = this.nextTick();
      if (this.tasks.length && this.tasks[0].at <= Math.min(time, next * TICK_TIME) + TICK_EPSILON * TICK_TIME) {
        const task = this.removeTask(0);
        this.moveTo(Math.min(task.at, time));
        const run = task.run!;
        task.run = undefined;
        run();
      } else if (next <= target) {
        this.time = Math.max(this.time, Math.min(next * TICK_TIME, time));
        this.tick = next;
        this.last_tick_seen = next;
        // for i = last_tick_seen + 1, tick: SGManager:Update(i), then BrainManager:Update(i).
        for (const update of this.tickUpdates) {
          if (update && update.nextTick(next) <= next) {
            update.Update(next);
          }
          if (session !== this.session) {
            return;
          }
        }
      } else {
        break;
      }
    }
    if (session === this.session) {
      this.moveTo(time);
      this.last_tick_seen = this.tick;
    }
  }

  /** Time reaches `time`: the ticks before it are over, and a tick it is right on still has its update to come. */
  private moveTo(time: number): void {
    this.time = Math.max(this.time, time);
    const ticks = this.time / TICK_TIME;
    this.tick = Math.max(this.tick, Math.floor(ticks + TICK_EPSILON));
    this.last_tick_seen = Math.max(this.last_tick_seen, Math.ceil(ticks - TICK_EPSILON) - 1);
  }

  /** The earliest tick one of the tick updates has work on. */
  private nextTick(): number {
    let tick = Infinity;
    for (const update of this.tickUpdates) {
      tick = Math.min(tick, update?.nextTick(this.last_tick_seen + 1) ?? Infinity);
    }
    return tick;
  }

  /** Deadline first, insertion order second: equal-deadline tasks retain FIFO semantics. */
  private before(a: ScheduledTask, b: ScheduledTask): boolean {
    return a.at < b.at || (a.at === b.at && a.order < b.order);
  }

  /** Indexed removal avoids both linear searches and cancelled-task tombstones. */
  private removeTask(index: number): ScheduledTask {
    const task = this.tasks[index],
      last = this.tasks.pop()!;
    task.index = -1;
    if (index < this.tasks.length) {
      this.tasks[index] = last;
      last.index = index;
      if (index > 0 && this.before(last, this.tasks[(index - 1) >>> 1])) {
        this.siftUp(index);
      } else {
        this.siftDown(index);
      }
    }
    return task;
  }

  private siftUp(index: number): void {
    const task = this.tasks[index];
    while (index > 0) {
      const parentIndex = (index - 1) >>> 1,
        parent = this.tasks[parentIndex];
      if (!this.before(task, parent)) {
        break;
      }
      this.tasks[index] = parent;
      parent.index = index;
      index = parentIndex;
    }
    this.tasks[index] = task;
    task.index = index;
  }

  private siftDown(index: number): void {
    const task = this.tasks[index],
      length = this.tasks.length;
    while (index * 2 + 1 < length) {
      let childIndex = index * 2 + 1;
      if (childIndex + 1 < length && this.before(this.tasks[childIndex + 1], this.tasks[childIndex])) {
        childIndex++;
      }
      const child = this.tasks[childIndex];
      if (!this.before(child, task)) {
        break;
      }
      this.tasks[index] = child;
      child.index = index;
      index = childIndex;
    }
    this.tasks[index] = task;
    task.index = index;
  }
}

export type { GameTimeScheduler };

/** scheduler.lua: `scheduler = Scheduler()`, the game-time scheduler every entity, component and graph runs on. */
export const scheduler = new GameTimeScheduler();

/** mainfunctions.lua GetTime: the game time. Unlike the Lua's GetTick() * ticktime, it also stops between ticks. */
export function GetTime(): number {
  return scheduler.now;
}

/** mainfunctions.lua GetTickTime: TheSim:GetTickTime(), the length of a simulation tick. */
export function GetTickTime(): number {
  return TICK_TIME;
}

/** mainfunctions.lua GetTick: TheSim:GetTick(), the tick the game time is in. */
export function GetTick(): number {
  return scheduler.GetTick();
}
