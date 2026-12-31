import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import chessjunk from './chessjunk1-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('chessjunk1'), 'utf8'));
const scene = name => scenes.find(entry => entry.name === name);
const operations = (name, entity, operation) =>
  scene(name).operations.filter(op => op.entity === entity && op.name === operation);
const ticks = (name, entity, operation) => operations(name, entity, operation).map(({ tick }) => tick);
/** What followed the loot of the pile, by `entity name`, only what `names` lists. */
const order = (name, names) =>
  scene(name)
    .operations.filter(op => names.includes(op.name))
    .map(op => (op.entity ? `${op.entity} ${op.name}` : op.name));
const leaders = (name, scion) =>
  operations(name, scion, 'leaderchanged').map(({ tick, data }) => [tick, data.new?.entity]);
const states = name =>
  Object.fromEntries(
    scene(name)
      .states.at(-1)
      .entities.map(row => [row.entity, row]),
  );

const HAMMERED = {
  'hammer-scion-1': 'knight_nightmare#1',
  'hammer-scion-2': 'rook_nightmare#1',
  'hammer-scion-3': 'bishop_nightmare#1',
};

test('the third blow brings the lightning, the smoke and a scion that goes for the hammerer alone', () => {
  for (const [name, scion] of Object.entries(HAMMERED)) {
    assert.deepEqual(
      order(name, ['lootdropper:DropLoot', 'Remove', 'ms_sendlightningstrike', 'combat:SetTarget', 'workfinished']),
      [
        'pile lootdropper:DropLoot',
        'pile Remove',
        'ms_sendlightningstrike',
        `${scion} combat:SetTarget`,
        'pile workfinished',
      ],
      name,
    );
    const spawns = scene(name).operations.filter(op => op.name === 'SpawnPrefab' && op.tick === 20);
    assert.deepEqual(spawns.map(({ entity }) => entity).slice(-2), ['maxwell_smoke#1', scion], name);
    assert.deepEqual(operations(name, scion, 'combat:SetTarget')[0].args, [{ entity: 'hammerer' }], name);
    const { pile, far, bystander } = states(name);
    assert.deepEqual([pile.valid, far.valid, bystander.health], [false, true, 1000], name);
  }
});

test('three gears wake the pile 21 ticks later, and the scion follows who repaired it, not who stands closer', () => {
  assert.deepEqual(
    operations('repair-doer', 'pile', 'AnimState:PlayAnimation').map(({ args }) => args),
    [['hit1'], ['hit1'], ['hit1', true]],
  );
  assert.deepEqual(ticks('repair-doer', 'pile', 'repairable:Repair'), [0, 5, 10]);
  assert.deepEqual(ticks('repair-doer', 'pile', 'Remove'), [31]);
  assert.deepEqual(leaders('repair-doer', 'bishop_nightmare#1'), [[31, 'doer']]);
  assert.equal(states('repair-doer').far.valid, true);
});

test('with its repairer dead, the scion follows the nearest player alive', () => {
  assert.deepEqual(leaders('repair-doer-dead', 'rook_nightmare#1'), [[31, 'near']]);
});

test('with nobody in reach, the scion remembers its repairer and follows them once they live again', () => {
  const scion = 'rook_nightmare#1';
  const [remembered] = operations('repair-remembered', scion, 'followermemory:RememberLeaderDetails');
  assert.deepEqual([remembered.tick, remembered.args], [31, ['KU_doer', 'doer']]);
  const [[tick, leader], ...rest] = leaders('repair-remembered', scion);
  assert.deepEqual([leader, rest], ['doer', []]);
  assert.ok(tick > 55);
});

test('a bomb is a worker as good as a hammer: all the work at once, and no scion here', () => {
  const [worked] = operations('standard-blast', 'subject', 'workable:WorkedBy');
  assert.deepEqual(worked.args, [{ entity: 'bomb' }, 4]);
  assert.deepEqual(
    ticks('standard-blast', 'subject', 'Remove'),
    ticks('standard-blast', 'collapse_small#1', 'SpawnPrefab'),
  );
  assert.equal(states('standard-blast').far.valid, true);
});

test('the checked-in scenes are what the Lua source records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { profile, prefab } = chessjunk;
  const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...profile, scenarios: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
