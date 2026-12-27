import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import bookHorticulture from './book-horticulture-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test('`findEntities` components answer as declared and record their calls', { skip: !sourceRoot }, async () => {
  const { profile } = bookHorticulture;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, 'book_horticulture', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => name === 'read-branches'),
  });
  const [{ operations }] = recordings;
  const calls = name => operations.filter(op => op.kind === 'call' && op.name === name);
  assert.deepEqual(
    calls('ConsumeCycles').map(op => op.args),
    [[1]],
  );
  assert.deepEqual(
    calls('DoGrow').map(op => op.args),
    [
      [2, true],
      [2, true],
    ],
  );
  // A witherable that answers IsWithered keeps its growable from being asked.
  assert.equal(calls('IsWithered').length, 1);
  assert.equal(calls('DoMagicGrowth').length, 2);
  assert.equal(operations.find(op => op.kind === 'return' && op.name === 'OnRead').args[0], true);
});
