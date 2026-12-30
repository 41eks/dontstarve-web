import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';

import { readPrefabTable } from './prefab-table.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test('loads every prefab file, and names the prefabs an orderedPairs loop makes', { skip: !sourceRoot }, async () => {
  const { prefabs, failed } = await readPrefabTable(sourceRoot);
  assert.deepEqual(failed, []);
  // wintersfeastoven.lua lists the foods it cooks by looping over wintersfeastcookedfoods.lua with orderedPairs.
  assert.ok(prefabs.get('wintersfeastoven').dependencies.includes('berrysauce'));
  assert.equal(prefabs.get('leafpile').file, 'prefabs/leafpile.lua');
});
