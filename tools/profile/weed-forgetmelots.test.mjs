import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import weedPrefab from './weed-forgetmelots-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

async function record(...names) {
  const { profile } = weedPrefab;
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'weed_forgetmelots', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
  });
  return name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
}

const calls = (operations, target) =>
  operations.filter(op => op.kind === 'call' && op.target === target).map(op => [op.name, ...op.args]);

test(
  'findEntitiesCalls answers each FindEntities call in turn, and a found entity records Remove',
  { skip: !sourceRoot },
  async () => {
    const { entity: weed, operations } = (await record('master-spread-soil'))('master-spread-soil');
    // The soil in reach, then no weed near it: the new weed takes the soil's place and the soil is removed.
    assert.deepEqual(
      operations.filter(op => op.name === 'FindEntities').map(op => op.args.slice(3, 5)),
      [
        [5, ['soil']],
        [1.5, ['weed_forgetmelots']],
      ],
    );
    assert.ok(operations.some(op => op.target === 'inst' && op.name === 'Remove' && op.entity !== weed));
    assert.ok(!operations.some(op => op.target === 'inst' && op.name === 'Remove' && op.entity === weed));
    const planted = operations.find(op => op.name === 'PushEvent' && op.args[0] === 'on_planted');
    assert.equal(planted.args[1].in_soil, true);
  },
);

test(
  'a world component listed by method names records its calls, and the map answers tilling and the tile',
  { skip: !sourceRoot },
  async () => {
    const recorded = await record('master-grow', 'master-spread-blocked', 'master-dig', 'master-dig-small');
    const recording = name => recorded(name).operations;
    assert.deepEqual(
      calls(recording('master-grow'), 'TheWorld.components.farming_manager').map(([name, , , , nutrients]) => [
        name,
        nutrients,
      ]),
      [
        ['CycleNutrientsAtPoint', [2, 2, 2]],
        ['CycleNutrientsAtPoint', [2, 2, 2]],
        ['CycleNutrientsAtPoint', [2, 2, 2]],
      ],
    );
    // canTill false: three CanTillSoilAtPoint tries and no CollapseSoilAtPoint.
    assert.deepEqual(
      calls(recording('master-spread-blocked'), 'TheWorld.Map').map(([name]) => name),
      ['CanTillSoilAtPoint', 'CanTillSoilAtPoint', 'CanTillSoilAtPoint'],
    );
    // tile FARMING_SOIL: dig_up breaks a farm_soil; without a tile the point is not farming soil.
    const spawned = operations =>
      operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab').map(op => op.args[0]);
    assert.deepEqual(spawned(recording('master-dig')), ['dirt_puff', 'farm_soil', 'weed_forgetmelots_respawner']);
    assert.deepEqual(spawned(recording('master-dig-small')), ['dirt_puff']);
  },
);

test('a DoTaskInTime handle answers NextTime with its delay, for GetTaskRemaining', { skip: !sourceRoot }, async () => {
  const saves = (await record('master'))('master').operations.filter(
    op => op.kind === 'return' && op.name === 'OnSave',
  );
  // OnLoad's magicgrowthtime 2 is saved back as the task's remaining time.
  assert.equal(saves[1].args[0].magicgrowthtime, 2);
});
