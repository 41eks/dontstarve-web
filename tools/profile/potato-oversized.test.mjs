import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import potatoOversized from './potato-oversized-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'a `tagged:` query answers a holder, which decides how a giant potato perishes',
  { skip: !sourceRoot },
  async () => {
    const { profile } = potatoOversized;
    const names = ['perish-ground', 'perish-carried'];
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'potato_oversized', {
      ...profile,
      scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
    });
    const calls = name =>
      recordings.find(({ scenario }) => scenario.name === name).operations.filter(op => op.kind === 'call');
    const ground = calls('perish-ground').filter(op => ['SpawnPrefab', 'DropLoot'].includes(op.name));
    assert.deepEqual(
      ground.map(op => [op.name, op.args[0]]),
      [['SpawnPrefab', 'potato_oversized_rotten']],
    );
    const carried = calls('perish-carried');
    assert.ok(carried.some(op => op.name === 'HasTag' && op.args[0] === 'gym'));
    assert.deepEqual(carried.findLast(op => op.name === 'SetLoot').args[0], Array(5).fill('spoiled_food'));
    assert.ok(!carried.some(op => op.name === 'SpawnPrefab'));
  },
);
