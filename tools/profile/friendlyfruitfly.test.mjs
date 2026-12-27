import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import friendlyFruitFly from './friendlyfruitfly-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test('a `farmplant` replay entity is chosen while unhappy and tended once', { skip: !sourceRoot }, async () => {
  const { profile } = friendlyFruitFly;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, 'friendlyfruitfly', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(({ name }) => ['replay-tend', 'replay-no-crop'].includes(name)),
  });
  const [tend, noCrop] = recordings.map(({ replay }) => replay.operations);
  const tended = operations => operations.filter(op => op.name === 'TendTo' && op.kind === 'call');
  assert.equal(tended(tend).length, 1);
  assert.deepEqual(
    tend.filter(op => op.kind === 'transition').map(op => op.name),
    ['taunt', 'plant_dance', 'plant_dance_pst', 'idle'],
  );
  // Happy crops, stages that are not tendable, killjoys and crops out of sight get no action.
  assert.equal(noCrop.filter(op => op.kind === 'actionIntent').length, 0);
  assert.equal(tended(noCrop).length, 0);
});
