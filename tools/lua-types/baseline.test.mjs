import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { compareBaselines, scaffoldReturns } from './baseline.mjs';

function baseline(root, name, { types, scaffold }) {
  const dir = join(root, name);
  mkdirSync(join(dir, 'types'), { recursive: true });
  mkdirSync(join(dir, 'scaffolds'), { recursive: true });
  writeFileSync(join(dir, 'types', 'a.lua.json'), JSON.stringify(types));
  writeFileSync(join(dir, 'scaffolds', 'a.lua'), scaffold);
  return dir;
}

test('a comparison lists each slot and scaffold return whose type changed, by kind', t => {
  const root = mkdtempSync(join(tmpdir(), 'baseline-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fn = (param, returned) => ({
    id: 'a.lua:1:0',
    name: 'f',
    params: [['x', param, 'static']],
    returns: [[returned, 'static']],
    locals: { y: ['number', 'static'] },
  });
  const base = baseline(root, 'base', {
    types: [fn('unknown', 'number')],
    scaffold: 'export type FTypeUnknown = unknown;\nexport function f(): FTypeUnknown {\n}\n',
  });
  const next = baseline(root, 'next', {
    types: [fn('Vector3', 'number')],
    scaffold: 'export function f(): number {\n}\n',
  });
  assert.deepEqual(compareBaselines(base, next), [
    { kind: 'unknown → known', where: 'a.lua.json', name: 'f param x', before: 'unknown', after: 'Vector3' },
    {
      kind: 'scaffold open → known',
      where: 'a.lua',
      name: 'f',
      before: 'FTypeUnknown = unknown',
      after: 'number',
    },
  ]);
  assert.deepEqual(compareBaselines(base, base), []);
});

test('scaffold returns are read from module functions, class members, closures and signatures', () => {
  const { found, open } = scaffoldReturns(
    [
      'export type GoTypeUnknown = unknown;',
      'export function go(inst: PrefabInstance): GoTypeUnknown {',
      '  IsDone(): boolean {',
      '  const callback_L3C1 = (): number => {',
      'type LuaSignature = (inst: unknown) => string;',
    ].join('\n'),
  );
  assert.deepEqual(
    [...found],
    [
      ['go', 'GoTypeUnknown'],
      ['IsDone', 'boolean'],
      ['callback_L3C1', 'number'],
      ['LuaSignature', 'string'],
    ],
  );
  assert.equal(open.get('GoTypeUnknown'), 'unknown');
});
