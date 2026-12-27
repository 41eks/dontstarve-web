import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import hutchFishbowl from './hutch-fishbowl-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const record = async names => {
  const { profile } = hutchFishbowl;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, 'hutch_fishbowl', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
  });
  return recordings;
};
const calls = (recording, target, name) =>
  recording.operations.filter(op => op.kind === 'call' && op.target === target && op.name === name);

test(
  '`walkableOffset` is the offset FindWalkableOffset finds, after the call is recorded',
  { skip: !sourceRoot },
  async () => {
    const [respawn, nospawn] = await record(['master-respawn', 'master-nospawn']);
    for (const recording of [respawn, nospawn]) {
      assert.equal(calls(recording, 'global', 'FindWalkableOffset').length, 1);
    }
    // GetSpawnPoint adds the fishbowl's position (the origin) to the offset; Hutch is teleported there.
    assert.deepEqual(
      calls(respawn, 'Physics', 'Teleport')
        .filter(op => op.entity !== respawn.entity)
        .map(op => op.args),
      [[8, 0, 6]],
    );
    // Without the option the call still answers nil: no Hutch is spawned.
    assert.equal(calls(nospawn, 'global', 'SpawnPrefab').length, 0);
  },
);
