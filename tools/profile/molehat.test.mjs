import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import molehatPrefab from './molehat-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'an equipped item whose wearer holds it reaches the wearer through inventoryitem.owner',
  { skip: !sourceRoot },
  async () => {
    const { profile } = molehatPrefab;
    const names = new Set(['master-perish', 'master-perish-unequipped']);
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'molehat', {
      ...profile,
      scenarios: profile.scenarios.filter(({ name }) => names.has(name)),
    });
    const sounds = scenario => {
      const { operations } = snapshot.recordings.find(recording => recording.scenario.name === scenario);
      const removal = operations.findIndex(({ target, name }) => target === 'inst' && name === 'Remove');
      return operations
        .slice(0, removal)
        .filter(({ target, name }) => target === 'SoundEmitter' && name === 'PlaySound')
        .map(({ entity, args }) => [entity, args[0]]);
    };
    // equip.holdsItem: mole_perish (hats.lua 1807-1815) finds the wearer (entity 2) and turns the goggles off before
    // the hat removes itself; unequipped, it only removes.
    assert.deepEqual(sounds('master-perish'), [
      [2, 'dontstarve_DLC001/common/moggles_on'],
      [2, 'dontstarve_DLC001/common/moggles_off'],
    ]);
    assert.deepEqual(sounds('master-perish-unequipped'), []);
  },
);
