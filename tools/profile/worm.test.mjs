import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import wormPrefab from './worm-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const replayOf = async scenario => {
  const { profile } = wormPrefab;
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'worm', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(({ name }) => name === scenario),
  });
  return snapshot.recordings[0].replay.operations;
};
const entered = operations => operations.filter(({ kind }) => kind === 'transition').map(({ name }) => name);

test(
  'a periodic step runs the task of the constructor on the source knownlocations',
  { skip: !sourceRoot },
  async () => {
    const operations = await replayOf('replay-home');
    const looked = operations.filter(o => o.kind === 'functionCall' && o.function?.name === 'LookForHome');
    assert.equal(looked.length, 2);
    // The first run settles home, so the brain walks there and the second ends the task.
    assert.deepEqual(entered(operations), ['idle', 'walk_start']);
    assert.ok(operations.some(({ name, tick }) => name === 'Cancel' && tick === looked[1].tick));
  },
);

test('an arrive step ends the walk with the success of its action', { skip: !sourceRoot }, async () => {
  const states = entered(await replayOf('replay-lure'));
  assert.deepEqual(states, ['idle', 'walk_start', 'lure_enter', 'lure', 'lure_exit', 'idle_enter']);
});

test('a run step hands a callback the replay target it names', { skip: !sourceRoot }, async () => {
  const operations = await replayOf('replay-lure-near');
  const near = operations.filter(o => o.kind === 'functionCall' && o.function?.name === 'playernear');
  assert.deepEqual(
    near.map(({ args }) => args[1].id ?? args[1].target),
    ['player', 'player'],
  );
});
