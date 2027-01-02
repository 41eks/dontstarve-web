import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import cookpot from './cookpot-config.mjs';
import firesuppressor from './firesuppressor-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const recorded = Object.fromEntries(
  ['cookpot', 'firesuppressor'].map(prefab => [
    prefab,
    JSON.parse(readFileSync(profileSnapshotFile(prefab), 'utf8')).scenes,
  ]),
);
const scene = name =>
  Object.values(recorded)
    .flat()
    .find(entry => entry.name === name);
const operations = (name, entity, operation) =>
  scene(name).operations.filter(op => op.entity === entity && op.name === operation);
const ticks = (name, entity, operation) => operations(name, entity, operation).map(({ tick }) => tick);
/** The entities of a prefab that a scene spawned. */
const spawned = (name, prefab) =>
  scene(name).operations.filter(op => op.name === 'SpawnPrefab' && op.entity.startsWith(`${prefab}#`)).length;
/** The names of what happened to an entity, only those `names` lists. */
const order = (name, entity, names) =>
  scene(name)
    .operations.filter(op => op.entity === entity && names.includes(op.name))
    .map(op => op.name);

test('the blast hammers a building down: its contents, then its loot, then it is gone', () => {
  assert.deepEqual(operations('bomb-buildings', 'pot', 'workable:WorkedBy')[0].args, [{ entity: 'bomb' }, 4]);
  const steps = [
    'workable:WorkedBy',
    'worked',
    'container:DropEverything',
    'lootdropper:DropLoot',
    'Remove',
    'workfinished',
  ];
  assert.deepEqual(order('bomb-buildings', 'pot', steps), steps);
  assert.deepEqual(
    operations('bomb-buildings', 'pot', 'dropitem').map(({ data }) => data.item.entity),
    ['meat', 'carrot'],
  );
  assert.equal(spawned('bomb-buildings', 'collapse_small'), 2);
  assert.deepEqual(ticks('bomb-buildings', 'near', 'Remove'), [0]);
  assert.deepEqual(operations('bomb-buildings', 'far', 'workable:WorkedBy'), []);
});

test('the star lights the pot within 3, and that pot the next one', () => {
  const heatedBy = pot => [
    ...new Set(operations('star-burns', pot, 'propagator:AddHeat').map(({ args }) => args[1].entity)),
  ];
  assert.ok(heatedBy('a').includes('star'));
  assert.deepEqual(heatedBy('b'), ['a']);
  assert.deepEqual(heatedBy('c'), []);
  const [smolder] = ticks('star-burns', 'a', 'burnable:StartWildfire');
  const [ignite] = ticks('star-burns', 'a', 'onignite');
  assert.ok(smolder < ignite);
  // MakeMediumBurnable burns for 20 s.
  for (const pot of ['a', 'b']) {
    assert.equal(ticks('star-burns', pot, 'onburnt')[0] - ticks('star-burns', pot, 'onignite')[0], 600, pot);
  }
  assert.ok(ticks('star-burns', 'b', 'onignite')[0] > ignite);
  assert.deepEqual(ticks('star-burns', 'c', 'onignite'), []);
});

test('a pot that burns down drops what it holds, and is blown up without playing a hit', () => {
  const [burnt] = ticks('star-burns', 'a', 'onburnt');
  assert.deepEqual(ticks('star-burns', 'a', 'dropitem'), [burnt]);
  assert.deepEqual(operations('star-burns', 'a', 'stewer:StopCooking')[0].args, ['fire']);
  assert.deepEqual(
    operations('star-burns', 'a', 'AnimState:PlayAnimation').map(({ args }) => args),
    [['burnt', true]],
  );
  for (const pot of ['a', 'b']) {
    assert.deepEqual(ticks('star-burns', pot, 'Remove'), [1500], pot);
  }
});

test('the suppressor shoots a pot that smolders, each time the star heats it again', () => {
  const smolders = ticks('suppressor-smolder', 'pot', 'burnable:StartWildfire');
  const shots = ticks('suppressor-smolder', 'suppressor', 'putoutfire');
  const out = operations('suppressor-smolder', 'pot', 'burnable:Extinguish');
  assert.equal(smolders.length, 2);
  assert.equal(shots.length, 2);
  assert.deepEqual(
    out.map(({ args }) => args),
    [
      [true, -4],
      [true, -4],
    ],
  );
  smolders.forEach((tick, index) => assert.ok(tick < shots[index] && shots[index] < out[index].tick));
  assert.deepEqual(ticks('suppressor-smolder', 'pot', 'onignite'), []);
});

test('the suppressor puts a burning pot out once in range, and the pot is whole', () => {
  const [ignite] = ticks('suppressor-fire', 'pot', 'onignite');
  assert.ok(ignite < 450);
  assert.ok(ticks('suppressor-fire', 'suppressor', 'putoutfire').every(tick => tick > 450));
  assert.deepEqual(
    ticks('suppressor-fire', 'pot', 'onextinguish'),
    ticks('suppressor-fire', 'snowball#1', 'complexprojectile:Hit'),
  );
  assert.deepEqual(ticks('suppressor-fire', 'pot', 'onburnt'), []);
  assert.equal(spawned('suppressor-fire', 'snowball'), 1);
});

