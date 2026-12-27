import { expect, it } from 'vitest';
import type { BehaviourContext } from '../../behaviours/src/behaviourtree';
import { GetTick, GetTime, scheduler } from '../../signals/src/gameTimeScheduler';
import { FRAMES, SGManager } from '../../stategraphs/src/stategraph';
import { Brain, BrainManager } from '../src/brain';

type Graph = Parameters<typeof SGManager.AddInstance>[0];

/** Seconds a frame may end before the tick it stands for: inside, around and beyond the scheduler's slack. */
const SHORTFALLS = [0, 5e-7, 2e-6, 5e-6];

function graph(sleep: number, ticks: number[]): Graph {
  return {
    stopped: false,
    isValid: () => true,
    Update() {
      ticks.push(GetTick());
      return sleep;
    },
    handleEvents() {},
    clearBufferedEvents() {},
  };
}

class SleepyBrain extends Brain<BehaviourContext> {
  readonly ticks: number[] = [];
  private readonly sleep: number;
  constructor(sleep: number, asleep = false) {
    super({ getTime: GetTime, random: () => 0, IsAsleep: () => asleep });
    this.sleep = sleep;
  }
  protected OnStart(): void {}
  protected override DoUpdate(): void {
    this.ticks.push(GetTick());
    if (this.ticks.length > 100) {
      throw new Error('The brain updates without time advancing');
    }
  }
  override GetSleepTime(): number {
    return this.sleep;
  }
}

it.each(SHORTFALLS)('wakes a sleeping graph beside a busy one when a frame ends %d s before its tick', shortfall => {
  const busy: number[] = [];
  const sleeper: number[] = [];
  SGManager.AddInstance(graph(0, busy));
  SGManager.AddInstance(graph(3 * FRAMES, sleeper));
  for (let tick = 1; tick <= 12; tick++) {
    scheduler.advanceTo(tick * FRAMES - shortfall);
  }
  scheduler.advanceTo(12 * FRAMES);
  // Each tick runs once, in order, and the sleeper is back every third tick.
  expect(busy).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  expect(sleeper).toEqual([1, 4, 7, 10]);
});

it.each(SHORTFALLS)('sleeps a brain past the tick it ran on when a frame ends %d s before it', shortfall => {
  for (const offscreen of [false, true]) {
    scheduler.Reset();
    const brain = new SleepyBrain(1.5 * FRAMES);
    BrainManager.AddInstance(brain);
    if (offscreen) {
      // An off-screen brain stays among the updaters.
      BrainManager.AddInstance(new SleepyBrain(0, true));
    }
    for (let tick = 1; tick <= 5; tick++) {
      scheduler.advanceTo(tick * FRAMES - shortfall);
    }
    scheduler.advanceTo(5 * FRAMES);
    expect(brain.ticks).toEqual([1, 2, 3, 4, 5]);
  }
});
