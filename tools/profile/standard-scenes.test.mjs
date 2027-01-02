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

test('a sinking boat leaves what flies over it alone', () => {
  const pot = read('icebox');
  const scenes = pot.scenes.filter(({ name }) => name !== 'standard-sinking');
  assert.deepEqual(missingStandardScenes({ ...pot, scenes }), ['sinking']);
  assert.ok(prefabTraits(read('bee')).tags.includes('ignorewalkableplatformdrowning'));
  assert.deepEqual(missingStandardScenes(read('bee')), []);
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

test('freeze counts once the prefab froze and was free again, ignite once its fire was out', () => {
  const pig = read('pigman');
  const without = name => ({
    ...pig,
    scenes: pig.scenes.map(scene => ({ ...scene, operations: scene.operations.filter(op => op.name !== name) })),
  });
  const missing = snapshot => missingStandardScenes(snapshot).filter(chain => ['freeze', 'ignite'].includes(chain));
  assert.deepEqual(missing(pig), []);
  assert.deepEqual(missing(without('unfreeze')), ['freeze']);
  assert.deepEqual(missing(without('onignite')), ['ignite']);
  // A house burns down instead, a firehound does not burn, and the gems of Klaus's deer keep both circles off.
  assert.deepEqual(missing({ ...read('pighouse'), scenes: [] }), []);
  assert.deepEqual(missing({ ...read('firehound'), scenes: [] }), ['freeze']);
  const gemmed = { recordings: [], traits: { components: ['burnable', 'freezable', 'health'] } };
  assert.deepEqual(missing(gemmed), ['freeze', 'ignite']);
  const own = name => ({ entity: 1, kind: 'call', name: 'AddTag', args: [name] });
  const recordings = [{ scenario: { master: true }, entity: 1, operations: [own('deergemresistance')] }];
  assert.deepEqual(missing({ ...gemmed, recordings }), []);
});

test('the ice circle freezes at once whatever the resistance, a blow breaks the ice, and the rest thaws', () => {
  for (const { prefab } of [pigman, spider, hound, firehound]) {
    const { operations } = read(prefab).scenes.find(({ name }) => name === 'standard-freeze');
    const ticks = (entity, name) =>
      operations.filter(op => op.entity === entity && op.name === name).map(op => op.tick);
    // It takes effect at 60. Frozen for a second more after the circle, then 10 s thawing.
    assert.deepEqual(
      ['freeze', 'onthaw', 'unfreeze'].map(name => ticks('subject', name)),
      [[61], [120], [420]],
      prefab,
    );
    assert.deepEqual(
      [ticks('struck', 'freeze'), ticks('struck', 'unfreeze')],
      [[61], ticks('struck', 'attacked')],
      prefab,
    );
    assert.deepEqual(ticks('far', 'freeze'), [], prefab);
  }
});

test('the fire circle lights what stands in it for a second, which burns for 8 s and lives', () => {
  for (const { prefab } of [pigman, spider, hound]) {
    const { operations, states } = read(prefab).scenes.find(({ name }) => name === 'standard-ignite');
    const ticks = (entity, name) =>
      operations.filter(op => op.entity === entity && op.name === name).map(op => op.tick);
    const [lit] = ticks('subject', 'onignite');
    assert.equal(lit, 61, prefab);
    // The circle keeps the fire going as long as it lasts, to 70 here.
    assert.deepEqual(ticks('subject', 'onburnt'), [70 + 240], prefab);
    assert.deepEqual(ticks('far', 'onignite'), [], prefab);
    assert.ok(states.at(-1).entities.find(({ entity }) => entity === 'subject').health > 0, prefab);
  }
});

test('hired counts once the prefab was won over, and fought or worked for its leader', () => {
  const pig = read('pigman');
  const without = (name, entity) => ({
    ...pig,
    scenes: pig.scenes.map(scene => ({
      ...scene,
      operations: scene.operations.filter(op => op.name !== name || op.entity !== entity),
    })),
  });
  assert.deepEqual(prefabTraits(pig).graphActions.includes('CHOP'), true);
  const hired = snapshot => missingStandardScenes(snapshot).filter(chain => chain.startsWith('hired'));
  assert.deepEqual(hired(pig), []);
  assert.deepEqual(hired(without('startfollowing', 'subject')), ['hiredCombat', 'hiredWork']);
  assert.deepEqual(hired(without('attacked', 'leader')), ['hiredCombat']);
  const idle = {
    ...pig,
    scenes: pig.scenes.map(scene => ({
      ...scene,
      operations: scene.operations.filter(op => op.name !== 'workfinished'),
    })),
  };
  assert.deepEqual(hired(idle), ['hiredWork']);
  // A bunnyman is hired too, but its stategraph does not chop, and a beefalo follows its bell.
  assert.deepEqual(hired({ ...read('bunnyman'), scenes: [] }), ['hiredCombat']);
  assert.deepEqual(hired(read('beefalo')), []);
});

test('a hired pigman fights and works for its leader until struck or left behind, the other one does not', () => {
  const { scenes } = read('pigman');
  const fight = scenes.find(({ name }) => name === 'standard-hired-combat').operations;
  const targets = entity =>
    fight.filter(op => op.entity === entity && op.name === 'newcombattarget').map(op => op.data.target.entity);
  assert.deepEqual(targets('subject'), ['foe', 'prey', 'leader']);
  assert.deepEqual(targets('near'), ['leader']);
  assert.ok(fight.some(op => op.entity === 'subject' && op.name === 'stopfollowing'));

  const { operations, states } = scenes.find(({ name }) => name === 'standard-hired-work');
  const worked = operations.filter(op => op.name === 'worked');
  assert.ok(worked.every(op => op.data.worker.entity === 'subject'));
  const felled = operations.filter(op => op.name === 'workfinished').map(op => op.entity);
  assert.deepEqual(felled, ['tree', 'next']);
  assert.ok(worked.at(-1).entity === 'last' && worked.at(-1).data.workleft > 0);
  // Its leader is at x = -25 by then, and the trees at 3 to 9.
  assert.ok(states.at(-1).entities.find(({ entity }) => entity === 'subject').x < 0);
});

test('a spider follows Webber for a gift and the wearer of a spider hat for the hat, and turns on either', () => {
  const { scenes } = read('spider');
  const scene = wanted => scenes.find(({ name }) => name === wanted).operations;
  const of = (operations, entity, name) => operations.filter(op => op.entity === entity && op.name === name);
  const targets = (operations, entity) => of(operations, entity, 'newcombattarget').map(op => op.data.target.entity);
  for (const [name, near] of [
    ['standard-hired-combat', ['leader']],
    ['standard-hired-by-hat', []],
  ]) {
    const operations = scene(name);
    assert.deepEqual(targets(operations, 'subject'), ['foe', 'prey', 'leader'], name);
    assert.deepEqual(targets(operations, 'near'), near, name);
    assert.deepEqual(of(operations, 'near', 'startfollowing'), [], name);
    assert.ok(of(operations, 'foe', 'death').length && of(operations, 'prey', 'death').length, name);
    assert.equal(of(operations, 'subject', 'stopfollowing').length, 1, name);
  }
  assert.equal(of(scene('standard-hired-combat'), 'subject', 'trade').length, 1);
  assert.equal(of(scene('standard-hired-by-hat'), 'subject', 'trade').length, 0);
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
