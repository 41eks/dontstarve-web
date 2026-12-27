import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import eyebrellahatPrefab from './eyebrellahat-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test('equip.player gives the wearer the shadow and head layers of a player', { skip: !sourceRoot }, async () => {
  const { profile } = eyebrellahatPrefab;
  const names = new Set(['master', 'master-player']);
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'eyebrellahat', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => names.has(name)).map(scenario => ({ ...scenario, skins: false })),
  });
  const [other, player] = snapshot.recordings.map(({ operations }) => {
    const calls = (target, name) =>
      operations.filter(op => op.entity === 2 && op.target === target && op.name === name).map(({ args }) => args);
    return {
      shadows: calls('DynamicShadow', 'SetSize'),
      heads: calls('AnimState', 'Show').filter(([layer]) => layer === 'HEAD').length,
    };
  });
  // eyebrella_onequip / eyebrella_onunequip (hats.lua 1291-1305); _onunequip shows HEAD again only on a player (94).
  assert.deepEqual(other, { shadows: [], heads: 1 });
  assert.deepEqual(player, {
    shadows: [
      [2.2, 1.4],
      [1.3, 0.6],
    ],
    heads: 2,
  });
});
