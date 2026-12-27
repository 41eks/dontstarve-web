import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import fissurePrefab from './fissure-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'records the fissure states with the manager, the clip and the children a scenario names',
  {
    skip: !sourceRoot,
  },
  async () => {
    const { profile } = fissurePrefab;
    const names = new Set(['master', 'master-controlled', 'master-controlled-load']);
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'fissure', {
      ...profile,
      scenarios: profile.scenarios.filter(({ name }) => names.has(name)),
    });
    const operations = name => snapshot.recordings.find(({ scenario }) => scenario.name === name).operations;
    // childrenOutside: returnchildren reaches the components of the child that has them, and only those.
    assert.equal(operations('master').filter(op => op.source.line === 55).length, 1);
    assert.deepEqual(operations('master').find(op => op.source.line === 64).args, [0]);
    // currentAnimation: the first animover comes before the queue reaches idle_open_rift.
    const controlled = operations('master-controlled');
    assert.equal(controlled.filter(op => op.name === 'OnFissureAnimationsFinished').length, 1);
    // worldReturns 'self': GetControlledFissure() == inst turns wild's calm change into an instant `controlled`.
    const loaded = operations('master-controlled-load');
    assert.ok(loaded.some(op => op.name === '_nofissurechildren' && op.args[0] === true));
    assert.ok(!loaded.some(op => op.name === 'DoTaskInTime' && op.source.line === 291));
  },
);
