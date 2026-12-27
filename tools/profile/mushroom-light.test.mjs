import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import mushroomLight2 from './mushroom-light2-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  '`containerItems` runs the Lua filters over held and nested items, and Light answers IsEnabled',
  { skip: !sourceRoot },
  async () => {
    const { profile, prefab } = mushroomLight2;
    const scenario = profile.scenarios.find(({ name }) => name === 'master-colours');
    const nested = {
      prefab: 'shard',
      tags: ['lightcontainer'],
      contents: [{ prefab: 'spore_small', tags: ['spore'] }],
    };
    const getstatus = { field: ['inspectable', 'getstatus', 'self'] };
    const { recordings } = await recordPrefab(sourceRoot, profile.file, prefab, {
      ...profile,
      scenarios: [
        {
          ...scenario,
          containerItems: [nested, { prefab: 'spore_medium', tags: ['spore'] }, { prefab: 'log', tags: [] }],
          steps: [getstatus, { event: ['itemget'] }, getstatus, { contents: [] }, { event: ['itemlose'] }, getstatus],
        },
      ],
    });
    const { operations } = recordings[0];
    // is_battery_type, is_fulllighter, IsRedSpore, IsGreenSpore (inside the shard), IsBlueSpore; then the empty lamp's.
    assert.deepEqual(
      operations.filter(op => op.name === 'FindItems').map(op => [op.args[0].name, op.args[1]]),
      [
        ['is_battery_type', 2],
        ['is_fulllighter', 0],
        ['IsRedSpore', 1],
        ['IsGreenSpore', 1],
        ['IsBlueSpore', 0],
        ['is_battery_type', 0],
      ],
    );
    assert.deepEqual(
      operations.filter(op => op.name === 'getstatus' && op.kind === 'return').map(op => op.args[0]),
      ['OFF', 'ON', 'OFF'],
    );
  },
);
