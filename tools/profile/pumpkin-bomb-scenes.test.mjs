import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { profileSnapshotFile } from './profiles.mjs';
import pumpkinBomb from './pumpkin-bomb-config.mjs';
import { recordPrefab } from './record.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { scenes } = JSON.parse(readFileSync(profileSnapshotFile('pumpkin_bomb'), 'utf8'));
const scene = name => scenes.find(recorded => recorded.name === name);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
const operations = (name, entity, operation) =>
  scene(name).operations.filter(op => op.entity === entity && op.name === operation);
const last = (name, entity) =>
  scene(name)
    .states.at(-1)
    .entities.find(row => row.entity === entity);
/** The damage of each hit an entity took. */
const damage = (name, entity) => operations(name, entity, 'attacked').map(({ data }) => data.damage);

test('the blast hurts and throws back what is within 3.5, but only throws another player back', () => {
  const [{ tick }] = operations('bomb-thrown', 'bomb', 'Remove');
  assert.deepEqual(damage('bomb-thrown', 'pig'), [50]);
  assert.deepEqual(damage('bomb-thrown', 'bag'), [50]);
  assert.deepEqual(
    operations('bomb-thrown', 'bag', 'workable:WorkedBy').map(({ args }) => args[1]),
    [4],
  );
  assert.deepEqual(damage('bomb-thrown', 'other'), []);
  for (const entity of ['pig', 'bag', 'other']) {
    assert.deepEqual(
      operations('bomb-thrown', entity, 'knockback')
        .filter(({ kind }) => kind === 'event')
        .map(op => op.tick),
      [tick],
      entity,
    );
  }
  assert.deepEqual(operations('bomb-thrown', 'far', 'explosion'), []);
});

test('the bomb is the attacker and the thrower the target it suggests', () => {
  assert.deepEqual(operations('bomb-thrown', 'pig', 'attacked')[0].data.attacker, { entity: 'bomb' });
  assert.equal(last('bomb-thrown', 'pig').target, 'thrower');
  assert.equal(last('bomb-knockback', 'facing').target, undefined);
});

test('the thrower within the blast is hurt, the other player is not', () => {
  assert.deepEqual(damage('bomb-self', 'thrower'), [50]);
  assert.deepEqual(damage('bomb-self', 'other'), []);
});

test('a stack multiplies the damage', () => assert.deepEqual(damage('bomb-stack', 'pig'), [150]));

test('a knockback moves away from the bomb whichever way its target faces, faster the nearer it is', () => {
  const speeds = entity =>
    operations('bomb-knockback', entity, 'Physics:SetMotorVelOverride').map(({ args }) => args[0]);
  // commonstates.lua: 10 * (1 - 0.3 * d² / r²), backwards for the one that faces the bomb.
  near(speeds('facing')[0], -10 * (1 - (0.3 * 2 ** 2) / 3.5 ** 2));
  near(speeds('turned')[0], 10 * (1 - (0.3 * 1 ** 2) / 3.5 ** 2));
  assert.equal(last('bomb-knockback', 'turned').rotation, 180);
  assert.ok(last('bomb-knockback', 'facing').x > 5);
  assert.ok(last('bomb-knockback', 'turned').x < -4);
  for (const pigman of ['facing', 'turned']) {
    const states = scene('bomb-knockback').operations.filter(op => op.entity === pigman && op.kind === 'state');
    assert.deepEqual(
      states.slice(0, 2).map(({ name, tick }) => [name, tick]),
      [
        ['knockback', 0],
        ['idle', 40],
      ],
    );
  }
});

test('the checked-in scenes are what the Lua source records', { skip: !hasSceneSource(sourceRoot) }, async () => {
  const { profile, prefab } = pumpkinBomb;
  const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, profile);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
});
