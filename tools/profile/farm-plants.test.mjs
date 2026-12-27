import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import farmPlants from './farm-plants-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

async function record(...names) {
  const { profile } = farmPlants;
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'farm_plants', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
  });
  return name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
}

const named = (recording, name) => recording.operations.filter(op => op.name === name).map(op => op.args);

test(
  'the plants on a tile, a world component answer and the queries give each stress its loot',
  { skip: !sourceRoot },
  async () => {
    const recorded = await record('grow-low-stress', 'grow-moderate-stress', 'grow-high-stress');
    assert.deepEqual(named(recorded('grow-low-stress'), 'SetLoot')[0], [['carrot', 'carrot_seeds', 'carrot_seeds']]);
    assert.deepEqual(named(recorded('grow-moderate-stress'), 'SetLoot'), [[['carrot', 'carrot_seeds']]]);
    assert.deepEqual(named(recorded('grow-high-stress'), 'SetLoot'), [[['carrot']]]);
  },
);

test('sortedChoices draws in key order, and a removed entity is no longer valid', { skip: !sourceRoot }, async () => {
  const recorded = await record('seed-grow', 'seed-weed');
  const [[weights, picked]] = named(recorded('seed-grow'), 'weighted_random_choice');
  // Autumn doubles the plants that like it; carrots do and dragonfruit does not.
  assert.equal(weights.carrot, 5);
  assert.equal(weights.dragonfruit, 0.5);
  const names = Object.keys(weights).sort();
  let threshold = 0.5 * names.reduce((sum, name) => sum + weights[name], 0);
  assert.equal(
    picked,
    names.find(name => (threshold -= weights[name]) <= 0),
  );
  // The seed removed itself in SetStage, so growable starts no further growth on it.
  const { entity, operations } = recorded('seed-grow');
  const removed = operations.findIndex(op => op.entity === entity && op.name === 'Remove');
  assert.ok(removed > 0);
  assert.ok(!operations.slice(removed).some(op => op.entity === entity && op.name === 'DoTaskInTime'));
  assert.match(named(recorded('seed-weed'), 'weighted_random_choice')[0][1], /^weed_/);
});

test('a found light answers its radius, which keeps a plant growing at night', { skip: !sourceRoot }, async () => {
  const { operations } = (await record('night'))('night');
  const growth = operations
    .slice(operations.findIndex(op => op.name === 'FindEntities'))
    .filter(op => ['FindEntities', 'DoTaskInTime', 'Cancel'].includes(op.name));
  // Dark (Pause), then a light within .7 of its radius (Resume), then one too far (Pause).
  assert.deepEqual(
    growth.slice(0, 6).map(op => op.name),
    ['FindEntities', 'Cancel', 'FindEntities', 'DoTaskInTime', 'FindEntities', 'Cancel'],
  );
});
