import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import mutatorWaterPrefab from './mutator-water-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'component steps pass named entities: the doer spider a source spidermutator mutates, with its prefab',
  { skip: !sourceRoot },
  async () => {
    const { profile } = mutatorWaterPrefab;
    const names = new Set(['master', 'master-same-target']);
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'mutator_water', {
      ...profile,
      scenarios: profile.scenarios.filter(({ name }) => names.has(name)),
    });
    const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
    const canMutate = ({ operations }) =>
      operations.find(op => op.kind === 'return' && op.target === 'components.spidermutator' && op.name === 'CanMutate')
        .args[0];
    // doer.prefab: "spider" can mutate, "spider_water" is already the target.
    assert.equal(canMutate(recording('master')), true);
    assert.equal(canMutate(recording('master-same-target')), false);
    const { entity, operations } = recording('master');
    const onSpider = operations.filter(op => op.entity !== entity && op.target === 'inst');
    assert.deepEqual(
      onSpider.map(op => [op.kind, op.name, op.args[0]?.kind ?? op.args[0]]),
      [
        ['write', 'mutation_target', 'spider_water'],
        // The catcher stand-in is the giver.
        ['write', 'mutator_giver', 'reference'],
        ['call', 'PushEvent', 'mutate'],
      ],
    );
  },
);
