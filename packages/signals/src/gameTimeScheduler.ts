interface ScheduledTask {
  at: number;
  order: number;
  /** -1 after cancellation or execution, so retained cancellation handles stay harmless. */
  index: number;
  run?: () => void;
}

/** update.lua Update: what follows RunScheduler on a tick (SGManager). It names the next tick it has work on. */
export interface TickUpdate {
  /** Game time of the next tick with work, or undefined while there is none. */
  nextTickTime(): number | undefined;
  update(): void;
  /** A new session drops the graphs of the previous one, as the scheduler drops its tasks. */
  Reset(): void;
}

/** Floating-point slack between a sum of frame times and the tick it stands for. */
const TICK_EPSILON = 1e-6;

/**
 * scheduler.lua Scheduler: the game-time task queue. There is one, `scheduler`, as the Lua's global; time advances only
 * with active game time.
 */
class GameTimeScheduler {
  private time = 0;
  private finished = 0;
  private readonly tasks: ScheduledTask[] = [];
  private nextOrder = 0;
  /** Counts Reset calls: an advance stops where a task or tick reset the session under it. */
  private session = 0;
  /** Runs on each tick it asks for, after the tasks due by that tick. */
  tickUpdate?: TickUpdate;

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
    this.finished = time;
    this.session++;
    this.tickUpdate?.Reset();
  }

  get now(): number {
    return this.time;
  }
  /** Where the last advance ended: the ticks up to it are over, even for what was added to them since. */
  get finishedTime(): number {
    return this.finished;
  }

  schedule(delay: number, run: () => void): () => void {
    if (!Number.isFinite(delay) || delay < 0) {
      throw new RangeError('Invalid task delay');
    }
    const task: ScheduledTask = { at: this.time + delay, order: this.nextOrder++, index: this.tasks.length, run };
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
    // Callbacks observe their actual deadline, even when one frame crosses several tasks.
    while (session === this.session) {
      const tick = this.tickUpdate?.nextTickTime() ?? Infinity;
      if (this.tasks.length && this.tasks[0].at <= Math.min(time, tick) + TICK_EPSILON) {
        const task = this.removeTask(0);
        this.time = Math.max(this.time, Math.min(task.at, time));
        const run = task.run!;
        task.run = undefined;
        run();
      } else if (tick <= time + TICK_EPSILON) {
        this.time = Math.max(this.time, Math.min(tick, time));
        this.tickUpdate!.update();
      } else {
        break;
      }
    }
    if (session === this.session) {
      this.time = time;
      this.finished = time;
    }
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

/** mainfunctions.lua GetTime: TheSim:GetTick() * ticktime, the game time of the current tick. */
export function GetTime(): number {
  return scheduler.now;
}
