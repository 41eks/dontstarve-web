import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import houndmound from './houndmound-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { recordings, scenes } = JSON.parse(readFileSync(profileSnapshotFile('houndmound'), 'utf8'));
const scene = name => scenes.find(recorded => recorded.name === name);
/** The prefabs the den asked childspawner:SpawnChild for. */
const guards = name =>
  recordings
    .find(({ scenario }) => scenario.name === name)
    .operations.filter(op => op.name === 'SpawnChild')
    .map(({ args }) => args[2]);

test('a recorded SpawnChild keeps the prefab it was asked for: the hound of the season once the roll is won', () => {
  assert.deepEqual(new Set(guards('guards-special').slice(0, 3)), new Set(['firehound']));
  assert.deepEqual(new Set(guards('guards-special').slice(3)), new Set(['hound']));
  assert.deepEqual(new Set(guards('guards-winter')), new Set(['icehound']));
  assert.deepEqual(new Set(guards('guards-spring')), new Set(['icehound']));
});

test('a mutated hound goes into the den as itself and comes out as itself', () => {
  const { operations, states } = scene('mutated-goes-home');
  const others = states.map(
    ({ entities }) => entities[0].fields['components.childspawner.otherchildreninside']?.mutatedhound,
  );
  assert.ok(others.includes(1));
  assert.equal(others.at(-1), 0);
  assert.ok(operations.some(op => op.name === 'SpawnPrefab' && op.entity === 'mutatedhound#1'));
});

test('the scenes record the same again', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { file, scenes: declared, requires } = houndmound.profile;
  const names = ['mound-killed', 'hounds-go-home', 'mutated-goes-home'];
  const recorded = await recordPrefab(sourceRoot, file, 'houndmound', {
    scenarios: [],
    requires,
    scenes: declared.filter(({ name }) => names.includes(name)),
  });
  for (const again of recorded.scenes) {
    assert.deepEqual(JSON.parse(JSON.stringify(again.operations)), scene(again.name).operations, again.name);
  }
});
