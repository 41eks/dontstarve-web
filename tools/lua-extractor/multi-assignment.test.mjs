import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';

/** The assignment drafts of a method body, in both draft modes unless `modes` says otherwise. */
const drafts = (body, stateDrafts) =>
  [
    ...emitComponentScaffold(
      `local Thing = Class(function(self, inst) end)
    function Thing:Port(a, b)
      local r, g = 1, 2
      ${body}
      return r, g
    end
    return Thing`,
      'components/thing.lua',
      { stateDrafts },
    ).matchAll(/\/\/ JS draft: (.* = .*);/g),
  ]
    .map(([, draft]) => draft)
    .filter(draft => !/^(?:let|const) /.test(draft));

for (const stateDrafts of [false, true]) {
  const mode = stateDrafts ? 'state drafts' : 'default drafts';

  test(`several targets are one destructuring, which swaps as Lua does (${mode})`, () => {
    assert.deepEqual(drafts('r, g = 0, 1', stateDrafts), ['[r, g] = [0, 1]']);
    assert.deepEqual(drafts('r, g = g, r', stateDrafts), ['[r, g] = [g, r]']);
    assert.deepEqual(drafts('self.lit, self.wet = true, false', stateDrafts), ['[this.lit, this.wet] = [true, false]']);
  });

  test(`a target without a value gets nil, but not after a call (${mode})`, () => {
    assert.deepEqual(drafts('self.lit, self.wet = true', stateDrafts), ['[this.lit, this.wet] = [true, undefined]']);
    assert.deepEqual(drafts('r, g = math.abs(r)', stateDrafts), []);
    assert.deepEqual(drafts('r, g = 0, 1, 2', stateDrafts), []);
  });

  test(`a target found through an earlier one keeps the hole (${mode})`, () => {
    assert.deepEqual(drafts('self.lit, self.lit.wet = true, false', stateDrafts), []);
  });
}

test('one value without a draft leaves the whole assignment and the names after it as holes', () => {
  assert.deepEqual(drafts('r, g = 0, mystery()\n self.wet = r', true), []);
});
