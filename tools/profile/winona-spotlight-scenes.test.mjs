import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';
import battery from './winona-battery-low-config.mjs';
import foldedBattery from './winona-battery-low-item-config.mjs';
import spotlight from './winona-spotlight-config.mjs';
import folded from './winona-spotlight-item-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const scenes = ['winona_spotlight', 'winona_battery_low'].flatMap(
  prefab => JSON.parse(readFileSync(profileSnapshotFile(prefab), 'utf8')).scenes,
);
const scene = name => scenes.find(entry => entry.name === name);
const calls = (name, entity, operation) =>
  scene(name).operations.filter(op => op.entity === entity && op.name === operation);
const ticks = (name, entity, operation) => calls(name, entity, operation).map(({ tick }) => tick);
const played = (name, entity) => calls(name, entity, 'AnimState:PlayAnimation').map(({ args: [clip] }) => clip);
const loads = (name, entity) => calls(name, entity, 'powerload:SetLoad').map(({ args: [load] }) => load);
/** The recorded fields of an entity after each step that knows it. */
const states = (name, entity) =>
  scene(name).states.flatMap(({ tick, entities }) =>
    entities.filter(row => row.entity === entity && row.valid).map(row => ({ tick, ...row, ...row.fields })),
  );
const lit = state => state['_lightinst.Light.IsEnabled'];
const target = state => state._target?.entity;
const last = (name, entity) => states(name, entity).at(-1);

test('it finds the player at nightfall, turns after them, and goes out by day', () => {
  const seen = states('spotlight-night', 'spotlight');
  assert.equal(lit(seen[0]), false);
  const [first] = seen.filter(lit);
  assert.equal(target(first), 'player');
  assert.equal(first._lightdir, -90);
  // Nearer than its shortest range, the light stops short of the player.
  assert.ok(seen.some(state => lit(state) && state._lightdist === 5.4));
  assert.equal(lit(last('spotlight-night', 'spotlight')), false);
  assert.deepEqual([...new Set(loads('spotlight-night', 'spotlight'))], [0.5, 0.05]);
  assert.deepEqual(states('spotlight-night', 'far').filter(lit), []);
});

test('two spotlights share the players out, and follow the living', () => {
  const targets = entity => [...new Set(states('spotlight-players', entity).map(target).filter(Boolean))];
  assert.deepEqual(targets('left'), ['one', 'two']);
  assert.deepEqual(targets('right'), ['two', 'one']);
});

test('without fuel it goes out, and it loses its wire with the battery', () => {
  const [empty, hammered] = [90, 210];
  const loaded = calls('spotlight-power', 'spotlight', 'powerload:SetLoad');
  const off = loaded.find(({ tick, args: [load] }) => tick > empty && load < 0.1);
  assert.ok(off.tick - empty < 10);
  assert.ok(loaded.some(({ tick, args: [load] }) => tick > 150 && load === 0.5));
  assert.deepEqual(ticks('spotlight-power', 'spotlight', 'circuitnode:RemoveNode'), [hammered]);
  assert.deepEqual(states('spotlight-power', 'distant').filter(lit), []);
});

test('it sleeps unlit, and searches again once awake', () => {
  assert.deepEqual(loads('spotlight-asleep', 'spotlight'), [0.5, 0.05, 0.5]);
  assert.equal(target(last('spotlight-asleep', 'spotlight')), 'player');
});

test("Winona's skills warm whoever it lights, but not in summer, and widen it", () => {
  const seen = states('spotlight-skills', 'spotlight');
  const warm = state => state['_lightinst.components.heater.heat'];
  const temperature = entity => states('spotlight-skills', entity).map(row => row['components.temperature.current']);
  // Only a handyperson can unfold it.
  assert.equal(calls('spotlight-skills', 'winona', 'deployitem').length, 1);
  assert.deepEqual(calls('spotlight-skills', 'cold', 'deployitem'), []);
  assert.ok(seen.some(state => warm(state) === 60 && state.RADIUS === 6.4));
  assert.ok(seen.some(state => warm(state) === 60 && state.RADIUS < 6.4));
  assert.ok(seen.some(state => lit(state) && !warm(state)));
  assert.ok(Math.max(...temperature('winona')) > 38);
  assert.deepEqual([...new Set(temperature('cold'))], [35]);
  assert.equal(last('spotlight-skills', 'spotlight')._heated, false);
  assert.equal(last('spotlight-skills', 'spotlight').RADIUS, 6.4);
});

