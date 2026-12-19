import { beforeEach } from 'vitest';
import { scheduler } from '../../packages/signals/src/gameTimeScheduler';

// The game clock is global, as scheduler.lua's `scheduler`: each test starts a new session at game time 0, without the
// previous test's tasks or stategraphs.
beforeEach(() => scheduler.Reset());
