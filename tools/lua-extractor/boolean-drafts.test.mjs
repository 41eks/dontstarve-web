import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { declaredTypes, isBooleanOrNil, isTestable, logicalTypes } from './field-types.mjs';

/** The scaffold of a component with fields of each kind; `lines` start at Lua 9. */
const scaffold = (...lines) =>
  emitComponentScaffold(
    `local Thing = Class(function(self, inst)
      self.inst = inst
      self.lit = false
      self.wet = nil
      self.count = 0
      self.other = GetOther()
    end)
    function Thing:Dry(x) self.wet = true self.count = nil end
    ${lines.join('\n')}
    return Thing`,
    'components/thing.lua',
    { stateDrafts: true },
  );
/** The drafts of a scaffold, without those of the fields it sets up. */
const drafts = output => [...output.matchAll(/\/\/ JS draft: (?!this\.\w+ = )(.*)/g)].map(([, draft]) => draft);

test('boolean fields, and a number by its nil, draft `not`, `and` and `or`', () => {
  const output = scaffold(
    'function Thing:A() return not self.lit end',
    'function Thing:B() return self.lit and not self.wet end',
    'function Thing:C() return self.wet or self.lit end',
    'function Thing:D() return not self.count end',
    'function Thing:E() return self.count and self.lit end',
    'function Thing:F() return not (self.count or self.lit) end',
    'function Thing:G() return self.lit and self.count or false end',
  );
  assert.deepEqual(drafts(output), [
    'return !this.lit;',
    'return (this.lit && !this.wet);',
    'return (this.wet || this.lit);',
    'return (this.count === undefined);',
    'return ((this.count !== undefined) ? this.lit : undefined);',
    'return !((this.count !== undefined) || this.lit);',
    'return ((this.lit ? this.count : undefined) ?? false);',
  ]);
});

test('an operand of unknown type keeps the hole', () => {
  const output = scaffold(
    'function Thing:A() return not self.other end',
    'function Thing:B() return self.other and self.lit end',
    'function Thing:C() return self.other or self.lit end',
  );
  assert.deepEqual(drafts(output), []);
});

test('a local has the types of its value, and of every other it is given', () => {
  const output = scaffold(
    `function Thing:A()
      local lit = self.lit and not self.wet
      return not lit
    end`,
    `function Thing:B()
      local found = false
      if self.lit then found = true end
      return not found
    end`,
    `function Thing:C()
      local found = false
      if self.lit then found = GetOther() end
      return not found
    end`,
    `function Thing:D()
      local count = self.count
      return not count
    end`,
  );
  const found = drafts(output);
  assert.ok(found.includes('return !lit;'), found.join('\n'));
  assert.equal(found.filter(draft => draft === 'return !found;').length, 1);
  assert.ok(found.includes('return (count === undefined);'));
});

test('a presence test of a length does not need its unit', () => {
  const output = emitComponentScaffold(
    `local Thing = Class(function(self, inst) self.inst = inst end)
    function Thing:A(target)
      local distance = self.inst:GetDistanceSqToInst(target)
      return distance ~= nil
    end
    return Thing`,
    'components/thing.lua',
    { stateDrafts: true },
  );
  // The distance is a number, so the test is code rather than a draft, and has no Units note.
  assert.match(output, /\nreturn distance !== undefined;\n/);
  assert.doesNotMatch(output, /Units:/);
});

test('the types of `and` and `or` are those of the operand they keep', () => {
  assert.deepEqual(logicalTypes('and', ['number', 'undefined'], ['string']), ['undefined', 'string']);
  assert.deepEqual(logicalTypes('and', ['boolean'], ['boolean']), ['boolean']);
  assert.deepEqual(logicalTypes('or', ['number', 'undefined'], ['number']), ['number']);
  assert.deepEqual(logicalTypes('or', ['Owner', 'null'], ['undefined']), ['Owner', 'undefined']);
  assert.equal(logicalTypes('or', undefined, ['number']), undefined);
  assert.ok(isBooleanOrNil(['true', 'undefined']) && !isBooleanOrNil(['number']) && !isBooleanOrNil(undefined));
  assert.ok(isTestable(['Target', 'undefined']) && !isTestable(['T']) && !isTestable(["Foo['bar']"]));
});

test('a parameter keeps the hole when its declared alias does not show what it holds', () => {
  // TS declares IsEnabled(setname?: EquipmentSetName), a `typeof` alias.
  const output = emitComponentScaffold(
    `local SetBonus = Class(function(self, inst) self.inst = inst end)
    function SetBonus:IsEnabled(setname)
      return not setname
    end
    return SetBonus`,
    'components/setbonus.lua',
    { stateDrafts: true },
  );
  assert.deepEqual(drafts(output), []);
  assert.deepEqual(declaredTypes('SetBonus', 'EquipmentSetName | nil'), { typeSource: 'ts', types: undefined });
  assert.deepEqual(declaredTypes('SetBonus', 'string | nil').types, ['string', 'undefined']);
});
