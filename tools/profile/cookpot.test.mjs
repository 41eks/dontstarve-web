import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import cookpot from './cookpot-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const record = async name => {
  const { profile } = cookpot;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, 'cookpot', {
    ...profile,
    scenes: [],
    scenarios: profile.scenarios.filter(scenario => scenario.name === name),
  });
  return recordings[0];
};

test(
  '`dispatchEvents` lets stewer.lua hear container.lua, at the Lua line that pushed',
  { skip: !sourceRoot },
  async () => {
    const { entity, operations } = await record('master-spoil');
    const own = operations.filter(op => op.entity === entity && op.kind === 'call');
    const closed = own.findIndex(op => op.name === 'PushEvent' && op.args[0] === 'onclose');
    assert.equal(own[closed].source.file, 'components/container.lua');
    // Closed with four ingredients: ready to cook, until DestroyContents takes the first one.
    assert.deepEqual(
      own.slice(closed + 1, closed + 4).map(({ name, args, source }) => [name, args[0], source.file]),
      [
        ['AddTag', 'readytocook', 'components/stewer.lua'],
        ['PushEvent', 'itemlose', 'components/container.lua'],
        ['RemoveTag', 'readytocook', 'components/stewer.lua'],
      ],
    );
  },
);

test('`componentReferences` names the stewer its tasks take', { skip: !sourceRoot }, async () => {
  const { entity, operations } = await record('master-mid');
  const tasks = operations.filter(op => op.name === 'DoTaskInTime' && op.source.file === 'components/stewer.lua');
  assert.deepEqual(
    tasks.map(op => op.args[2]),
    [0, 1].map(() => ({ kind: 'reference', entity, target: 'components.stewer' })),
  );
});

test('`sortAssets` orders the assets cookpot.lua adds with pairs()', { skip: !sourceRoot }, async () => {
  const { assets } = await record('client');
  const names = assets.map(({ type, path }) => type + path);
  assert.deepEqual(names, [...names].sort());
});
