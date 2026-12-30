import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { profileSnapshotFile } from './profiles.mjs';
import punchingbag from './punchingbag-config.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('punchingbag'), 'utf8'));
const scene = name => scenes.find(recorded => recorded.name === name);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
/** The ticks at which `entity` recorded `name`. */
const ticks = (recorded, entity, name) =>
  recorded.operations.filter(op => op.entity === entity && op.name === name).map(({ tick }) => tick);
const state = (recorded, step, entity) =>
  recorded.states.find(row => row.step === step).entities.find(row => row.entity === entity);

test('the armor takes 0.8 of a hit on the bag and the thorns hit each target in reach once', () => {
  const bare = scene('bare-bag');
  near(state(bare, 1, 'bag').health, 10009 - 34);
  const thorns = scene('bramble-thorns');
  near(state(thorns, 2, 'bag').health, 10009 - 34 * 0.2);
  near(state(thorns, 2, 'armor').condition, 525 - 34 * 0.8);
  // Attacks at 0, 5 and 20: the second is within the cooldown of 0.3 s. The range grows .75 a tick from the second on.
  assert.deepEqual(ticks(thorns, 'bag', 'attacked'), [0, 5, 20]);
  assert.deepEqual(ticks(thorns, 'attacker', 'attacked'), [2, 22]);
  assert.deepEqual(ticks(thorns, 'near', 'attacked'), [4, 24]);
  assert.deepEqual(ticks(thorns, 'far', 'attacked'), []);
  near(state(thorns, 7, 'attacker').health, 150 - 2 * (34 / 1.5));
});

test('a blocked hit releases thorns; the own damage of the bag and the hit that breaks the armor do not', () => {
  const blocked = scene('bramble-blocked');
  assert.deepEqual(ticks(blocked, 'bag', 'blocked'), [0]);
  assert.deepEqual(ticks(blocked, 'bag', 'attacked'), [20]);
  assert.deepEqual(ticks(blocked, 'bramblefx_armor#1', 'SpawnPrefab'), [0]);
  assert.deepEqual(ticks(blocked, 'bramblefx_armor#2', 'SpawnPrefab'), []);
  const breaks = scene('bramble-breaks');
  // The armor is gone, and with it its listener, before combat.lua pushes `attacked`; it still absorbed that hit.
  const order = breaks.operations.filter(({ name }) => ['armorbroke', 'unequip', 'attacked'].includes(name));
  assert.deepEqual(
    order.map(({ name }) => name),
    ['armorbroke', 'unequip', 'attacked', 'attacked'],
  );
  near(state(breaks, 3, 'bag').health, 10009 - 34 * 0.2);
  near(state(breaks, 5, 'bag').health, 10009 - 34);
  assert.deepEqual(ticks(breaks, 'bramblefx_armor#1', 'SpawnPrefab'), []);
});

test('the thorns put the pigman that hit the bag into its hit state', () => {
  const pigman = scene('bramble-pigman');
  const states = pigman.operations.filter(({ entity, kind }) => entity === 'pig' && kind === 'state');
  const index = states.findIndex(({ name }) => name === 'attack');
  const [attack, hit, idle] = states.slice(index);
  const [swing] = ticks(pigman, 'pig', 'combat:DoAttack');
  // SGpig.lua's attack strikes 14 ticks after it was entered and drops `busy`, so the thorns interrupt the rest of it.
  assert.equal(swing - attack.tick, 14);
  assert.deepEqual([hit.name, hit.from, hit.tick], ['hit', 'attack', ticks(pigman, 'pig', 'attacked')[0]]);
  assert.deepEqual([idle.name, idle.from], ['idle', 'hit']);
});

test('the checked-in scenes are what the Lua source records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { profile } = punchingbag;
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'punchingbag', { ...profile, scenarios: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
