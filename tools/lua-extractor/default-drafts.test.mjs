import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { mayAccept, needsUndefined } from './field-types.mjs';

/** The drafts of a scaffold, without those of the fields it sets up. */
const drafts = output => [...output.matchAll(/\/\/ JS draft: (?!this\.\w+ = )(.*)/g)].map(([, draft]) => draft);
/** The drafts of `return <expression>` in a component with fields of each kind. */
const returned = (...expressions) =>
  drafts(
    emitComponentScaffold(
      `local Thing = Class(function(self, inst)
        self.inst = inst
        self.lit = false
        self.count = 0
        self.name = "a"
        self.flag = 1
        self.other = GetOther()
      end)
      function Thing:Set() self.count = nil self.flag = false end
      ${expressions.map((value, i) => `function Thing:F${i}() return ${value} end`).join('\n')}
      return Thing`,
      'components/thing.lua',
      { stateDrafts: true },
    ),
  ).map(draft => draft.replace(/^return (.*);$/, '$1'));

test('a default replaces nil and false, not 0 or ""', () => {
  assert.deepEqual(
    returned('self.count or 5', 'self.name or "b"', 'self.lit or self.count', 'self.flag or 5', 'self.count or nil'),
    [
      '(this.count ?? 5)',
      '(this.name ?? "b")',
      '(this.lit || this.count)',
      // A number that may also be false.
      '((this.flag !== undefined && this.flag !== false) ? this.flag : 5)',
      '(this.count ?? undefined)',
    ],
  );
});

test('a value that may be false or is unknown keeps the hole', () => {
  assert.deepEqual(
    returned(
      'self.other or self.lit',
      'self.lit and self.other or self.lit',
      'self.lit and self.flag or 5',
      'self.other and 1 or 5',
    ),
    [],
  );
});

test('`cond and value or default` is a ternary, and a nil value gives the default', () => {
  assert.deepEqual(returned('self.lit and "x" or "y"', 'self.lit and self.count or 5', 'self.count and "x" or nil'), [
    '(this.lit ? "x" : "y")',
    '((this.lit ? this.count : undefined) ?? 5)',
    '((this.count !== undefined) ? "x" : undefined)',
  ]);
});

for (const stateDrafts of [false, true]) {
  test(`a chain of guarded values reaches its default${stateDrafts ? ' with state drafts' : ''}`, () => {
    const output = emitPrefabScaffold(
      `local function f(inst)
        return inst:HasTag("a") and "A" or inst:HasTag("b") and "B" or inst:HasTag("c") and "C" or "D"
      end`,
      'prefabs/newthing.lua',
      { stateDrafts },
    );
    // A false `inst.hasTag("b") && "B"` would stay before `??`.
    assert.deepEqual(drafts(output), [
      'return (inst.hasTag("a") ? "A" : (inst.hasTag("b") ? "B" : (inst.hasTag("c") ? "C" : "D")));',
    ]);
  });
}

test('a guarded value inside another gives the outer default', () => {
  const output = emitPrefabScaffold(
    `local function f(inst, data)
      return data and (inst:HasTag("a") and 3 or inst:HasTag("b") and 2) or 0
    end`,
    'prefabs/newthing.lua',
  );
  assert.deepEqual(drafts(output), [
    'return ((data ? (inst.hasTag("a") ? 3 : (inst.hasTag("b") ? 2 : undefined)) : undefined) ?? 0);',
  ]);
});

test('an argument that the TS parameter cannot take keeps the hole', () => {
  const output = emitPrefabScaffold(
    `local function GetChild(inst) return "bat" end
    local function f(inst)
      inst.components.weapon:SetDamage(GetChild)
      inst.components.weapon:SetDamage(5)
      inst.components.named:SetName(nil)
    end`,
    'prefabs/newthing.lua',
    { stateDrafts: true },
  );
  assert.match(output, /weapon!?\.SetDamage\(5\);/);
  assert.doesNotMatch(output, /!\.SetDamage\(GetChild\)|SetName\(undefined\)/);
});

test('only types that cannot fit are refused', () => {
  assert.equal(mayAccept(['string'], ['function']), false);
  assert.equal(mayAccept(['string'], ['undefined']), false);
  assert.equal(mayAccept(['number'], ['number', 'undefined']), true);
  assert.equal(mayAccept(['Name'], ['string']), true);
  assert.equal(mayAccept(['string'], ['Owner']), true);
  assert.equal(mayAccept(undefined, ['string']), true);
  assert.equal(needsUndefined(['Target', 'undefined'], ['Owner', 'null']), true);
  assert.equal(needsUndefined(['Target', 'null'], ['Owner', 'null']), false);
});

test('a default in another unit keeps the hole', () => {
  const output = emitPrefabScaffold(
    `local function f(inst, target)
      local far = target and inst:GetDistanceSqToInst(target) or 64
      local near = target and inst:GetDistanceSqToInst(target) or 0
    end`,
    'prefabs/newthing.lua',
    { stateDrafts: true },
  );
  assert.ok(!drafts(output).some(draft => draft.includes('far')), output);
});

test('the result of a local function that returns a number has a default', () => {
  const output = emitPrefabScaffold(
    `local function count(n) return n + 1 end
    local function f(inst, n)
      local total = count(n) or 5
      local roll = math.random() or 5
      return total + roll
    end`,
    'prefabs/newthing.lua',
    { stateDrafts: true },
  );
  assert.ok(drafts(output).includes('const roll = (Math.random() ?? 5);'), output);
});
