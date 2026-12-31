import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { loadProfiles, profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const PREFABS = ['fissure', 'nightmarelight', 'ruins_statue_mage', 'atrium_statue', 'nightmare_timepiece', 'monkey'];
const snapshots = Object.fromEntries(
  PREFABS.map(prefab => [prefab, JSON.parse(readFileSync(profileSnapshotFile(prefab), 'utf8')).scenes]),
);
const scene = (prefab, name) => snapshots[prefab].find(entry => entry.name === name);
const operations = (recorded, entity, name) =>
  recorded.operations.filter(op => (entity === undefined || op.entity === entity) && op.name === name);
const phases = recorded =>
  Object.fromEntries(operations(recorded, undefined, 'nightmarephase').map(op => [op.args[0], op.tick]));
const spawned = (recorded, pattern) =>
  recorded.operations.filter(op => op.name === 'SpawnPrefab' && pattern.test(op.entity)).map(({ entity }) => entity);
const CREATURE = /^(crawlingnightmare|nightmarebeak|ruinsnightmare)#/;
const DELAY = 60; // math.random() * 2 seconds.

for (const [prefab, wildClip, calmClip] of [
  ['fissure', 'open_2', 'close_2'],
  ['nightmarelight', 'open_2', 'close_2'],
]) {
  test(`${prefab} opens and closes within 2 s of the clock, and lets a creature out until dawn`, () => {
    const cycle = scene(prefab, 'nightmare-cycle');
    const at = phases(cycle);
    const played = clip => operations(cycle, prefab, 'AnimState:PlayAnimation').find(op => op.args[0] === clip).tick;
    for (const [phase, clip] of Object.entries({ warn: 'open_1', wild: wildClip, dawn: 'close_1', calm: calmClip })) {
      const delay = played(clip) - at[phase];
      assert.ok(delay > 0 && delay <= DELAY + 1, `${phase} shows after ${delay} ticks`);
    }
    const [creature] = spawned(cycle, CREATURE);
    const appeared = operations(cycle, creature, 'SpawnPrefab')[0].tick;
    assert.equal(appeared - played(wildClip), 1);
    // ScheduleCleanup: within the two segments of dawn, 60 s, and without loot.
    const died = operations(cycle, creature, 'health:Kill')[0].tick;
    assert.ok(died > at.dawn && died <= at.dawn + 1800);
    assert.deepEqual(spawned(cycle, /^nightmarefuel#/), []);
  });

  test(`${prefab} kills what is outside when the calm comes without a dawn`, () => {
    const cut = scene(prefab, 'nightmare-cut-short');
    const [creature] = spawned(cut, CREATURE);
    assert.ok(operations(cut, 'player', 'combat:GetAttacked_Internal').length > 0);
    const [death] = operations(cut, creature, 'death');
    assert.equal(death.tick, operations(cut, prefab, 'childspawner:StopSpawning').at(-1).tick);
    assert.ok(death.tick > phases(cut).calm);
    assert.deepEqual(spawned(cut, /^nightmarefuel#/), []);
  });

  test(`${prefab} asleep shows a phase at once and lets nothing out before it wakes`, () => {
    const asleep = scene(prefab, 'nightmare-asleep');
    const [sleep] = operations(asleep, undefined, 'sleep');
    const clips = operations(asleep, prefab, 'AnimState:PlayAnimation').filter(op => op.tick === sleep.tick);
    assert.deepEqual(
      clips.slice(-2).map(op => op.args[0]),
      ['open_1', 'idle_open'],
    );
    const [wake] = operations(asleep, undefined, 'wake');
    const [creature] = spawned(asleep, CREATURE);
    assert.ok(operations(asleep, creature, 'SpawnPrefab')[0].tick > wake.tick);
  });
}

test('a ruins statue keeps the stage it was mined to through the cycle', () => {
  const cycle = scene('ruins_statue_mage', 'nightmare-cycle');
  const at = phases(cycle);
  const clips = id =>
    operations(cycle, id, 'AnimState:PlayAnimation')
      .filter(op => op.tick > 0)
      .map(op => op.args[0]);
  assert.deepEqual(clips('statue'), ['idle_full', 'idle_full_night', 'idle_full', 'idle_full']);
  assert.deepEqual(clips('mined'), ['hit_med', 'hit_med_night', 'hit_med', 'hit_med']);
  // The transition is shown on entering the wild phase and on leaving it, not at the other two changes.
  const transitions = operations(cycle, 'statue', 'SoundEmitter:PlaySound').map(op => op.tick);
  assert.equal(transitions.length, 2);
  assert.ok(
    transitions[0] > at.wild && transitions[0] < at.dawn && transitions[1] > at.dawn && transitions[1] < at.calm,
  );
});

test('a ruins statue mined in the wild phase may let a nightmare out, and none does after it', () => {
  const mined = scene('ruins_statue_mage', 'nightmare-mined');
  const from = operations(mined, undefined, 'SpawnPrefab').filter(op => CREATURE.test(op.entity));
  assert.equal(from.length, 2);
  // Dawn is asked for in the tick of the mining, so the order tells.
  const dawn = mined.operations.findIndex(op => op.name === 'nightmarephase' && op.args[0] === 'dawn');
  assert.ok(from.every(op => mined.operations.indexOf(op) < dawn));
  assert.equal(spawned(mined, /^collapse_small#/).length, 12);
});

test('an atrium statue shows its transition awake, and changes without it asleep', () => {
  const cycle = scene('atrium_statue', 'nightmare-cycle');
  assert.equal(operations(cycle, 'statue', 'SoundEmitter:PlaySound').length, 2);
  assert.deepEqual(operations(cycle, 'asleep', 'SoundEmitter:PlaySound'), []);
  const night = operations(cycle, 'asleep', 'AnimState:PlayAnimation').find(op => op.args[0] === 'idle_full_night');
  assert.equal(night.tick, phases(cycle).wild);
});

test('the clock runs through the phases by itself, and the medallion tells the thirds of the wild one', () => {
  const clock = scene('nightmare_timepiece', 'nightmare-clock');
  const at = phases(clock);
  // Segments of 30 s, and up to three more each.
  for (const [from, to, segments] of [
    ['warn', 'wild', 3],
    ['wild', 'dawn', 5],
    ['dawn', 'calm', 2],
  ]) {
    const seconds = (at[to] - at[from]) / 30;
    assert.ok(seconds >= segments * 30 && seconds <= (segments + 3) * 30 + 1, `${from} lasts ${seconds} s`);
  }
  assert.deepEqual(
    clock.operations.filter(op => op.kind === 'status').map(op => op.name),
    ['WARN', 'WAXING', 'STEADY', 'WANING', 'CALM'],
  );
});

test('a locked phase neither ends nor yields to another, and goes on once let go', () => {
  const locked = scene('nightmare_timepiece', 'nightmare-locked');
  const unlock = operations(locked, undefined, 'lockNightmare').at(-1).tick;
  assert.deepEqual(
    operations(locked, undefined, 'nightmarephase').map(op => [op.args[0], op.tick === unlock]),
    [
      ['calm', false],
      ['wild', false],
      ['dawn', true],
    ],
  );
});

test('a monkey turns only in the ruins, and back only with the calm', () => {
  const rooms = scene('monkey', 'nightmare-rooms');
  const at = phases(rooms);
  const builds = id => operations(rooms, id, 'AnimState:SetBuild').map(op => [op.args[0], op.tick]);
  const [entered] = operations(rooms, undefined, 'moveTo');
  assert.deepEqual(builds('ruins'), [
    ['kiki_nightmare_skin', at.wild],
    ['kiki_basic', at.calm],
  ]);
  assert.deepEqual(builds('cave'), [
    ['kiki_nightmare_skin', entered.tick + 1],
    ['kiki_basic', at.calm],
  ]);
});

test('a forced monkey turns back when its time is up, unless the wild phase has it by then', () => {
  const forced = scene('monkey', 'nightmare-forced');
  const at = phases(forced);
  const over = id => operations(forced, id, 'timerdone')[0].tick;
  const back = id => operations(forced, id, 'AnimState:SetBuild').filter(op => op.args[0] === 'kiki_basic');
  assert.equal(back('short')[0].tick, over('short'));
  assert.ok(over('short') < at.wild && over('long') > at.wild);
  assert.deepEqual(
    back('long').map(op => op.tick),
    [forced.operations.filter(op => op.name === 'nightmarephase' && op.args[0] === 'calm').at(-1).tick],
  );
  // The loot of the forced one, a single nightmare fuel, gives way to the usual.
  const loot = operations(forced, 'long', 'lootdropper:SetLoot').find(op => op.tick === over('long'));
  assert.equal(loot.args, undefined);
});

test(
  'the checked-in scenes of the nightmare cycle are what the Lua source records',
  { skip: !hasSceneSource(sourceRoot), concurrency: true },
  async () => {
    const profiles = await loadProfiles();
    for (const prefab of ['atrium_statue', 'nightmarelight', 'nightmare_timepiece', 'ruins_statue_mage']) {
      const { profile } = profiles[prefab];
      const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, profile);
      assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), snapshots[prefab]);
    }
  },
);
