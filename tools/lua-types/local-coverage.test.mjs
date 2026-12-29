import assert from 'node:assert/strict';
import test from 'node:test';

import { countLocals, regressions } from './local-coverage.mjs';

const lua = `local assets = {}
local function fn(inst, data)
  local x, y = inst:Where()
  local name = data.name
  local late
  local fx = SpawnPrefab("collapse_big")
  local lost = data.lost
  local onhit = data.hit and function() end or nil
end`;
const scaffold = `// Lua 1: local assets = {}

export function fn(inst: X, data: D): void {
  // Lua 8: local onhit is scaffolded as the method onhit below.
  // Lua 3: local x, y = inst:Where()
  let [x, y] = TODO<[number, unknown]>(3);
  // Lua 4: local name = data.name
  // JS draft: data.name
  let name = TODO<unknown>(4);
  // Lua 5: local late
  let late: number | undefined;
  // Lua 6: local fx = SpawnPrefab("collapse_big")
  inst.fx.collapse('big');
  // Lua 7: local lost = data.lost
  TODO<void>(7);
}
`;

test('each name of a local counts as declared and as unknown by its right-hand side', () => {
  assert.deepEqual(countLocals(lua, scaffold), {
    'method call': { names: 2, declared: 2, unknown: 1 },
    field: { names: 2, declared: 1, unknown: 1 },
    nil: { names: 1, declared: 1, unknown: 0 },
    call: { names: 1, declared: 1, unknown: 0 },
  });
});

test('fewer typed, fewer declared or more failed files are regressions', () => {
  const baseline = { failed: 0, folders: { prefabs: { names: 6, declared: 5, unknown: 2 } } };
  assert.deepEqual(regressions({ failed: [], folders: baseline.folders }, baseline), []);
  const worse = { failed: ['x.lua: boom'], folders: { prefabs: { names: 6, declared: 4, unknown: 3 } } };
  assert.deepEqual(regressions(worse, baseline), [
    '1 files fail to scaffold, baseline 0',
    'prefabs: typed 1 < baseline 3',
    'prefabs: declared 4 < baseline 5',
  ]);
  // One more declared, though only as unknown, is no loss.
  const more = { failed: [], folders: { prefabs: { names: 6, declared: 6, unknown: 3 } } };
  assert.deepEqual(regressions(more, baseline), []);
  assert.equal(regressions({ failed: [], folders: {} }, baseline).length, 2);
});
