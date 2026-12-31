import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import blue from './deer-blue-config.mjs';
import red from './deer-red-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const scenes = Object.fromEntries(
  ['red', 'blue'].map(gem => [gem, JSON.parse(readFileSync(profileSnapshotFile(`deer_${gem}`), 'utf8')).scenes]),
);
const operations = (gem, name) => scenes[gem].find(scene => scene.name === name).operations;
/** The ticks an entity, or any of a prefab's ('deer_red#'), had these operations at. */
const ticks = (from, entity, ...names) =>
  from
    .filter(
      op => (entity.endsWith('#') ? op.entity?.startsWith(entity) : op.entity === entity) && names.includes(op.name),
    )
    .map(({ tick }) => tick);
const steps = (from, name) => from.filter(op => op.kind === 'step' && op.name === name).map(({ tick }) => tick);

const CIRCLE = { red: 'deer_fire_circle#', blue: 'deer_ice_circle#' };
const CHARGE = { red: 'deer_fire_charge#', blue: 'deer_ice_charge#' };

for (const gem of ['red', 'blue']) {
  test(`a deer_${gem} on its own fights with attacks, casts once, and breaks its chains when left alone`, () => {
    const scene = operations(gem, 'lone-cast');
    const attacks = ticks(scene, 'subject', 'attack');
    const [cast, ...more] = ticks(scene, 'subject', 'magic_pre');
    assert.equal(more.length, 0);
    // DEER_GEMMED_FIRST_CAST_CD: not before 4 s of the fight that began at 5.
    assert.ok(attacks[0] < cast && cast >= 5 + 120, `${attacks[0]} ${cast}`);
    assert.equal(ticks(scene, CHARGE[gem], 'SpawnPrefab')[0], cast);
    assert.equal(ticks(scene, CIRCLE[gem], 'SpawnPrefab').length, 1);

    const [gone] = steps(scene, 'moveTo');
    const [unshackled] = ticks(scene, 'subject', 'unshackle');
    assert.ok(unshackled > gone);
    // SGdeer.lua unshackle, animover: the gem, a plain deer and the fx stand where it was.
    const [removed] = ticks(scene, 'subject', 'Remove');
    for (const spawned of [`${gem}gem#`, 'deer#', 'deer_unshackle_fx#']) {
      assert.deepEqual(ticks(scene, spawned, 'SpawnPrefab'), [removed], spawned);
    }
    assert.deepEqual(ticks(scene, 'deer#1', 'unshackle_pst'), [removed]);
    assert.deepEqual(ticks(scene, 'far', 'attacked', 'onignite', 'freeze'), []);
  });

  test(`a deer_${gem} casts at all in reach on its keeper's command, and breaks its chains without it`, () => {
    const scene = operations(gem, 'commanded');
    // `player` and `beside` share one circle, and `far` is out of reach.
    assert.equal(ticks(scene, CIRCLE[gem], 'SpawnPrefab').length, 2);
    assert.deepEqual(ticks(scene, 'far', 'freeze', 'attacked'), []);
    const frozen = ['player', 'beside', 'apart'].map(id => ticks(scene, id, 'freeze').length);
    assert.deepEqual(frozen, gem === 'blue' ? [1, 1, 1] : [0, 0, 0]);
    const [removed] = ticks(scene, 'keeper', 'Remove');
    const [unshackled] = ticks(scene, 'subject', 'unshackle');
    // LOST_KEEPER_MIN_DELAY to LOST_KEEPER_MAX_DELAY, and the idle it is in.
    assert.ok(unshackled >= removed + 15 && unshackled <= removed + 60 + 33, `${removed} ${unshackled}`);
  });

  test(`a deer_${gem} runs out of the other gem's circle and stays in its own`, () => {
    const scene = operations(gem, 'avoids-magic');
    const [moved] = steps(scene, 'moveTo');
    assert.ok(ticks(scene, 'subject', 'run_start').some(tick => tick >= moved));
    assert.deepEqual(ticks(scene, 'own', 'run_start'), []);
    assert.deepEqual(ticks(scene, 'subject', 'freeze', 'onignite'), []);
  });
}

test('the deer keep their places until Klaus dies for good, and chase as long as his body lies there', () => {
  const scene = operations('red', 'klaus-dead');
  const [first, second] = ticks(scene, 'klaus', 'death').filter((tick, index, all) => all[index - 1] !== tick - 1);
  const [body] = ticks(scene, 'klaus', 'Remove');
  for (const deer of ['deer_red#1', 'deer_blue#1']) {
    const attacks = ticks(scene, deer, 'attack');
    assert.ok(attacks.length > 0 && attacks.every(tick => tick > second && tick < body), `${deer} ${attacks}`);
    assert.ok(ticks(scene, deer, 'unshackle').every(tick => tick > body && tick > first));
    assert.equal(ticks(scene, deer, 'Remove').length, 1);
  }
});

test(
  'the checked-in scenes of the gemmed deer are what the Lua source records',
  { skip: !hasSceneSource(sourceRoot) },
  async () => {
    await Promise.all(
      Object.entries({ red, blue }).map(async ([gem, { prefab, profile }]) => {
        const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...profile, scenarios: [] });
        assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes[gem]);
      }),
    );
  },
);
