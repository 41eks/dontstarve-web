import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import bookTentacles from './book-tentacles-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';
import willowEmber from './willow-ember-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const read = prefab => JSON.parse(readFileSync(profileSnapshotFile(prefab), 'utf8')).scenes;
const scenes = Object.fromEntries(
  ['punchingbag', 'willow_ember', 'book_tentacles'].flatMap(read).map(scene => [scene.name, scene]),
);
const operations = (scene, entity, name) =>
  scenes[scene].operations.filter(op => op.entity === entity && op.name === name);
const ticks = list => list.map(({ tick }) => tick);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);
/** planarentity:AbsorbDamage. */
const dampened = damage => (Math.sqrt(damage * 4 + 64) - 8) * 4;

test('a planar entity dampens plain damage only, and a damage type bonus multiplies both', () => {
  const hits = Object.fromEntries(
    ['bag', 'lunar', 'shadow'].map(bag => [
      bag,
      operations('planar-bags', bag, 'attacked').map(({ data }) => data.damage),
    ]),
  );
  assert.deepEqual(hits.bag, [34, 44, 44]);
  [dampened(34), dampened(34) + 10, dampened(34) + 10].forEach((damage, index) => near(hits.lunar[index], damage));
  [dampened(34), dampened(34) + 10, dampened(34 * 1.1) + 11].forEach((damage, index) =>
    near(hits.shadow[index], damage),
  );
  // planar_resist_fx: once for each aligned bag, only at the hit without planar damage.
  const resisted = scenes['planar-bags'].operations.filter(op => /^planar_resist_fx#/.test(op.entity ?? ''));
  assert.deepEqual(ticks(resisted.filter(({ name }) => name === 'SpawnPrefab')), [0, 0]);
});

test("the lunar flame's own bonus and the skill's stack against the shadow bag", () => {
  const [bag, lunar, shadow] = ['bag', 'lunar', 'shadow'].map(
    entity => operations('flame-bags', entity, 'attacked')[0].data.damage,
  );
  near(bag, 50);
  near(lunar, dampened(20) + 30);
  near(shadow, dampened(20 * 1.1 * 1.1) + 30 * 1.1 * 1.1);
});

test('the flame hits what is in front every 11 ticks and nothing beside or behind', () => {
  assert.deepEqual(ticks(operations('flame-pigmen', 'near', 'attacked')), [2, 13, 24, 35, 46]);
  assert.deepEqual(ticks(operations('flame-pigmen', 'near', 'death').slice(0, 1)), [46]);
  for (const pigman of ['beside', 'behind']) {
    assert.deepEqual(operations('flame-pigmen', pigman, 'attacked'), []);
    assert.equal(operations('flame-pigmen', pigman, 'newcombattarget')[0].data.target.entity, 'willow');
  }
  assert.deepEqual(ticks(operations('flame-pigmen', 'willow', 'stopchannelcast')), [150]);
});

test('an interrupted flame stops hitting, its cooldown goes on', () => {
  assert.deepEqual(ticks(operations('flame-interrupted', 'willow', 'stopchannelcast')), [30]);
  assert.ok(ticks(operations('flame-interrupted', 'bag', 'attacked')).every(tick => tick < 60));
  const [{ tick }] = operations('flame-interrupted', 'spellbookcooldown#1', 'Remove');
  assert.ok(Math.abs(tick - 13 * 30) <= 3, `${tick}`);
});

test('three tentacles rise 0.33 s apart, for 50 sanity and one use', () => {
  const tentacles = ['tentacle#1', 'tentacle#2', 'tentacle#3'];
  assert.deepEqual(
    tentacles.map(tentacle => operations('tentacles-pigmen', tentacle, 'SpawnPrefab')[0].tick),
    [1, 11, 21],
  );
  assert.deepEqual(operations('tentacles-pigmen', 'book', 'finiteuses:Use')[0].args, [1]);
  const [{ data }] = operations('tentacles-pigmen', 'reader', 'sanitydelta');
  assert.deepEqual([data.oldpercent, data.newpercent], [1, 0.5]);
  for (const tentacle of tentacles) {
    // SGtentacle: two strikes, 10 ticks apart, then back into the ground without a target.
    const [first, second, ...more] = ticks(operations('tentacles-alone', tentacle, 'combat:DoAttack'));
    assert.ok(second - first >= 9 && second - first <= 11, `${first} ${second}`);
    assert.deepEqual(more, []);
  }
});

test('a struck pigman calls the others against the tentacle, and the tentacles leave the reader alone', () => {
  const [{ tick }] = operations('tentacles-pigmen', 'pig4', 'attacked');
  for (const pigman of ['pig3', 'pig5', 'pig6']) {
    const [first] = operations('tentacles-pigmen', pigman, 'newcombattarget');
    assert.deepEqual([first.tick, first.data.target.entity], [tick, 'tentacle#1']);
  }
  assert.deepEqual(operations('tentacles-pigmen', 'reader', 'attacked'), []);
});

for (const { prefab, profile } of [bookTentacles, willowEmber]) {
  test(
    `the checked-in scenes of ${prefab} are what the Lua source records`,
    { skip: !hasSceneSource(sourceRoot) },
    async () => {
      const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, profile);
      assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), read(prefab));
    },
  );
}
