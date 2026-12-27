import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import slurtlePrefab from './slurtle-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test('a pickable target is picked once, by the entity that acts', { skip: !sourceRoot }, async () => {
  const { profile } = slurtlePrefab;
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'slurtle', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(({ name }) => name === 'replay-pick'),
  });
  const { operations } = snapshot.recordings[0].replay;
  const picks = operations.filter(({ target, name }) => target === 'target.bush.pickable' && name === 'Pick');
  assert.deepEqual(
    picks.map(({ args }) => args[0].target),
    ['inst'],
  );
  // CanBePicked is false from then on, so slurtlebrain.lua stays idle after the steal state.
  const entered = operations.filter(({ kind }) => kind === 'transition').map(({ name }) => name);
  assert.deepEqual(entered, ['init', 'idle', 'steal', 'idle']);
});