test('the snowball that puts a pot out freezes the pigman beside it, not the hound of fire, the player or who is far', () => {
  const name = 'suppressor-freezes';
  const [hit, ...more] = ticks(name, 'snowball#1', 'complexprojectile:Hit');
  assert.deepEqual([more, spawned(name, 'snowball')], [[], 1]);
  assert.deepEqual(ticks(name, 'pot', 'onextinguish'), [hit]);
  const chill = entity =>
    operations(name, entity, 'freezable:AddColdness')
      .filter(({ args }) => args[0] > 0)
      .map(({ tick, args }) => [tick, ...args]);
  // FIRESUPPRESSOR_ADD_COLDNESS is 2; a pigman's resistance is 2, the hound's 4.
  assert.deepEqual(['near', 'firehound', 'player', 'far'].map(chill), [[[hit, 2]], [[hit, 2]], [], []]);
  // 10 s frozen, 10 s thawing.
  assert.deepEqual(
    ['freeze', 'onthaw', 'unfreeze'].map(event => ticks(name, 'near', event)),
    [[hit], [hit + 300], [hit + 600]],
  );
  for (const entity of ['firehound', 'player', 'far']) {
    assert.deepEqual(ticks(name, entity, 'freeze'), [], entity);
  }
});

test('one snowball puts out the pigman a fire staff lit, running, and freezes it', () => {
  const name = 'suppressor-burning-creature';
  const [ignite] = ticks(name, 'subject', 'onignite');
  const [shot] = ticks(name, 'suppressor', 'putoutfire');
  const [hit] = ticks(name, 'snowball#1', 'complexprojectile:Hit');
  assert.ok(ignite < shot && shot < hit);
  assert.equal(spawned(name, 'snowball'), 1);
  assert.deepEqual(
    ['onextinguish', 'freeze', 'onthaw', 'unfreeze', 'onburnt'].map(event => ticks(name, 'subject', event)),
    [[hit], [hit], [hit + 300], [hit + 600], []],
  );
  assert.deepEqual([...ticks(name, 'far', 'freeze'), ...ticks(name, 'attacker', 'freeze')], []);
  const subject = scene(name)
    .states.at(-1)
    .entities.find(({ entity }) => entity === 'subject');
  assert.ok(subject.valid && subject.health < 250);
});

test('switched off, two burnt pots and a third on fire switch the suppressor on, and 30 s after its last shot off again', () => {
  const name = 'suppressor-emergency';
  const states = scene(name)
    .operations.filter(op => op.entity === 'suppressor' && op.kind === 'state')
    .map(op => [op.name, op.tick]);
  const at = state => states.find(([entered]) => entered === state)?.[1];
  const [first] = ticks(name, 'first', 'onburnt');
  const [second] = ticks(name, 'second', 'onburnt');
  // The pot 20 away burns down unnoticed at the same tick as the first: one alone is a warning.
  assert.deepEqual(ticks(name, 'far', 'onburnt'), [first]);
  assert.equal(at('light_on'), first);
  const glow = operations(name, 'firesuppressor_glow#1', 'AnimState:PlayAnimation').map(({ args }) => args[0]);
  assert.deepEqual(glow, ['green', 'yellow', 'red']);
  // EMERGENCY_WARNING_TIME: 3 s of warning at least.
  assert.ok(at('turn_on_light') > second && at('turn_on_light') - first > 90);
  assert.equal(spawned(name, 'snowball'), 1);
  assert.equal(ticks(name, 'third', 'onextinguish').length, 1);
  assert.deepEqual(ticks(name, 'third', 'onburnt'), []);
  // EMERGENCY_SHUT_OFF_TIME, 30 s, from the look at frame 8 of the shot: what it just shot at does not count as a fire.
  const off = ticks(name, 'suppressor', 'machineturnedoff').at(-1);
  assert.ok(off - at('shoot') >= 908 && off - at('shoot') <= 910);
});

test('out of fuel the suppressor leaves the fire, and fuel switches it on again', () => {
  const name = 'suppressor-fuel';
  const [off] = ticks(name, 'suppressor', 'machineturnedoff');
  const [on] = ticks(name, 'suppressor', 'machineturnedon');
  const [ignite] = ticks(name, 'first', 'onignite');
  assert.deepEqual(ticks(name, 'nitre', 'fueltaken'), [on]);
  assert.ok(off < ignite && ignite < on);
  assert.ok(ticks(name, 'suppressor', 'putoutfire').every(tick => tick > on));
  assert.deepEqual(ticks(name, 'first', 'onextinguish'), ticks(name, 'snowball#1', 'complexprojectile:Hit'));
});

test('asleep, the suppressor puts a fire out within 2 s of finding it, without a snowball', () => {
  const [ignite] = ticks('suppressor-asleep', 'pot', 'onignite');
  const [out] = ticks('suppressor-asleep', 'pot', 'onextinguish');
  assert.ok(out - ignite >= 30 && out - ignite <= 90);
  assert.equal(spawned('suppressor-asleep', 'snowball'), 0);
});

test('the suppressor protects the grass in its range, and revives what has withered', () => {
  const protect = entity => operations('suppressor-plants', entity, 'witherable:Protect').map(({ args }) => args);
  assert.deepEqual(['grass', 'withered', 'far'].map(protect), [[[60]], [[60]], []]);
  assert.equal(spawned('suppressor-plants', 'snowball'), 2);
  const [revived] = operations('suppressor-plants', 'withered', 'AnimState:PlayAnimation').slice(-1);
  assert.deepEqual(revived.args, ['dead_to_empty']);
});

for (const { prefab, profile } of [cookpot, firesuppressor]) {
  test(
    `the checked-in scenes of ${prefab} are what the Lua source records`,
    { skip: !hasSceneSource(sourceRoot) },
    async () => {
      const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...profile, scenarios: [] });
      assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), recorded[prefab]);
    },
  );
}
