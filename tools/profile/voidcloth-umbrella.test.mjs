import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import umbrella from './voidcloth-umbrella-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'GetParent answers the inst SetParent was given, and an original equippable mirrors its slot',
  { skip: !sourceRoot },
  async () => {
    const { prefab, profile } = umbrella;
    const names = new Set(['master', 'fx-client']);
    const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, {
      ...profile,
      scenarios: profile.scenarios
        .filter(({ name }) => names.has(name))
        .map(scenario => ({ ...scenario, skins: false })),
    });
    const [master, client] = snapshot.recordings.map(({ operations }) => operations);
    assert.deepEqual(
      master.filter(({ target }) => target === 'replica.equippable').map(({ name, args }) => [name, ...args]),
      [['SetEquipSlot', 'hands']],
    );
    // FxOnEntityReplicated (467-477) runs twice: without a parent it does nothing, with one it hangs its local fx there.
    const parents = client
      .filter(({ name }) => name === 'SetParent')
      .map(({ entity, args }) => [entity, args[0].entity]);
    assert.deepEqual(parents, [
      [1, 2],
      [3, 2],
    ]);
  },
);
