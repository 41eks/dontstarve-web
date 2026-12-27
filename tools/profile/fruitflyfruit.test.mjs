import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import fruitflyFruit from './fruitflyfruit-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const record = async names => {
  const { profile } = fruitflyFruit;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, 'fruitflyfruit', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
  });
  return recordings;
};
const calls = (recording, target, name) =>
  recording.operations.filter(op => op.kind === 'call' && op.target === target && op.name === name);

test('`worldTagComponents` and `spawnStubPhysics` give OnInit a fly to lead', { skip: !sourceRoot }, async () => {
  const [spawn, rebind] = await record(['master-init-spawn', 'master-init-rebind']);
  // The found fly is a recorded entity with health and follower: SetLeader names the fruit.
  for (const recording of [spawn, rebind]) {
    const [leader] = calls(recording, 'components.follower', 'SetLeader').map(op => op.args[0]);
    assert.equal(leader.entity, recording.entity);
  }
  assert.equal(calls(rebind, 'global', 'SpawnPrefab').length, 0);
  // The spawned stub has Physics: Teleport to the fruit, as FindWalkableOffset finds no offset.
  assert.deepEqual(
    calls(spawn, 'Physics', 'Teleport')
      .filter(op => op.entity !== spawn.entity)
      .map(op => op.args),
    [[0, 0, 0]],
  );
});

test('inventoryitem:RemoveFromOwner is recorded for a held fruit', { skip: !sourceRoot }, async () => {
  const [held] = await record(['master-held']);
  assert.deepEqual(
    calls(held, 'components.inventoryitem', 'RemoveFromOwner').map(op => op.args),
    [[true]],
  );
  assert.equal(calls(held, 'components.inventory', 'GiveItem').length, 1);
});
