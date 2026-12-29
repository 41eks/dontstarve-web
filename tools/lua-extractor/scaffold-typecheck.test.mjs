import assert from 'node:assert/strict';
import test from 'node:test';

import { annotateScaffold, scaffoldDrafts, typecheckReport, typecheckScaffold } from './scaffold-typecheck.mjs';

const HOLE = `function TODO<T>(line: number): T {
  throw new Error('Fill components/example.lua:' + line);
}
`;

/** The code each draft would replace. */
const replaced = text =>
  scaffoldDrafts(text).map(({ targets }) => targets.map(({ start, end }) => text.slice(start, end)));

test('a draft replaces its statement, comparison, operand or loop opening', () => {
  const text = `${HOLE}
function example(a: any, k: number): void {
  // Lua 1: a:Go()
  // JS draft: a.Go();
  TODO<void>(1);
  if (
    // JS draft: (a.x !== undefined)
    TODO<unknown>(2) !== undefined &&
    // JS draft: (a.y === undefined)
    (TODO<unknown>(3) === undefined || !(// JS draft: a.z
    TODO<boolean>(4)))
  ) {
    // JS draft: for (let v of a.list) {
    for (let v of TODO<Iterable<string>>(5)) {
      void [v];
    }
  }
  // JS draft: return a.w;
  return TODO<void>(6);
}
`;
  assert.deepEqual(replaced(text), [
    ['TODO<void>(1);'],
    ['TODO<unknown>(2) !== undefined'],
    ['TODO<unknown>(3) === undefined'],
    ['TODO<boolean>(4)'],
    ['for (let v of TODO<Iterable<string>>(5)) {'],
    ['return TODO<void>(6);'],
  ]);
});

test('a draft of one operand may be of either hole, and a note per operand goes in order', () => {
  const comparison = notes => `${HOLE}
export const example = () =>
  ${notes.map(note => `// JS draft: ${note}\n  `).join('')}TODO<number>(1) >= TODO<number>(2);
`;
  assert.deepEqual(replaced(comparison(['LIMIT'])), [['TODO<number>(1)', 'TODO<number>(2)']]);
  assert.deepEqual(replaced(comparison(['a.x', 'LIMIT'])), [['TODO<number>(1)'], ['TODO<number>(2)']]);
});

test('drafts in a commented-out function are left alone', () => {
  assert.deepEqual(
    scaffoldDrafts(`${HOLE}\n// function example(): void {\n//   // JS draft: a();\n//   TODO(1);\n// }\n`),
    [],
  );
});

test('checks each draft with what the port declares, and reports the wrong ones', () => {
  const text = `import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { Vector3 } from 'three';

${HOLE}
export class Example {
  readonly inst: PrefabInstance;
  constructor(inst: PrefabInstance) {
    this.inst = inst;
  }

  Stop(reason: string): void {
    void [reason];
  }

  SetKind<KindTypeUnknown>(_kind: KindTypeUnknown): void {
    void [_kind];
    // JS draft: this.kind = kind;
    TODO<void>(1);
    // JS draft: const at: Vector3 = new Vector3(0, 0, 0);
    TODO<void>(2);
    // JS draft: at.set(dstUnitsToWorld(1), 0, LIMIT);
    TODO<void>(3);
    // JS draft: this.Stop();
    TODO<void>(4);
    // JS draft: this.inst._task = undefined;
    TODO<void>(5);
    // JS draft: this.inst.NoSuchMethod();
    TODO<void>(6);
    // JS draft: const kind = this.inst.components.finiteuses!.Use(1);
    TODO<void>(7);
  }
}
`;
  const result = typecheckScaffold(text, 'components/example.lua');
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.drafts.map(({ status, errors }) => [status, ...new Set(errors.map(({ code }) => code))]),
    // Too few arguments; no such method; the parameter `kind` declared again.
    [['ok'], ['ok'], ['ok'], ['error', 2554], ['ok'], ['error', 2339], ['error', 2300]],
  );
  assert.deepEqual([...result.imports.keys()], ['dstUnitsToWorld']);
  assert.deepEqual(result.undeclared, ['LIMIT']);
  assert.deepEqual(result.fields.sort(), ['Example.kind', 'PrefabInstance._task']);
  assert.deepEqual([result.holes, result.left], [7, 3]);

  const report = typecheckReport(result);
  assert.equal(report.ok, false);
  assert.match(report.text, /^Scaffold: 0 type errors, 7 TODO\nJS drafts: 4 of 7 type-check, leaving 3 TODO\n/);
  assert.match(report.text, /this\.Stop\(\);\n {4}TS2554 /);
});

test('notes the errors of a draft below it and moves the lines of the report', () => {
  const text = [
    '// JS draft: a();',
    'TODO<void>(1);',
    'if (',
    '  (// JS draft: b.c',
    '  TODO<boolean>(2))',
    ') {',
    '}',
  ].join('\n');
  const error = { code: 2554, message: 'Expected 1 arguments, but got 0.' };
  const { text: noted, result } = annotateScaffold(text, {
    errors: [{ code: 2322, line: 6, message: 'x' }],
    drafts: [
      { line: 1, code: 'a();', status: 'error', errors: [error, error] },
      { line: 4, code: 'b.c', status: 'error', errors: [error] },
    ],
  });
  const note = '// Type error: TS2554 Expected 1 arguments, but got 0.';
  assert.deepEqual(noted.split('\n'), [
    '// JS draft: a();',
    note,
    'TODO<void>(1);',
    'if (',
    '  (// JS draft: b.c',
    `  ${note}`,
    '  TODO<boolean>(2))',
    ') {',
    '}',
  ]);
  assert.deepEqual([result.errors[0].line, ...result.drafts.map(({ line }) => line)], [8, 1, 5]);
});

test('reads a component by its class where the entity has a narrower type', () => {
  const text = `import type { PrefabInstance } from './prefabInstance';

${HOLE}
export function example(staff: PrefabInstance): void {
  // JS draft: staff.components.finiteuses!.Use(1);
  TODO<void>(1);
  // JS draft: staff.components.finiteuses!.Usee(1);
  TODO<void>(2);
}
`;
  const { drafts, components } = typecheckScaffold(text, 'prefabs/example.lua');
  assert.deepEqual(
    drafts.map(({ status }) => status),
    ['ok', 'error'],
  );
  assert.deepEqual(components, ['finiteuses: FiniteUses']);
});

test('reports the errors of the scaffold itself by its lines', () => {
  const { errors, drafts } = typecheckScaffold(`${HOLE}\nexport const example: string = 1;\n`, 'brains/example.lua');
  assert.deepEqual(
    errors.map(({ code, line }) => [code, line]),
    [[2322, 5]],
  );
  assert.equal(typecheckReport({ ...typecheckScaffold(HOLE, 'brains/example.lua'), errors, drafts }).ok, false);
});

test('a draft may call a parameter known only to be a function, or pass it on', () => {
  const text = `${HOLE}
function take(fn: (value: number) => void): void {
  fn(1);
}
export function example(fn: ((...args: never[]) => unknown) | undefined): void {
  if (fn !== undefined) {
    // JS draft: fn(1);
    TODO<void>(2);
  }
  // JS draft: take(fn);
  TODO<void>(3);
}
`;
  const { drafts } = typecheckScaffold(text, 'components/example.lua');
  assert.deepEqual(
    drafts.map(({ errors }) => errors),
    [[], []],
  );
});
