import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import lightninggoat from './lightninggoat-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('lightninggoat'), 'utf8'));
const find = name => scenes.find(scene => scene.name === name);
const events = (scene, entity, name) =>
  find(scene).operations.filter(op => op.entity === entity && op.kind === 'event' && op.name === name);
const states = (scene, entity) =>
  find(scene)
    .operations.filter(op => op.entity === entity && op.kind === 'state')
    .map(({ name }) => name);
/** Who struck `entity`, with what. */
const blows = (scene, entity) =>
  events(scene, entity, 'attacked').map(({ data }) => [data.attacker.entity, data.damage, data.stimuli]);
const last = (scene, id) =>
  find(scene)
    .states.at(-1)
    .entities.find(({ entity }) => entity === id);

test('the morning star charges it; a plain blow only angers it', () => {
  assert.equal(last('goat-struck', 'subject').fields.charged, true);
  assert.ok(!last('goat-struck', 'plain').fields.charged);
  assert.equal(states('goat-struck', 'subject')[0], 'shocked');
  assert.equal(states('goat-struck', 'plain')[0], 'hit');
  assert.deepEqual(blows('goat-struck', 'wearer'), [['subject', 37.5, 'electric']]);
  assert.deepEqual(blows('goat-struck', 'puncher'), [['plain', 25, undefined]]);
});

test('charged it strikes back at once, harder at the wet, and not at the insulated', () => {
  assert.deepEqual(blows('goat-retaliates', 'dry'), [['dryGoat', 37.5, 'electric']]);
  assert.deepEqual(blows('goat-retaliates', 'wet'), [['wetGoat', 62.5, 'electric']]);
  assert.deepEqual(blows('goat-retaliates', 'insulated'), []);
  assert.equal(last('goat-retaliates', 'coatGoat').target, 'insulated');
});

test('only the charged within 20 come to its aid', () => {
  assert.equal(last('goat-herd', 'subject').target, 'attacker');
  assert.equal(last('goat-herd', 'charged').target, 'attacker');
  assert.equal(last('goat-herd', 'plain').target, undefined);
  assert.equal(last('goat-herd', 'far').target, undefined);
});

test('charged it prefers a player to a wall, and leaves the wall for one who comes; uncharged it has no target', () => {
  const targets = id => events('goat-hunts', id, 'newcombattarget').map(({ data }) => data.target.entity);
  assert.deepEqual(targets('subject'), ['passerby']);
  assert.deepEqual(targets('walled'), ['lone', 'late']);
  assert.deepEqual(targets('plain'), []);
  assert.deepEqual(blows('goat-hunts', 'wall'), []);
  assert.deepEqual(blows('goat-hunts', 'other'), []);
});

test('the charge goes after three days, or sooner for one struck twice, and is saved until then', () => {
  const left = id =>
    find('goat-discharges')
      .states.map(({ entities }) => entities.find(({ entity }) => entity === id).fields.chargeleft ?? 0)
      .filter((value, i, all) => value !== all[i - 1]);
  assert.deepEqual(left('subject'), [3, 2, 1, 0]);
  assert.deepEqual(left('twice'), [0, 3, 1, 0]);
  const saves = find('goat-discharges').operations.filter(({ kind }) => kind === 'save');
  assert.deepEqual(
    saves.map(({ value }) => [value.charged, value.chargeleft]),
    [
      [true, 3],
      [undefined, undefined],
    ],
  );
});

test('the one a hunt ends at calls the lightning on itself', () => {
  const [strike] = find('goat-hunted').operations.filter(({ name }) => name === 'ms_sendlightningstrike');
  assert.deepEqual(strike.args, [{ x: 0, y: 0, z: 0 }]);
});

test('the checked-in scenes are what the original records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { profile, prefab } = lightninggoat;
  const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...profile, scenarios: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
