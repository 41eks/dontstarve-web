import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import beefalo from './beefalo-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('beefalo'), 'utf8'));
const scene = name => scenes.find(recorded => recorded.name === name);
const operations = (name, entity, operation) =>
  scene(name).operations.filter(op => op.entity === entity && op.name === operation);
const ticks = (...of) => operations(...of).map(({ tick }) => tick);
const targets = (name, entity) => operations(name, entity, 'newcombattarget').map(({ data }) => data.target.entity);
const last = (name, entity) =>
  scene(name)
    .states.at(-1)
    .entities.find(row => row.entity === entity);

test('in the mating season a beefalo goes for who comes near, and lets go 30 from its herd', () => {
  assert.equal(operations('herd-mood', 'subject', 'entermood').length, 1);
  assert.deepEqual(targets('herd-mood', 'subject'), ['passerby']);
  // Nobody struck it, so the herd is not called.
  assert.deepEqual(targets('herd-mood', 'near'), []);
  assert.deepEqual(operations('herd-mood', 'subject', 'combat:ShareTarget'), []);
  assert.deepEqual(
    operations('herd-mood', 'passerby', 'attacked').map(({ data }) => data.damage),
    [34],
  );
  const [lost] = ticks('herd-mood', 'subject', 'losttarget');
  const [moved] = scene('herd-mood').operations.filter(op => op.name === 'moveTo' && op.tick > 200);
  assert.ok(lost - moved.tick < 180, 'KeepTarget ends the chase before MAX_CHASE_TIME does');
  assert.deepEqual(operations('herd-mood', 'subject', 'combat:GiveUp'), []);
});

test('out of season it fights who struck it, with its herd, and gives the chase up after 6 s', () => {
  const [blow] = ticks('herd-calm', 'passerby', 'onattackother');
  for (const entity of ['subject', 'near']) {
    assert.deepEqual(ticks('herd-calm', entity, 'newcombattarget'), [blow], entity);
    assert.equal(operations('herd-calm', entity, 'combat:GiveUp').length, 1, entity);
    const [strike] = ticks('herd-calm', entity, 'onattackother');
    const [over] = ticks('herd-calm', entity, 'combat:GiveUp');
    assert.ok(over - strike >= 180 && over - strike < 200, entity);
    assert.equal(last('herd-calm', entity).target, undefined);
  }
  assert.deepEqual(targets('herd-calm', 'far'), []);
});

test('a torch lights it, it runs while it burns, and those beside it are not lit', () => {
  assert.equal(operations('torch-burns', 'subject', 'onignite').length, 1);
  assert.equal(operations('torch-burns', 'subject', 'burnable:Extinguish').length, 1);
  assert.deepEqual(operations('torch-burns', 'near', 'onignite'), []);
  const hurt = operations('torch-burns', 'subject', 'healthdelta').filter(({ data }) => data.cause === 'fire');
  assert.ok(hurt.length > 10);
  assert.ok(last('torch-burns', 'subject').health < 983);
});

test('the checked-in scenes are what the Lua source records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { profile, prefab } = beefalo;
  const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { scenarios: [], scenes: profile.scenes });
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
