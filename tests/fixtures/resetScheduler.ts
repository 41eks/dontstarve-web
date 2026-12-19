import { beforeEach } from 'vitest';
import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import { ResetUpdatingEnts } from '../../packages/prefab/src/update';

// The game clock is global, as scheduler.lua's `scheduler`: each test starts a new session at game time 0, without the
// previous test's tasks, stategraphs or updating entities.
beforeEach(() => {
  scheduler.Reset();
  ResetUpdatingEnts();
});
