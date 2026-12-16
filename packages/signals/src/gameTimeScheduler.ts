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
}

/** Floating-point slack between a sum of frame times and the tick it stands for. */
const TICK_EPSILON = 1e-6;

/** One task queue per running scene. Time advances only with active game time. */
export class GameTimeScheduler {
  private time: number;
  private finished: number;
  private readonly tasks: ScheduledTask[] = [];
  private nextOrder = 0;
  private disposed = false;
  /** Runs on each tick it asks for, after the tasks due by that tick. */
  tickUpdate?: TickUpdate;

  constructor(initialTime = 0) {
    if (!Number.isFinite(initialTime) || initialTime < 0) {
      throw new RangeError('Invalid game time');
    }
    this.time = initialTime;
    this.finished = initialTime;
  }

  get now(): number {
    return this.time;
  }
  /** Where the last advance ended: the ticks up to it are over, even for what was added to them since. */
  get finishedTime(): number {
    return this.finished;
  }

  schedule(delay: number, run: () => void): () => void {
    if (this.disposed) {
      throw new Error('Game-time scheduler has been disposed');
    }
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
    if (this.disposed) {
      return;
    }
    // Callbacks observe their actual deadline, even when one frame crosses several tasks.
    while (!this.disposed) {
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
    this.time = time;
    this.finished = time;
  }

  dispose(): void {
    this.disposed = true;
    for (const task of this.tasks) {
      task.index = -1;
      task.run = undefined;
    }
    this.tasks.length = 0;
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
