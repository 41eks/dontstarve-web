import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import lunarThrallVine from './lunarthrall-vine-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const record = async name => {
  const { profile } = lunarThrallVine;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, lunarThrallVine.prefab, {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(scenario => scenario.name === name),
  });
  return recordings[0].replay.operations;
};
const sentTo = (operations, entity) =>
  operations.filter(op => op.entity === entity && op.target === 'sg' && op.name === 'GoToState').map(op => op.args[0]);

test(
  'replay.vine: the ice goes on to the weak nub alone, which is hit as it breaks',
  { skip: !sourceRoot },
  async () => {
    const operations = await record('replay-frozen');
    assert.deepEqual(
      sentTo(operations, 3).filter(state => !state.startsWith('nub_')),
      ['sync_frozen', 'sync_thaw', 'hit'],
    );
    assert.ok(sentTo(operations, 2).every(state => state.startsWith('nub_')));
  },
);

test('replay.vine: the nub the killing blow came through dies with the vine', { skip: !sourceRoot }, async () => {
  const operations = await record('replay-death-by-nub');
  assert.equal(sentTo(operations, 3).at(-1), 'death');
  assert.ok(operations.some(op => op.target === 'target.plant' && op.name === 'vinekilled'));
  assert.deepEqual(
    operations
      .filter(op => op.name === 'ErodeAway')
      .map(op => op.entity)
      .slice(0, 3),
    [4, 3, 2],
  );
});
