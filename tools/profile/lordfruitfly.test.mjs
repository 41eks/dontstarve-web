import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import lordFruitFly from './lordfruitfly-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const record = names => {
  const { profile } = lordFruitFly;
  return recordPrefab(sourceRoot, profile.file, 'lordfruitfly', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
  }).then(({ recordings }) => recordings.map(({ replay, operations }) => replay?.operations ?? operations));
};
const calls = (operations, target, name) =>
  operations.filter(op => op.kind === 'call' && op.target === target && op.name === name).map(op => op.args);

test('`flies` counts the followers SpawnFruitFly makes and plants PLANTWEED weeds', { skip: !sourceRoot }, async () => {
  const [sow, buzz] = await record(['replay-buzz', 'replay-sow']);
  // One follower already: three more, and none once there are four.
  assert.equal(calls(buzz, 'spawned.follower', 'SetLeader').length, 3);
  assert.deepEqual(calls(buzz, 'spawned.sg', 'GoToState'), [['land'], ['land'], ['land']]);
  assert.deepEqual(calls(sow, 'spawned', 'on_planted'), [[true, true]]);
  assert.equal(sow.filter(op => op.target === 'target' && op.kind === 'remove' && op.name === 'soil').length, 1);
});

test('`planttarget` and `targeting` keep two flies off one crop', { skip: !sourceRoot }, async () => {
  const stressed = operations =>
    operations.filter(op => op.name === 'SetStressed' && op.kind === 'call').map(op => op.target);
  const [taken, minion] = await record(['replay-crop-taken', 'replay-minion-attackplant']);
  assert.deepEqual(stressed(taken), ['target.other.farmplantstress']);
  assert.deepEqual(stressed(minion), ['target.other.farmplantstress']);
});

test('`worldTags` answers FindFirstEntityWithTag, and `height` lands a fly', { skip: !sourceRoot }, async () => {
  const [seeds, land] = await record(['master-seeds', 'replay-land']);
  const loot = calls(seeds, 'components.lootdropper', 'AddChanceLoot');
  assert.equal(loot.length, 8);
  assert.ok(loot.every(([seed]) => seed.endsWith('_seeds')));
  assert.deepEqual(calls(land, 'Physics', 'Teleport'), [[0, 0, 0]]);
});
