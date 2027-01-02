import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import nightstick from './nightstick-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('nightstick'), 'utf8'));
const find = name => scenes.find(scene => scene.name === name);
const operations = (scene, entity, name) =>
  find(scene).operations.filter(op => op.entity === entity && op.name === name);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);
/** What is kept of the morning star after each step: [fuel, burning, the radius of its light]. */
const star = scene =>
  find(scene).states.map(({ entities }) => {
    const { valid, fields = {} } = entities.find(({ entity }) => entity === 'star');
    return valid
      ? [fields['components.fueled.currentfuel'], fields['components.burnable.burning'], fields['fire.Light.GetRadius']]
      : undefined;
  });

test('held it burns its fuel and lights its wearer; put down or away it does neither', () => {
  const states = star('star-held');
  const lit = [false, true, true, false, false, true, true, false, false, false, false];
  assert.deepEqual(
    states.map(([, burning]) => burning),
    lit,
  );
  assert.deepEqual(
    states.map(([, , radius]) => radius),
    lit.map(burning => (burning ? 4 : undefined)),
  );
  // Taken up full, turning it on costs 1/60 s; once used, half a second. Then a second a second.
  near(states[2][0], 360 - 1 / 60 - 3);
  near(states[6][0], states[5][0] - 0.5 - 1);
  near(states.at(-1)[0], states[6][0]);
});

test('its hits are electric: more on the wet, and no more than its damage on the insulated, who spark otherwise', () => {
  const hits = id => operations('star-strikes', id, 'attacked').map(({ data }) => [data.damage, data.stimuli]);
  for (const [id, mult] of Object.entries({ dry: 1.5, wet: 2.5, insulated: 1, pig: 1.5 })) {
    const [[damage, stimuli], ...others] = hits(id);
    near(damage, 28.9 * mult);
    assert.equal(stimuli, 'electric');
    assert.equal(others.length, 0);
  }
  const spawned = prefix =>
    find('star-strikes').operations.filter(({ entity, name }) => name === 'SpawnPrefab' && entity?.startsWith(prefix))
      .length;
  assert.equal(spawned('electrichitsparks#'), 3);
  assert.equal(spawned('electrichitsparks_electricimmune#'), 1);
  const states = find('star-strikes').operations.filter(({ entity, kind }) => entity === 'pig' && kind === 'state');
  assert.ok(states.some(({ name }) => name === 'electrocute'));
});

test('used up it is gone, and who held it hears of it once it is out of their hand', () => {
  for (const scene of ['star-runs-out', 'star-emptied']) {
    assert.equal(star(scene).at(-1), undefined);
  }
  const events = find('star-runs-out')
    .operations.filter(({ entity, name }) => entity === 'wearer' && ['unequip', 'itemranout'].includes(name))
    .map(({ name, data }) => [name, data.announce]);
  assert.deepEqual(events, [
    ['unequip', undefined],
    ['itemranout', 'ANNOUNCE_TORCH_OUT'],
  ]);
});

test('the checked-in scenes are what the original records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { profile, prefab } = nightstick;
  const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...profile, scenarios: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
