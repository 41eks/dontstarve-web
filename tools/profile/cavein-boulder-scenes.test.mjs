import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import cavein from './cavein-boulder-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('cavein_boulder'), 'utf8'));
const scene = name => scenes.find(entry => entry.name === name);
const operations = (name, entity, operation) =>
  scene(name).operations.filter(op => op.entity === entity && op.name === operation);
const last = name =>
  Object.fromEntries(
    scene(name)
      .states.at(-1)
      .entities.map(row => [row.entity, row]),
  );

test('a rock hurts the pigman it falls on and leaves the pot whole', () => {
  const [hit, ...others] = operations('quake-rocks', 'pigman', 'combat:GetAttacked_Internal');
  assert.deepEqual(hit.args, [{ entity: 'rocks#1' }, 20]);
  assert.deepEqual(others, []);
  assert.deepEqual(operations('quake-rocks', 'pot', 'workable:Destroy'), []);
  assert.equal(last('quake-rocks').pot.valid, true);
});

test('a density of 0 keeps a rock; the next one breaks it and then itself', () => {
  const stopped = id => operations('quake-rocks', id, 'stopfalling').length;
  assert.deepEqual(['rocks#1', 'rocks#2', 'rocks#3'].map(stopped), [1, 1, 0]);
  assert.deepEqual(operations('quake-rocks', 'rocks#1', 'Remove'), []);
  const [broken] = operations('quake-rocks', 'rocks#2', 'Remove');
  const [breaks] = operations('quake-rocks', 'rocks#3', 'Remove');
  // The soft bounce lasts 0.4 s.
  assert.equal(breaks.tick - broken.tick, 12);
});

test('the boulder destroys the pot, launches the meat and hurts the pigman, all within 2', () => {
  const boulder = { entity: 'cavein_boulder#1' };
  assert.deepEqual(operations('quake-boulder', 'pigman', 'combat:GetAttacked_Internal')[0].args, [boulder, 30]);
  assert.deepEqual(operations('quake-boulder', 'pot', 'workable:Destroy')[0].args, [boulder]);
  assert.deepEqual(operations('quake-boulder', 'pot', 'dropitem')[0].data, { item: { entity: 'carrot' } });
  assert.equal(operations('quake-boulder', 'meat', 'on_no_longer_landed').length, 1);
  assert.equal(operations('quake-boulder', 'meat', 'on_landed').length, 2);
  assert.deepEqual(operations('quake-boulder', 'cavein_boulder#1', 'Remove'), []);
  const { pot, far } = last('quake-boulder');
  assert.deepEqual([pot.valid, far.valid], [false, true]);
});

test('the pillar shakes in each quake, and nothing falls within 40 of it', () => {
  const quakes = scene('quake-pillar').operations.filter(op => op.kind === 'step' && op.name === 'quake');
  const shakes = operations('quake-pillar', 'pillar', 'AnimState:PlayAnimation').filter(
    ({ args }) => args[0] === 'idle_quake',
  );
  // The first debris is due after 0.5 s, and the pillar waits as long.
  assert.deepEqual(
    shakes.map(({ tick }, index) => tick - quakes[index].tick),
    [15, 15],
  );
  const drops = scene('quake-pillar').operations.filter(
    ({ name, args }) => name === 'Physics:Teleport' && args[1] === 35,
  );
  const first = drops.filter(({ tick }) => tick < quakes[1].tick);
  assert.deepEqual([first.length, drops.length - first.length], [1, 5]);
  for (const { args } of first) {
    assert.ok(Math.hypot(args[0] - 10, args[2]) > 40);
  }
});

test(
  'the checked-in scenes of cavein_boulder are what the Lua source records',
  { skip: !hasSceneSource(sourceRoot) },
  async () => {
    const snapshot = await recordPrefab(sourceRoot, cavein.profile.file, 'cavein_boulder', cavein.profile);
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
  },
);
