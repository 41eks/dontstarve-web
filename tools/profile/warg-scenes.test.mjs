import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';
import warg from './warg-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('warg'), 'utf8'));
const scene = name => scenes.find(recorded => recorded.name === name);
const named = (name, operation) => scene(name).operations.filter(op => op.name === operation);

test('a push carries its data: the hunt that ends at a warg decides what it does', () => {
  assert.ok(named('warg-ambushes', 'prophider:HideWithProp').length === 1);
  assert.ok(named('warg-asleep', 'sleeper:AddSleepiness').length > 1, 'its hounds sleep with it');
  assert.ok(named('warg-feasts', 'SpawnPrefab').some(op => op.entity === 'koalefantcorpse#1'));
});

test('a warg that hides shows itself to the player who comes near', () => {
  const [shown] = named('warg-ambushes', 'prophider:ShowFromProp');
  assert.ok(shown);
  assert.ok(named('warg-ambushes', 'combat:SetTarget').some(op => op.tick === shown.tick && op.entity === 'subject'));
});

test('a dead hound of its pack counts until it is gone', () => {
  const counts = scene('warg-pack-dies').states.map(({ entities }) => entities[0].fields.numfollowercorpses);
  assert.ok(counts.includes(1));
  assert.equal(counts.at(-1), 0);
});

test('the scenes record the same again', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { file, scenes: declared, requires } = warg.profile;
  const names = ['warg-howls', 'warg-ambushes', 'warg-pack-dies'];
  const recorded = await recordPrefab(sourceRoot, file, 'warg', {
    scenarios: [],
    requires,
    scenes: declared.filter(({ name }) => names.includes(name)),
  });
  for (const again of recorded.scenes) {
    assert.deepEqual(JSON.parse(JSON.stringify(again.operations)), scene(again.name).operations, again.name);
  }
});
