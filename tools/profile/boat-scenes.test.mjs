import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import boat from './boat-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('boat'), 'utf8'));
const [scene] = scenes;
const operations = (entity, name) => scene.operations.filter(op => op.entity === entity && op.name === name);
const ticks = (entity, name) => operations(entity, name).map(({ tick }) => tick);
const aboard = ['pot', 'meat', 'stone', 'player'];

test('the leak takes the last health, and the boat breaks up through its stategraph', () => {
  assert.deepEqual(operations('boat', 'health:DoDelta')[0].args, [-1]);
  const [death] = ticks('boat', 'death');
  const states = scene.operations.filter(op => op.entity === 'boat' && op.kind === 'state');
  // 0.75 s until it snaps, then the 3 s of crack.
  assert.deepEqual(
    states.map(({ name, tick }) => [name, tick - death]),
    [
      ['ready_to_snap', 0],
      ['snapping', 23],
      ['popping', 113],
    ],
  );
  const damage = operations('boat', 'SoundEmitter:PlaySoundWithParams').map(({ args }) => args[1]?.intensity);
  assert.deepEqual(
    damage.filter(intensity => intensity !== undefined),
    [0.8, 0.1, 0.2, 0.3, 0.3, 0.4, 0.4, 0.5, 0.5, 0.6, 0.6, 1],
  );
});

test('who is aboard hears that it breaks and that it sinks; only the player hears onpresink', () => {
  for (const id of aboard) {
    assert.deepEqual(ticks(id, 'abandon_ship'), ticks('boat', 'ready_to_snap'), id);
    assert.deepEqual(ticks(id, 'onsink'), ticks('boat', 'Remove'), id);
    assert.equal(operations(id, 'onpresink').length, id === 'player' ? 1 : 0, id);
  }
});

test('the sinking boat destroys the pot; the meat floats, the cut stone sinks and the player is left', () => {
  assert.deepEqual(operations('pot', 'workable:Destroy')[0].args, [{ entity: 'boat' }]);
  assert.deepEqual(operations('pot', 'dropitem')[0].data, { item: { entity: 'carrot' } });
  assert.equal(operations('meat', 'floater_startfloating').length, 1);
  assert.equal(operations('stone', 'floater_startfloating').length, 0);
  const valid = Object.fromEntries(scene.states.at(-1).entities.map(row => [row.entity, row.valid]));
  assert.deepEqual(valid, { boat: false, pot: false, carrot: true, meat: true, stone: false, player: true });
});

test('the checked-in scene of boat is what the Lua source records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const snapshot = await recordPrefab(sourceRoot, boat.profile.file, 'boat', { ...boat.profile, scenarios: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
