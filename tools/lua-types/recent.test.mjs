import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recent } from './recent.mjs';

test('the values asked for last are kept, and an older one is built again', () => {
  const built = [];
  const get = recent(2, key => {
    built.push(key);
    return key.toUpperCase();
  });
  assert.deepEqual(['a', 'b', 'a', 'c', 'a', 'b'].map(get), ['A', 'B', 'A', 'C', 'A', 'B']);
  assert.deepEqual(built, ['a', 'b', 'c', 'b']);
});
