import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import lunarThrallPlant from './lunarthrall-plant-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const record = async name => {
  const { profile } = lunarThrallPlant;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, lunarThrallPlant.prefab, {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(scenario => scenario.name === name),
  });
  return recordings[0].replay.operations;
};
const named = (operations, target, name) =>
  operations.filter(op => op.target === target && op.name === name).map(op => op.args);

test(
  'replay.thrall: a vine stands in for the spawned one and its death tires the plant',
  { skip: !sourceRoot },
  async () => {
    const operations = await record('replay-vine');
    assert.deepEqual(named(operations, 'global', 'SpawnPrefab'), [
      ['lunarthrall_plant_vine_end', 'vine'],
      ['lunarthrall_plant_vine_end', 'vine2'],
    ]);
    assert.equal(named(operations, 'target.vine.freezable', 'SetRedirectFn').length, 1);
    assert.equal(named(operations, 'target.vine', 'ChooseAction').length, 1);
    const killed = operations.find(op => op.target === 'target.vine.health' && op.name === 'Kill');
    const tired = operations.find(op => op.target === 'sg' && op.kind === 'transition' && op.name === 'tired_pre');
    assert.equal(tired.tick, killed.tick);
  },
);

test('replay.thrall: the ice events answer IsFrozen, and the vine freezes in step', { skip: !sourceRoot }, async () => {
  const operations = await record('replay-frozen-vine');
  assert.deepEqual(named(operations, 'target.vine.sg', 'GoToState'), [['sync_frozen'], ['sync_thaw'], ['hit']]);
});

test('replay.thrall: the infested bush is paused, sized and given back', { skip: !sourceRoot }, async () => {
  const operations = await record('replay-infest-short');
  assert.deepEqual(named(operations, 'inst', 'targetsize'), [['short']]);
  assert.deepEqual(named(operations, 'target.bush.growable', 'Pause'), [['lunarthrall_plant']]);
  assert.deepEqual(named(operations, 'target.bush.growable', 'Resume'), [['lunarthrall_plant']]);
});
