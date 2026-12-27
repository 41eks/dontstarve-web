import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import rockyPrefab from './rocky-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test('a doer with a leader component leads who takes the item it holds for them', { skip: !sourceRoot }, async () => {
  const { profile } = rockyPrefab;
  const names = new Set(['befriend', 'forgive']);
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'rocky', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => names.has(name)),
  });
  const calls = scenario =>
    snapshot.recordings
      .find(recording => recording.scenario.name === scenario)
      .operations.filter(({ name }) => ['AddFollower', 'AddLoyaltyTime'].includes(name))
      .map(({ name, args }) => (name === 'AddLoyaltyTime' ? [name, args[0]] : [name]));
  // itemsHeld: GetGrandOwner() is the rocky, so rocky.lua 109-142 accepts the rock; doer.leader takes the follower.
  assert.deepEqual(calls('befriend'), [['AddFollower'], ['AddLoyaltyTime', 180]]);
  assert.deepEqual(calls('forgive'), []);
});
