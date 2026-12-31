import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import husk from './armor-lunarplant-husk-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';
import taser from './wx78module-taser-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const scenesOf = ({ prefab }) => JSON.parse(readFileSync(profileSnapshotFile(prefab), 'utf8')).scenes;
const scenes = new Map([husk, taser].flatMap(scenesOf).map(scene => [scene.name, scene]));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
/** The ticks at which `entity` recorded `name` in a scene. */
const ticks = (scene, entity, name) =>
  scenes
    .get(scene)
    .operations.filter(op => op.entity === entity && op.name === name)
    .map(({ tick }) => tick);
/** The hits `entity` took in a scene: tick, damage and planar damage or stimuli. */
const hits = (scene, entity) =>
  scenes
    .get(scene)
    .operations.filter(op => op.entity === entity && op.name === 'attacked')
    .map(({ tick, data }) => [
      tick,
      Math.round(data.original_damage * 100) / 100,
      data.spdamage?.planar ?? data.stimuli,
    ]);
const health = (scene, entity) =>
  scenes
    .get(scene)
    .states.at(-1)
    .entities.find(row => row.entity === entity).health;

test('the husk armor reflects every hit at once and releases thorns only outside their cooldown', () => {
  // Hits at 0, 5 and 20. The thorns come 2 ticks after the first and the third.
  assert.deepEqual(hits('husk-reflect', 'foe'), [
    [0, 0, 10],
    [2, 22.67, 5],
    [5, 0, 10],
    [20, 0, 10],
    [22, 22.67, 5],
  ]);
  near(health('husk-reflect', 'wormwood'), 150 - 3 * 34 * 0.2);
});

test('with the skill every third attack releases thorns, and one within the cooldown starts the count again', () => {
  assert.deepEqual(ticks('husk-third-attack', 'wormwood', 'combat:DoAttack'), [0, 15, 30, 35, 50, 65, 80]);
  assert.deepEqual(ticks('husk-third-attack', 'bramblefx_armor_upgrade#1', 'SpawnPrefab'), [30]);
  assert.deepEqual(ticks('husk-third-attack', 'bramblefx_armor_upgrade#2', 'SpawnPrefab'), [80]);
  assert.deepEqual(ticks('husk-third-attack', 'bramblefx_armor_upgrade#3', 'SpawnPrefab'), []);
});

test('the taser module shocks who hits its owner: more when wet, not when insulated or within its cooldown', () => {
  // Hits at 0, 2 and 7.
  assert.deepEqual(ticks('taser-shock', 'wx', 'attacked'), [0, 2, 7]);
  assert.deepEqual(hits('taser-shock', 'foe'), [
    [0, 30, 'electric'],
    [7, 30, 'electric'],
  ]);
  assert.deepEqual(hits('taser-wet', 'foe'), [[0, 50, 'electric']]);
  assert.deepEqual(ticks('taser-insulated', 'wx', 'attacked'), [0]);
  assert.deepEqual(hits('taser-insulated', 'foe'), []);
});

test('the shock interrupts the pigman that hit and forks to the one next to it', () => {
  const states = scenes
    .get('taser-pigman')
    .operations.filter(({ kind, name, from }) => kind === 'state' && [name, from].includes('electrocute'))
    .map(({ entity, tick, from, name }) => [entity, tick, from, name]);
  const [swing] = ticks('taser-pigman', 'pig', 'combat:DoAttack');
  assert.deepEqual(states.slice(0, 4), [
    ['pig', swing, 'attack', 'electrocute'],
    // SGpig.lua's attack drops `busy` after DoAttack, by then a tag of `electrocute`, so `attacked` may enter `hit`.
    ['pig', swing, 'electrocute', 'hit'],
    // TUNING.ELECTROCUTE_FORK_DELAY is 11 frames; ELECTROCUTE_DEFAULT_DURATION 0.8 s.
    ['other', swing + 11, 'run_start', 'electrocute'],
    ['other', swing + 36, 'electrocute', 'electrocute_pst'],
  ]);
  // The fork stuns without damage.
  assert.ok(ticks('taser-pigman', 'other', 'attacked').every(tick => tick > swing + 36));
});

for (const generated of [husk, taser]) {
  test(
    `the checked-in scenes of ${generated.prefab} are what the Lua source records`,
    { skip: !hasSceneSource(sourceRoot) },
    async () => {
      const { profile, prefab } = generated;
      const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, profile);
      assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenesOf(generated));
    },
  );
}
