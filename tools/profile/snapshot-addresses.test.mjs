import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const directory = new URL('./snapshots/', import.meta.url);

test('no snapshot holds the address of a Lua value, which each run changes', () => {
  const found = readdirSync(directory).filter(
    file =>
      file.endsWith('.json') &&
      /(?:table|function|userdata|thread): 0x[0-9a-f]+/.test(readFileSync(new URL(file, directory), 'utf8')),
  );
  assert.deepEqual(found, []);
});
