import assert from 'node:assert/strict';
import { test } from 'node:test';

import { indexDeclarations } from './declarations.mjs';
import { explainText } from './explain.mjs';
import { mergeTables } from './table.mjs';

function explain(source) {
  const table = mergeTables(indexDeclarations('prefabs/example.lua', source).functions, [], {
    solver: { explain: true },
  });
  return Object.fromEntries(table.map(fn => [fn.name, fn]));
}

test('each type names the facts behind it: function, line, how and which assignment', () => {
  const fns = explain(`local function scale(n)
  n = n * 2
  return n
end
local function run()
  return scale(3)
end`);
  const amount = fns.scale.evidence.params[0];
  assert.deepEqual(
    amount.map(({ kind, type, from, via, line, version }) => [kind, type, from, via, line, version]),
    [
      ['candidate', 'number', 'run', 'call', 6, undefined],
      // `n * 2` scales a number or a vector.
      ['constraint', 'number | Vector3', 'scale', 'use', 2, undefined],
      ['candidate', 'number', 'scale', 'assign', 2, 1],
    ],
  );
  assert.deepEqual(
    fns.scale.evidence.returns[0].map(({ via, line }) => [via, line]),
    [['return', 3]],
  );
  assert.match(explainText(fns.scale), /param n: number \[static\]\n {6}value {4}number {2}← call in run line 6/);
});

test('a value a use cannot take is a conflict, with the calls that pass it', () => {
  const fns = explain(`local function entity(e) return e:HasTag("x") end
local function run() entity("a") entity(nil) end
local function guarded(v) v = v or "x" entity(v) end
local function caller() guarded("y") end`);
  assert.deepEqual(
    fns.entity.conflicts.map(({ slot, conflict, required, values, facts }) => [
      slot,
      conflict,
      required,
      values,
      facts.map(({ from, line }) => `${from}:${line}`),
    ]),
    [['param e', 'value', 'EntityScript', 'string | undefined', ['run:2', 'guarded:3']]],
  );
  // A parameter the function assigns: the use is of the assignment, not of the value on entry.
  assert.deepEqual(
    fns.guarded.conflicts.map(({ slot }) => slot),
    ['param v (assignment 1)'],
  );
});
