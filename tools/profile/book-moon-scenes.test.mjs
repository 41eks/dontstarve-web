import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import bookMoon from './book-moon-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('book_moon'), 'utf8'));
const scene = name => scenes.find(recorded => recorded.name === name);
const operations = (name, entity, operation) =>
  scene(name).operations.filter(op => op.entity === entity && op.name === operation);
const ticks = (name, entity, operation) => operations(name, entity, operation).map(({ tick }) => tick);
const steps = (name, step) => scene(name).operations.filter(op => op.kind === 'step' && op.name === step);
/** The world after each step, without repeats. */
const worlds = name =>
  scene(name)
    .states.map(({ world }) => `${world.phase} ${world.moonphase}${world.isfullmoon ? ' fullmoon' : ''}`)
    .filter((world, index, all) => world !== all[index - 1]);
const clips = (name, entity) => operations(name, entity, 'AnimState:PlayAnimation').map(({ args }) => args[0]);
const args = (name, entity, operation) => operations(name, entity, operation).map(op => op.args[0]);

test('read at night, the moon is full a tick later, and wanes with the day', () => {
  assert.deepEqual(worlds('moon-night'), ['night new', 'night full fullmoon', 'day threequarter']);
  const [{ tick }] = steps('moon-night', 'read');
  assert.equal(ticks('moon-night', 'dial', 'next')[0], tick + 1);
  assert.deepEqual(clips('moon-night', 'dial'), [
    'wax_to_full',
    'idle_full',
    'wane_to_threequarter',
    'idle_threequarter',
  ]);
  assert.deepEqual(args('moon-night', 'dial', 'Light:SetRadius'), [5, 1.5]);
});

test('a reading takes a use and 50 sanity, one that fails takes neither', () => {
  assert.equal(steps('moon-night', 'read').length, 2);
  assert.equal(operations('moon-night', 'book', 'finiteuses:Use').length, 1);
  assert.deepEqual(
    operations('moon-night', 'wickerbottom', 'sanitydelta').map(({ data }) => [data.oldpercent, data.newpercent]),
    [[1, 0.5]],
  );
  assert.deepEqual(operations('moon-night', 'wickerbottom', 'talker:Say'), []);
});

test('the pigman is a werepig while the full moon lasts', () => {
  const [{ tick: day }] = steps('moon-night', 'nextPhase');
  const [were] = ticks('moon-night', 'pig', 'transformwere');
  const [normal] = ticks('moon-night', 'pig', 'transformnormal');
  // werebeast.lua: max(0, 1 ± 2 s) after the change.
  assert.ok(were > 30 && were <= 31 + 90 && were < day);
  assert.ok(normal > day && normal <= day + 90);
});

test('read by day, the moon dial fills but the pigman waits for the night', () => {
  assert.deepEqual(worlds('moon-day'), ['day new', 'day full', 'dusk full', 'night full fullmoon']);
  assert.equal(operations('moon-day', 'wickerbottom', 'talker:Say').length, 1);
  assert.deepEqual(clips('moon-day', 'dial'), ['wax_to_full', 'idle_full']);
  const [, night] = steps('moon-day', 'nextPhase');
  const were = ticks('moon-day', 'pig', 'transformwere');
  assert.equal(were.length, 1);
  assert.ok(were[0] >= night.tick);
});

test('the checked-in scenes are what the Lua source records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { profile, prefab } = bookMoon;
  const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, profile);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
