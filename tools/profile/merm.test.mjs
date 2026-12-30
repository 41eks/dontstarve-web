import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import merm from './merm-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const record = async (...names) => {
  const { profile } = merm;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, 'merm', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
  });
  return recordings;
};

test('a `run` step calls the callback a follower setter registered', { skip: !sourceRoot }, async () => {
  const [{ operations }] = await record('leader');
  assert.deepEqual(
    operations.filter(op => op.kind === 'return' && op.name === 'SetCanBeRollCalledFn').map(op => op.args[0]),
    [true, false],
  );
});

test('a mummy replays with its own brain and the sg.mem its constructor wrote', { skip: !sourceRoot }, async () => {
  const [{ replay }] = await record('replay-mummy');
  const files = new Set(replay.operations.map(op => op.source?.file));
  assert.ok(files.has('brains/mummymermbrain.lua'));
  assert.ok(!files.has('brains/mermbrain.lua'));
  assert.deepEqual(
    replay.operations.filter(op => op.target === 'sg' && op.kind === 'transition').map(op => op.name),
    ['init', 'idle', 'hn_walk_start', 'hn_walk', 'hn_walk'],
  );
});
