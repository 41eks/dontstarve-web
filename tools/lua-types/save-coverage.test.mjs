import assert from 'node:assert/strict';
import test from 'node:test';

import { countCoverage, regressions } from './save-coverage.mjs';

const scaffold = `export function onsave(inst: X, data: D): void {
  // Lua 2: data.a = 1
  data.a = 1;
  // Lua 3: data.b = inst:Get()
  // JS draft: data.b = inst.get();
  TODO<void>(3);
}

export function common_onload(inst: X, data: D): void {
  // Lua 6: inst:Use(data.c)
  TODO<void>(6);
}

export function other(inst: X): void {
  // Lua 9: inst:Remove()
  TODO<void>(9);
}
`;

test('each Lua statement of a save callback counts as code, draft or hole', () => {
  const totals = countCoverage(scaffold);
  assert.deepEqual(totals.OnSave, { functions: 1, complete: 0, statements: 2, code: 1, draft: 1, hole: 0 });
  assert.deepEqual(totals.OnLoad, { functions: 1, complete: 0, statements: 1, code: 0, draft: 0, hole: 1 });
  assert.equal(totals.OnPreLoad.functions, 0);
});

test('less code, more holes or more failed files are regressions', () => {
  const baseline = { failed: 0, totals: countCoverage(scaffold) };
  assert.deepEqual(regressions({ failed: [], totals: countCoverage(scaffold) }, baseline), []);
  const worse = countCoverage(scaffold.replace('data.a = 1;', 'TODO<void>(2);'));
  assert.deepEqual(regressions({ failed: ['x.lua: boom'], totals: worse }, baseline), [
    '1 files fail to scaffold, baseline 0',
    'OnSave: code 0 < baseline 1',
    'OnSave: holes 1 > baseline 0',
  ]);
});
