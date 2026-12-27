import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import klausSack from './klaus-sack-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  '`key:` items reach klaussacklock, and `walkablePoints` runs the custom check over `playersInRange`',
  { skip: !sourceRoot },
  async () => {
    const { profile, prefab } = klausSack;
    const names = ['master-true-key', 'master-wrong-key', 'master-not-a-key'];
    const { recordings } = await recordPrefab(sourceRoot, profile.file, prefab, {
      ...profile,
      scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
    });
    const returned = Object.fromEntries(
      recordings.map(({ scenario, operations }) => [
        scenario.name,
        operations
          .filter(op => op.name === 'UseKey' && op.kind === 'return')
          .map(op => [op.args[0], op.args[1]?.kind ?? op.args[1]]),
      ]),
    );
    assert.deepEqual(returned, {
      'master-true-key': [[true, undefined]],
      'master-wrong-key': [
        [false, 'WRONGKEY'],
        [false, 'WRONGKEY'],
      ],
      'master-not-a-key': [
        [false, 'nil'],
        [false, undefined],
      ],
    });
    // The third point is the first without a player near it, so klaus stands there and the fourth is not asked.
    const wrong = recordings.find(({ scenario }) => scenario.name === 'master-wrong-key').operations;
    assert.deepEqual(
      wrong.filter(op => op.name === 'FindPlayersInRangeSq').map(op => op.args.slice(0, 3)),
      [
        [40, 0, 0],
        [0, 0, 40],
        [-40, 0, 0],
      ],
    );
    assert.deepEqual(wrong.find(op => op.name === 'SetPosition').args, [-40, 0, 0]);
  },
);
