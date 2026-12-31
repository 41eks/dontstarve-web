import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import bunnyman from './bunnyman-config.mjs';
import firehound from './firehound-config.mjs';
import hound from './hound-config.mjs';
import icebox from './icebox-config.mjs';
import icehound from './icehound-config.mjs';
import merm from './merm-config.mjs';
import pighouse from './pighouse-config.mjs';
import pigman from './pigman-config.mjs';
import { loadProfiles, profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';
import spider from './spider-config.mjs';
import spiderWarrior from './spider-warrior-config.mjs';
import { missingStandardScenes, prefabTraits, readExempt, standardScenesProblem } from './standard-scenes.mjs';

/** The profiles with a standard-combat scene. */
const fighters = [pigman, bunnyman, spider, spiderWarrior, hound, firehound, icehound, merm];
const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const read = prefab => JSON.parse(readFileSync(profileSnapshotFile(prefab), 'utf8'));

test('every snapshot has the standard scenes that apply to it, or is exempt for exactly those it lacks', async () => {
  const profiles = await loadProfiles();
  const exempt = readExempt();
  const prefabs = readdirSync(new URL('snapshots/', import.meta.url)).map(name => name.replace(/\.json$/, ''));
  const problems = prefabs.map(prefab =>
    standardScenesProblem({ ...read(prefab), prefab }, profiles[prefab]?.profile.standardSceneReferences, exempt),
  );
  assert.deepEqual(problems.filter(Boolean), []);
  assert.deepEqual(
    Object.keys(exempt).filter(prefab => !prefabs.includes(prefab)),
    [],
  );
});

test('the traits come from the scenarios, or from the scenes of a profile without any', () => {
  const { workActions, components } = prefabTraits(read('icebox'));
  assert.deepEqual(workActions, ['HAMMER']);
  assert.ok(!components.includes('burnable'));
  const house = prefabTraits(read('pighouse'));
  assert.deepEqual([house.workActions, house.tags], [['HAMMER'], ['structure']]);
  assert.ok(house.components.includes('propagator'));
});

test('a scene counts by what it recorded: one whose fire did not burn the prefab down is still missing', () => {
  const house = read('pighouse');
  assert.deepEqual(missingStandardScenes(house), []);
  const cut = {
    ...house,
    scenes: house.scenes.map(scene => ({ ...scene, operations: scene.operations.filter(op => op.name !== 'onburnt') })),
  };
  assert.deepEqual(missingStandardScenes(cut), ['fire']);
  assert.match(standardScenesProblem(cut, undefined, {}), /no scene for fire/);
  assert.equal(standardScenesProblem(cut, undefined, { pighouse: ['fire'] }), undefined);
  assert.match(standardScenesProblem(house, undefined, { pighouse: ['fire'] }), /no longer lacks fire/);
});

test('a reference must name a profile that has the chain, for a chain that applies', () => {
  const { scenes: _scenes, ...bare } = read('icebox');
  assert.deepEqual(missingStandardScenes(bare), ['blast', 'sinking']);
  assert.deepEqual(missingStandardScenes(bare, { blast: 'cookpot', sinking: 'boat' }), []);
  assert.throws(() => missingStandardScenes(bare, { blast: 'boat' }), /no scene of it reaches/);
  assert.throws(() => missingStandardScenes(bare, { fire: 'cookpot' }), /does not apply/);
});

test('the pig of a house is let out before the house is gone, whatever takes it', () => {
  for (const scene of read('pighouse').scenes) {
    const at = name => scene.operations.findIndex(op => op.entity === 'subject' && op.name === name);
    assert.ok(at('spawner:GoHome') >= 0 && at('spawner:GoHome') < at('spawner:ReleaseChild'), scene.name);
    assert.ok(at('spawner:ReleaseChild') < at('Remove'), scene.name);
  }
});

test('combat counts once another entity struck the prefab and killed it, or could not', () => {
  const pig = read('pigman');
  const without = (snapshot, name) => ({
    ...snapshot,
    scenes: snapshot.scenes.map(scene => ({ ...scene, operations: scene.operations.filter(op => op.name !== name) })),
  });
  assert.ok(!missingStandardScenes(pig).includes('combat'));
  assert.ok(missingStandardScenes(without(pig, 'death')).includes('combat'));
  assert.ok(missingStandardScenes(without(pig, 'attacked')).includes('combat'));
  // The punching bag has a minimum of health, and never dies.
  const bag = read('punchingbag');
  assert.ok(prefabTraits(bag).immortal);
  assert.ok(!missingStandardScenes(bag).includes('combat'));
  assert.ok(missingStandardScenes(without(bag, 'attacked')).includes('combat'));
});

test('the death of a firehound leaves three fires, that of an icehound freezes who stands by', () => {
  const happened = prefab => read(prefab).scenes.find(({ name }) => name === 'standard-combat').operations;
  const died = operations => operations.find(op => op.entity === 'subject' && op.name === 'death').tick;
  const fire = happened('firehound');
  const fires = fire.filter(op => op.name === 'loot_prefab_spawned' && op.data.loot.entity.startsWith('houndfire#'));
  assert.deepEqual(
    fires.map(({ tick }) => tick),
    Array(3).fill(died(fire)),
  );
  const ice = happened('icehound');
  assert.deepEqual(
    ice.filter(op => op.name === 'freeze').map(({ tick, entity }) => [tick, entity]),
    [[died(ice), 'attacker']],
  );
});

test('the one next to the struck prefab comes to its aid, the one out of reach does not', () => {
  for (const { prefab } of fighters) {
    const { operations, states } = read(prefab).scenes.find(({ name }) => name === 'standard-combat');
    const targets = entity => operations.filter(op => op.entity === entity && op.name === 'newcombattarget');
    assert.equal(targets('near')[0]?.data.target.entity, 'attacker', prefab);
    assert.deepEqual(targets('far'), [], prefab);
    assert.equal(states.at(-1).entities.find(({ entity }) => entity === 'subject').valid, false, prefab);
  }
});

for (const { prefab, profile } of [icebox, pighouse, ...fighters]) {
  test(
    `the checked-in scenes of ${prefab} are what the Lua source records`,
    { skip: !hasSceneSource(sourceRoot) },
    async () => {
      const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...profile, scenarios: [] });
      assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), read(prefab).scenes);
    },
  );
}