test('it is folded into its item, and hammered into its loot', () => {
  assert.deepEqual(played('spotlight-taken-down', 'winona_spotlight_item#1'), ['collapse']);
  assert.deepEqual(played('spotlight-taken-down', 'hammered'), ['hit', 'hit', 'death', 'death_pst']);
  assert.deepEqual(
    calls('spotlight-taken-down', 'hammered', 'loot_prefab_spawned').map(({ data }) => data.loot.entity),
    ['sewing_tape#1', 'goldnugget#1', 'fireflies#1'],
  );
});

test('a saved spotlight shines on for the power it had, until it finds no battery', () => {
  assert.equal(lit(states('spotlight-load', 'lit')[1]), true);
  assert.deepEqual(loads('spotlight-load', 'lit'), [0.5, 0.05]);
  assert.deepEqual(played('spotlight-load', 'burnt'), ['burnt']);
  assert.deepEqual(played('spotlight-load', 'destroyed'), ['death', 'death_pst']);
  assert.equal(last('spotlight-load', 'dark')['_headinst.Transform.GetRotation'], -135);
});

const rates = (name, entity) => states(name, entity).map(row => row['components.fueled.rate']);

test('a battery just built is wired once it has unfolded, and stays off without fuel', () => {
  assert.deepEqual(rates('battery-built', 'battery'), [0.1, 0.1, 0.5, 0, 0, 0, 0.5, 0.5]);
  assert.deepEqual([...new Set(rates('battery-built', 'empty'))], [0]);
});

test('two batteries share the load of a spotlight they both reach, until one runs dry', () => {
  // One spotlight of its own and half of the shared one; then both.
  assert.deepEqual([...new Set(rates('battery-load', 'battery'))], [0.1, 0.75, 1]);
  assert.deepEqual([...new Set(rates('battery-load', 'second'))], [0.1, 0.25, 0]);
  assert.deepEqual([...new Set(rates('battery-load', 'idle'))], [0.1]);
});

test('a folded battery keeps its fuel, takes more, and is unfolded with it by a handyperson alone', () => {
  const fuel = entity => last('battery-folded', entity)['components.fueled.currentfuel'];
  assert.deepEqual(played('battery-folded', 'winona_battery_low_item#1'), ['collapse']);
  const saved = entity => calls('battery-folded', entity, 'GetPersistData').map(({ value }) => value);
  assert.deepEqual(saved('winona_battery_low_item#1'), [{ fueled: { fuel: 135 } }]);
  assert.equal(calls('battery-folded', 'winona', 'deployitem').length, 3);
  assert.deepEqual(calls('battery-folded', 'player', 'deployitem'), []);
  assert.deepEqual(played('battery-folded', 'again'), ['idle_charge']);
  assert.deepEqual(played('battery-folded', 'empty'), ['idle_empty']);
  assert.equal(fuel('empty'), 0);
  assert.equal(last('battery-folded', 'again')['components.circuitnode.numnodes'], 1);
  // The nightmare fuel a save left in it goes first.
  const { _chemical_level: chemical, _nightmare_level: nightmare } = last('battery-folded', 'shadow');
  assert.deepEqual([chemical, nightmare < 40], [60, true]);
});

test('a battery charges what lacks power with what it has left, and refuses once it looks too low', () => {
  const answers = name =>
    scene('battery-charges')
      .operations.filter(op => op.kind === 'return' && op.name === name)
      .map(({ args }) => args);
  assert.deepEqual(answers('batteryuser:ChargeFrom'), [
    [false, 'CHARGE_FULL'],
    [true],
    [true],
    [true],
    [true],
    [false, 'CHARGE_FULL'],
    [false, 'NOT_ENOUGH_CHARGE'],
    [true],
    [false, 'NOT_ENOUGH_CHARGE'],
  ]);
  assert.equal(last('battery-charges', 'battery')['components.fueled.currentfuel'], 0);
  assert.equal(last('battery-charges', 'other')['components.fueled.currentfuel'], 27);
});

for (const { prefab, profile } of [spotlight, folded, battery, foldedBattery]) {
  test(
    `the checked-in scenes of ${prefab} are what the Lua source records`,
    { skip: !hasSceneSource(sourceRoot) },
    async () => {
      const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...profile, scenarios: [] });
      const recorded = JSON.parse(readFileSync(profileSnapshotFile(prefab), 'utf8')).scenes;
      assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), recorded);
    },
  );
}
