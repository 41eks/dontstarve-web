import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import houndcorpse from './houndcorpse-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('houndcorpse'), 'utf8'));
const scene = name => scenes.find(recorded => recorded.name === name);
/** The ticks at which `entity` recorded `name`. */
const ticks = (recorded, entity, name) =>
  recorded.operations.filter(op => op.entity === entity && op.name === name).map(({ tick }) => tick);

test('only lunar ground leaves a corpse, with the build of the dead hound', () => {
  const mutates = scene('hound-mutates');
  const [made] = ticks(mutates, 'houndcorpse#1', 'SpawnPrefab');
  assert.deepEqual(ticks(mutates, 'subject', 'Remove'), [made]);
  const { value } = mutates.operations.find(op => op.kind === 'save');
  assert.deepEqual([value.bank_hash, value.build_hash], ['hound', 'hound_ocean']);
  assert.deepEqual(value.corpse_loot, ['monstermeat']);
  assert.deepEqual(ticks(scene('hound-fades-elsewhere'), 'houndcorpse#1', 'SpawnPrefab'), []);
});

test('the corpse waits 4 to 5 s, and lets the mutated hound out 105 ticks later with the loot', () => {
  const mutates = scene('hound-mutates');
  const [made] = ticks(mutates, 'houndcorpse#1', 'SpawnPrefab');
  const [starts] = ticks(mutates, 'houndcorpse#1', 'corpse_prerift_mutate');
  const [rises] = ticks(mutates, 'mutatedhound#1', 'SpawnPrefab');
  assert.ok(starts - made >= 120 && starts - made <= 152, `${starts - made}`);
  assert.equal(rises - starts, 105);
  assert.deepEqual(ticks(mutates, 'monstermeat#1', 'SpawnPrefab'), [rises]);
});

test('a call step takes a number: the corpse is kept for two seconds and then fades', () => {
  const fades = scene('corpse-fades');
  const { args } = fades.operations.find(op => op.name === 'timer:StartTimer');
  assert.deepEqual(args, ['erode_timer', 2]);
  assert.deepEqual(ticks(fades, 'subject', 'timer:StopTimer'), [62]);
  assert.equal(ticks(fades, 'subject', 'Remove').length, 1);
});

test('the scenes record the same again', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { file, scenes: declared, requires, stubs } = houndcorpse.profile;
  const names = ['hound-mutates', 'hound-fades-elsewhere', 'corpse-fades'];
  const recorded = await recordPrefab(sourceRoot, file, 'houndcorpse', {
    scenarios: [],
    requires,
    stubs,
    scenes: declared.filter(({ name }) => names.includes(name)),
  });
  for (const again of recorded.scenes) {
    assert.deepEqual(JSON.parse(JSON.stringify(again.operations)), scene(again.name).operations, again.name);
  }
});
