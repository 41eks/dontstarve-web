import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import slurtleholePrefab from './slurtlehole-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test('records the slurtlehole child spawner and explosive callbacks', { skip: !sourceRoot }, async () => {
  const { profile } = slurtleholePrefab;
  const names = new Set(['master', 'master-explode']);
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'slurtlehole', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => names.has(name)),
  });
  const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const operations = recording('master').operations;
  const rare = operations.find(op => op.target === 'components.childspawner' && op.name === 'SetRareChild');
  assert.deepEqual(rare.args, ['snurtle', 0.1]);
  const spawned = operations.find(op => op.target === 'components.childspawner' && op.name === 'SpawnChild');
  assert.equal(spawned.args[0].target, 'inst');
  assert.equal(spawned.args[1].target, 'inst');
  const explode = recording('master-explode').operations;
  assert.ok(explode.some(op => op.target === 'components.explosive' && op.name === 'SetOnExplodeFn'));
  assert.deepEqual(
    explode.find(op => op.target === 'global' && op.name === 'SpawnPrefab').args[0],
    'explode_small_slurtlehole',
  );
});
