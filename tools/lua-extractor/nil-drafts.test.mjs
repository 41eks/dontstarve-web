import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

for (const stateDrafts of [false, true]) {
  const mode = stateDrafts ? ' with state drafts' : '';

  test(`a number or string of a component is tested for nil, as 0 and "" are true in Lua${mode}`, () => {
    const output = emitComponentScaffold(
      `local Bag = Class(function(self, inst)
        self.count = 0
        self.label = "x"
        self.burning = false
      end)
      function Bag:Test()
        if not self.count then return 1 end
        if self.label and self.burning then return 2 end
        local n = self.count
        if not n then return 3 end
        if self.count == nil then return 4 end
      end
      return Bag`,
      'components/bag.lua',
      { stateDrafts },
    );
    assert.match(output, /!\(\n\/\/ JS draft: \(this\.count !== undefined\)\nTODO<boolean>\(7\)\n\)/);
    assert.match(output, /\/\/ JS draft: \(this\.label !== undefined\)\nTODO<boolean>\(8\) &&/);
    // A boolean has no other empty value than Lua's own.
    assert.match(output, /\/\/ JS draft: this\.burning\nTODO<boolean>\(8\)/);
    assert.match(output, /\/\/ JS draft: \(this\.count === undefined\)\nTODO<unknown>\(11\) === undefined/);
    assert.doesNotMatch(output, /JS draft: (?:this\.count|this\.label|n)\n/);
  });

  test(`a field that TS empties with null is compared with null${mode}`, () => {
    const output = emitPrefabScaffold(
      `local function f(inst, data)
        if data.item.components.inventoryitem.owner ~= nil then return 1 end
        if data.item.components.inventoryitem.owner then return 2 end
      end`,
      'prefabs/newthing.lua',
      { stateDrafts },
    );
    assert.doesNotMatch(output, /owner !== undefined/);
    assert.match(output, /TODO<unknown>\(2\) !== null/);
    // An object is true when it is there.
    assert.doesNotMatch(output, /JS draft: \([^\n]*owner !== null\)\nTODO<boolean>\(3\)/);
  });
}

test('the own field of a ported component follows its TS declaration with state drafts', () => {
  const output = emitComponentScaffold(
    `local InventoryItem = Class(function(self, inst) self.owner = nil end)
    function InventoryItem:Has() return self.owner ~= nil end
    return InventoryItem`,
    'components/inventoryitem.lua',
    { stateDrafts: true },
  );
  assert.match(output, /JS draft: return \(this\.owner !== null\);\nreturn TODO<unknown>\(2\) !== null;/);
});

test('an entity compared with null has null in the type of its hole', () => {
  const output = emitComponentScaffold(
    `local InventoryItem = Class(function(self, inst) self.owner = nil end)
    function InventoryItem:SetOwner(owner) owner:AddTag("holder") self.owner = owner end
    function InventoryItem:Has() return self.owner ~= nil end
    return InventoryItem`,
    'components/inventoryitem.lua',
    { stateDrafts: true },
  );
  assert.match(output, /return TODO<PrefabInstance \| null>\(3\) !== null;/);
});

test('a condition inside a value tests a number, and keeps the value', () => {
  const output = emitPrefabScaffold(
    `local function f(inst, n, data)
      local m = n + 1
      data.a = not n
      data.b = n and data.x or data.y
      data.c = n and data.x
      data.d = not (data.p or data.q)
      data.e = not data.p
      data.f = n or data.y
    end`,
    'prefabs/newthing.lua',
  );
  const draft = (line, code) =>
    assert.ok(output.includes(`// JS draft: ${code};\nTODO<void>(${line});`), `${line}: ${code}\n${output}`);
  draft(4, 'data.b = ((n !== undefined) ? data.x : data.y)');
  draft(5, 'data.c = ((n !== undefined) ? data.x : undefined)');
  draft(3, 'data.a = (n === undefined)');
  // `or` in a condition has no value to keep.
  draft(6, 'data.d = !(data.p || data.q)');
  draft(7, 'data.e = !data.p');
  draft(8, 'data.f = (n ?? data.y)');
});

test('an assignment that runs a property setter keeps its hole', () => {
  const source = `local function onlist(self) self.inst:AddTag("x") end
    local Bag = Class(function(self, inst)
      self.inst = inst
      self.list = {}
      self.free = {}
    end, nil, { list = onlist })
    function Bag:Clear()
      self.list = {}
      self.free = {}
      table.insert(self.list, 1)
      table.insert(self.free, 1)
    end
    return Bag`;
  const output = emitComponentScaffold(source, 'components/bag.lua');
  assert.equal(output.match(/\/\/ JS draft: this\.list = \[\];\nTODO<void>/g).length, 2);
  assert.equal(output.match(/\nthis\.free = \[\];/g).length, 2);
  // Only an assignment runs it.
  assert.match(output, /\nthis\.list\.push\(1\);/);
  const strict = emitComponentScaffold(source, 'components/bag.lua', { stateDrafts: true });
  assert.doesNotMatch(strict, /this\.list = \[\];/);
  assert.match(strict, /runs setter onlist[^\n]*\nTODO<void>\(8\);/);
});
