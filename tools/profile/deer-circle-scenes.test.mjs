import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import circles from './deer-ice-circle-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('deer_ice_circle'), 'utf8'));
const { operations } = scenes.find(({ name }) => name === 'fire-and-ice');
const ticks = (entity, ...names) =>
  operations.filter(op => op.entity === entity && names.includes(op.name)).map(op => [op.name, op.tick]);
const STATES = ['onignite', 'onextinguish', 'freeze', 'onthaw', 'unfreeze'];

test('ice puts out what the fire lit, and freezes it once it takes effect', () => {
  // Put into the fire at 60 and into the ice at 100, which takes effect at 102.
  const [lit, out, frozen] = ticks('subject', ...STATES);
  assert.deepEqual(
    [lit, out, frozen],
    [
      ['onignite', 91],
      ['onextinguish', 101],
      ['freeze', 103],
    ],
  );
});

test('fire thaws what the ice froze at once, and lights it a second later', () => {
  assert.deepEqual(ticks('chilled', ...STATES), [
    ['freeze', 103],
    ['unfreeze', 113],
    ['onignite', 143],
  ]);
});

test('where the circles overlap the ice wins until it is killed', () => {
  assert.deepEqual(ticks('both', ...STATES), [
    ['freeze', 113],
    ['unfreeze', 153],
    ['onignite', 183],
  ]);
  assert.deepEqual(ticks('far', ...STATES), []);
});

test(
  'the checked-in scenes of deer_ice_circle are what the Lua source records',
  { skip: !hasSceneSource(sourceRoot) },
  async () => {
    const { profile } = circles;
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'deer_ice_circle', { ...profile, scenarios: [] });
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
  },
);
