import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import deer from './deer-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('deer'), 'utf8'));
const { operations } = scenes.find(({ name }) => name === 'deer-circles');
const ticks = (entity, name) => operations.filter(op => op.entity === entity && op.name === name).map(op => op.tick);
const [red, blue] = ['deer_red#1', 'deer_blue#1'];

test('Klaus commands the red deer, whose fire circle lights the pigman, and then the blue one', () => {
  const [fire] = ticks('deer_fire_circle#1', 'SpawnPrefab');
  const [ice] = ticks('deer_ice_circle#1', 'SpawnPrefab');
  const commands = ticks('klaus', 'command_pre');
  const casts = [ticks(red, 'deercast'), ticks(blue, 'deercast')];
  assert.deepEqual([commands.length, ...casts.map(({ length }) => length)], [2, 1, 1]);
  const order = [commands[0], casts[0][0], fire, commands[1], casts[1][0], ice];
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  // DEER_FIRE_IGNITE_FRAMES: lit once it has stood in the fire for more than 30 frames.
  const lit = operations.find(op => op.entity === 'near' && op.name === 'onignite');
  assert.match(lit.data.source.entity, /^deer_fire_circle#/);
  assert.equal(lit.tick, fire + 31);
});

test('the ice circle puts the pigman out at once, and freezes it and the player when it takes effect', () => {
  const [ice] = ticks('deer_ice_circle#1', 'SpawnPrefab');
  const [effect] = ticks('deer_ice_fx#1', 'SpawnPrefab');
  assert.deepEqual(ticks('near', 'onextinguish'), [ice + 1]);
  assert.deepEqual(ticks('near', 'onburnt'), []);
  assert.deepEqual(ticks('player', 'freeze'), [effect + 1]);
  const [frozen, ...again] = ticks('near', 'freeze');
  assert.ok(effect < frozen && frozen < effect + 30);
  assert.deepEqual(again, []);
  // The circle holds the player for as long as it lasts, 6 s from its cast, and they thaw after it.
  const [thaw] = ticks('player', 'onthaw');
  assert.ok(thaw > ice + 180);
  assert.equal(ticks('player', 'unfreeze').length, 1);
});

test('neither Klaus, his deer nor the pigman far off freezes or burns', () => {
  for (const entity of ['klaus', red, blue, 'far']) {
    assert.deepEqual([...ticks(entity, 'freeze'), ...ticks(entity, 'onignite')], [], entity);
  }
});

test('the checked-in scenes are what the Lua source records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { profile, prefab } = deer;
  const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...profile, scenarios: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
