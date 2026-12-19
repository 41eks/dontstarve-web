import { afterEach } from 'vitest';
import { createSignal, scheduler, type ReadonlySignal } from '../../packages/signals/src';
import { WorldPerishClock } from '../../packages/componets/src/worldperishclock';

const worlds: { dispose(): void }[] = [];
afterEach(() => {
  for (const world of worlds.splice(0)) {
    world.dispose();
  }
});

/**
 * A world session at `initialTime`: the scheduler restarts there. World time records its integral before the scheduler
 * executes crossed deadlines.
 */
export function createPerishWorld(temperature: ReadonlySignal<number> = createSignal(20), initialTime = 0) {
  scheduler.Reset(initialTime);
  const perishClock = new WorldPerishClock(temperature, initialTime);
  const world = {
    perishClock,
    advance(dt: number) {
      perishClock.OnUpdate(dt);
      scheduler.advanceTo(perishClock.GetTick().time);
    },
    dispose() {
      perishClock.dispose();
    },
  };
  worlds.push(world);
  return world;
}
