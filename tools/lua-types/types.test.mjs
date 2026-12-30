import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createFacts } from './facts.mjs';
import { mergeSlot, typeText as slotText } from './slots.mjs';
import {
  declaredType,
  fromSlot,
  limitDepth,
  sameType,
  tableOf,
  toSlot,
  typeDepth,
  typeOf,
  typeStatus,
  typeText,
  union,
  without,
} from './types.mjs';

/** A seeded generator, so a failure repeats. */
function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

const ATOMS = ['number', 'string', 'boolean', 'false', 'nil', 'Vector3', 'EntityScript', 'function@a.lua:3'];

/** One runtime sample: an atom, or a table with some of the fields a, b, "x y" and maybe items. */
function sample(next, depth = 0) {
  if (depth >= 2 || next() < 0.6) {
    return { count: 1, atoms: { [ATOMS[Math.floor(next() * ATOMS.length)]]: 1 } };
  }
  const fields = {};
  const present = {};
  for (const name of ['a', 'b', 'x y']) {
    if (next() < 0.5) {
      fields[name] = sample(next, depth + 1);
      present[name] = 1;
    }
  }
  const shape = { count: 1, fields, present };
  if (next() < 0.3) {
    shape.items = sample(next, depth + 1);
  }
  return { count: 1, atoms: { '{}': 1 }, shape };
}

/** Samples merged as the recorder merges them; mergeSlot changes its first argument, so each merge starts fresh. */
const merged = samples => samples.reduce((into, slot) => mergeSlot(into, structuredClone(slot)), undefined);

function samples(seed, count) {
  const next = random(seed);
  return Array.from({ length: count }, () => Array.from({ length: 1 + Math.floor(next() * 4) }, () => sample(next)));
}

test('a type set writes the text slots.mjs writes for the same samples', () => {
  for (const group of samples(7, 400)) {
    const slot = merged(group);
    assert.equal(typeText(fromSlot(slot)), slotText(slot), JSON.stringify(group));
    // And back: the samples toSlot gives have that text too.
    assert.equal(slotText(toSlot(fromSlot(slot))), slotText(slot));
  }
});

test('union is idempotent, commutative and associative, and agrees with merging the samples', () => {
  const groups = samples(11, 300);
  for (let i = 0; i + 2 < groups.length; i += 3) {
    const [a, b, c] = groups.slice(i, i + 3).map(merged);
    const [x, y, z] = [a, b, c].map(fromSlot);
    assert.ok(sameType(union(x, x), x));
    assert.ok(sameType(union(x, y), union(y, x)));
    assert.ok(sameType(union(union(x, y), z), union(x, union(y, z))));
    assert.equal(typeText(union(x, y)), slotText(merged([a, b])));
  }
  assert.equal(union(undefined, typeOf('number')).atoms[0], 'number');
});

test('a table that only some samples have a field of makes it optional, and depth is limited', () => {
  const one = tableOf({ a: typeOf('number') });
  const two = tableOf({ a: typeOf('string'), b: typeOf('boolean') });
  assert.equal(typeText(union(one, two)), '{ a: number | string; b?: boolean }');
  assert.equal(typeText(tableOf({}, typeOf('number'))), '(number)[]');
  // `t = { next = t }` grows a level each step; the limit stops it.
  let t = tableOf({});
  for (let i = 0; i < 10; i++) {
    t = limitDepth(union(t, tableOf({ next: t })), 3);
  }
  assert.ok(typeDepth(t) <= 3);
  assert.equal(typeText(limitDepth(tableOf({ next: tableOf({}) }), 1)), '{ next: table }');
  assert.equal(typeText(without(typeOf('nil', 'number'), 'nil')), 'number');
});

test('pending has no evidence; unknown is evidence without a type', () => {
  assert.equal(typeStatus(undefined), 'pending');
  assert.equal(typeStatus(typeOf('unknown', 'number')), 'unknown');
  assert.equal(typeStatus(typeOf('number')), 'known');
});

test('facts: a walk replaces its own facts, and only a net change of a slot is reported', () => {
  const facts = createFacts();
  const walk = (...types) =>
    facts.replace(
      'f',
      types.map((type, index) => ({ node: 4, target: 'g:param:0', kind: 'candidate', index, type })),
    );
  assert.deepEqual([...walk(typeOf('number'))], [['g:param:0\u0000candidate', true]]);
  // The same facts again change nothing, however often.
  for (let i = 0; i < 100; i++) {
    assert.equal(walk(typeOf('number')).size, 0);
  }
  assert.equal(facts.factsOf('f').length, 1);
  // Another producer's facts join the union; the first producer's later walk replaces only its own.
  facts.replace('h', [{ node: 9, target: 'g:param:0', kind: 'candidate', type: typeOf('string') }]);
  assert.equal(typeText(facts.slot('g:param:0')), 'number | string');
  // A changed fact that leaves the union as it was is told apart: who reads the facts of others alone needs it.
  assert.deepEqual([...walk(typeOf('number', 'string'))], [['g:param:0\u0000candidate', false]]);
  assert.equal(walk(typeOf('string')).size, 1);
  assert.equal(typeText(facts.slot('g:param:0')), 'string');
  // A guess a later walk no longer makes is gone; a slot without facts is pending again.
  facts.replace('h', []);
  walk();
  assert.equal(facts.slot('g:param:0'), undefined);
  // Constraints are kept apart from candidates.
  facts.replace('f', [{ node: 1, target: 'g:param:0', kind: 'constraint', type: typeOf('Vector3') }]);
  assert.equal(facts.slot('g:param:0'), undefined);
  assert.equal(typeText(facts.slot('g:param:0', 'constraint')), 'Vector3');
});

test('facts: adding and removing a narrower constraint both notify readers of an unchanged union', () => {
  const facts = createFacts();
  const constraint = (...atoms) => ({ node: 1, target: 'depth', kind: 'constraint', type: typeOf(...atoms) });
  facts.replace('describe', [constraint('number', 'string')]);
  const key = 'depth\u0000constraint';
  assert.deepEqual([...facts.replace('compare', [constraint('number')])], [[key, true]]);
  assert.equal(typeText(facts.slot('depth', 'constraint')), 'number | string');
  assert.equal(facts.replace('compare', [constraint('number')]).size, 0);
  assert.deepEqual([...facts.replace('compare', [])], [[key, true]]);
  assert.equal(typeText(facts.slot('depth', 'constraint')), 'number | string');
});

test('a nil beside a declared generic or list is one undefined', () => {
  const data = declaredType("EventData<'attacked'> | undefined");
  assert.deepEqual(data.atoms, ["EventData<'attacked'>", 'nil']);
  assert.equal(typeText(union(data, typeOf('nil'))), "EventData<'attacked'> | undefined");
  // The undefined of a function's result is the function's.
  assert.deepEqual(declaredType('() => number | undefined').atoms, ['() => number | undefined']);
});
