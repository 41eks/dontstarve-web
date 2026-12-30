import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';
import journal from './waxwelljournal-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('waxwelljournal'), 'utf8'));
const operations = (scene, entity) =>
  scenes.find(({ name }) => name === scene).operations.filter(op => op.entity === entity);
/** The ticks at which `entity` recorded `name` in a scene. */
const ticks = (scene, entity, name) =>
  operations(scene, entity)
    .filter(op => op.name === name)
    .map(({ tick }) => tick);
const states = (scene, entity) =>
  operations(scene, entity)
    .filter(({ kind }) => kind === 'state')
    .map(({ name }) => name);
const trap = 'shadow_trap#1';

test('the spell costs a twentieth of the book and some sanity, and sets the trap', () => {
  const [{ args }] = operations('trap-pigmen', 'book').filter(({ name }) => name === 'fueled:DoDelta');
  assert.deepEqual(args, [-36, { entity: 'maxwell' }]);
  const [{ data }] = operations('trap-pigmen', 'maxwell').filter(({ name }) => name === 'sanitydelta');
  assert.ok(data.newpercent < data.oldpercent);
  assert.deepEqual(ticks('trap-pigmen', trap, 'SpawnPrefab'), [0]);
});

test('a pigman within 6 wakes the trap and one within 3 sets it off', () => {
  assert.deepEqual(states('trap-pigmen', trap), [
    'idle',
    'near_idle_pre',
    'near_idle',
    'near_idle_pst',
    'idle',
    'activate',
    'activating_loop',
    'trigger',
  ]);
});

test('the trap panics and slows each pigman within 6 once, for 12 s', () => {
  const [trigger] = operations('trap-pigmen', trap).filter(({ name }) => name === 'trigger');
  for (const pigman of ['pig', 'second']) {
    const [panic] = ticks('trap-pigmen', pigman, 'hauntable:Panic');
    assert.equal(panic, trigger.tick + 1);
    for (const name of ['attacked', 'hauntable:Panic', 'locomotor:SetExternalSpeedMultiplier']) {
      assert.deepEqual(ticks('trap-pigmen', pigman, name), [panic], name);
    }
    assert.deepEqual(ticks('trap-pigmen', pigman, 'locomotor:RemoveExternalSpeedMultiplier'), [panic + 12 * 30]);
  }
  // One stands at 9; the other within 6, without `hauntable`.
  for (const spared of ['far', 'fighter']) {
    assert.deepEqual(ticks('trap-pigmen', spared, 'attacked'), []);
  }
});

test('a rabbit is forced into its nightmare state and does not panic', () => {
  assert.equal(ticks('trap-rabbit', 'rabbit', 'ms_forcenightmarestate').length, 1);
  assert.equal(ticks('trap-rabbit', 'rabbit', 'attacked').length, 1);
  assert.deepEqual(ticks('trap-rabbit', 'rabbit', 'hauntable:Panic'), []);
});

test('a trap whose time is up dispels without touching the pigman near it', () => {
  assert.equal(states('trap-expires', trap).at(-1), 'dispell');
  assert.ok(!states('trap-expires', trap).includes('activate'));
  assert.deepEqual(ticks('trap-expires', 'pig', 'attacked'), []);
  // SGshadow_trap.lua's `dispell` waits a second.
  const [done] = ticks('trap-expires', trap, 'timerdone');
  const [removed] = ticks('trap-expires', trap, 'Remove');
  assert.ok(removed - done >= 30 && removed - done <= 31);
});

test('the checked-in scenes are what the Lua source records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { profile, prefab } = journal;
  const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, profile);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
