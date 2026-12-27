import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import handsPrefab from './shadowthrall-hands-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const replayOf = async scenario => {
  const { profile } = handsPrefab;
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'shadowthrall_hands', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(({ name }) => name === scenario),
  });
  return snapshot.recordings[0].replay.operations;
};

test(
  "a teammate's statemem.devoured is a replay entity, and IsRecentTarget remembers the target before this one",
  { skip: !sourceRoot },
  async () => {
    const operations = await replayOf('replay-devoured-retarget');
    // Tick 45: the devoured player is the target. Tick 135: it was the target before the pig. Tick 225: nothing waits.
    const retargets = operations.filter(o => o.kind === 'functionCall' && o.function?.name === 'RetargetFn');
    assert.deepEqual(
      retargets.map(({ tick, returns }) => [tick, returns.length]),
      [
        [45, 0],
        [135, 0],
        [225, 1],
      ],
    );
  },
);

test('a teammate that devoured the shared target takes its turn first', { skip: !sourceRoot }, async () => {
  const operations = await replayOf('replay-devoured');
  const turns = operations.filter(o => o.kind === 'functionCall' && o.function?.name === 'IsTheirTurnToAttack');
  assert.ok(turns.some(({ returns }) => returns[0] === true));
});
