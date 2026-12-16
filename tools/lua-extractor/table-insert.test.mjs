import assert from 'node:assert/strict';
import test from 'node:test';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

for (const stateDrafts of [false, true]) {
  test(`table.insert into a known list is push${stateDrafts ? ' with state drafts' : ''}`, () => {
    const output = emitPrefabScaffold(
      `local function f(inst, x, index, data)
        inst:AddTag("x")
        local items = {}
        table.insert(items, x)
        table.insert(items, "log")
        table.insert(items, math.random() * 2)
        table.insert(items, 1, inst)
        table.insert(items, 3, inst)
        table.insert(items, index * 2, inst)
        table.insert(items, { 1, 2 })
        table.insert(inst.debris, x)
        inst.debris = {}
        table.insert(data.list, x)
        return items
      end`,
      'prefabs/newthing.lua',
      { stateDrafts },
    );
    assert.match(output, /\nlet items: unknown\[\] = \[\];/);
    assert.match(output, /\nitems\.push\(x\);/);
    assert.match(output, /\nitems\.push\("log"\);/);
    assert.match(output, /\nitems\.push\(Math\.random\(\) \* 2\);/);
    // TS counts from 0.
    assert.match(output, /\nitems\.splice\(0, 0, inst\);/);
    assert.match(output, /\nitems\.splice\(2, 0, inst\);/);
    assert.match(output, /\nitems\.splice\(index \* 2 - 1, 0, inst\);/);
    assert.match(output, /\nitems\.push\(TODO<unknown>\(10\)\);/);
    assert.match(output, /\ninst\.debris!\.push\(x\);/);
    assert.match(output, /\nreturn items;/);
    assert.equal(/JS draft: data\.list\.push\(x\);\nTODO<void>\(13\);/.test(output), !stateDrafts);
  });
}

test('a list that only table.insert fills is one, and a local table is no Lua library', () => {
  const output = emitPrefabScaffold(
    `local function f(list, x)
      table.insert(list, x)
    end
    local function g(table, list, x)
      table.insert(list, x)
    end`,
    'prefabs/newthing.lua',
  );
  assert.match(output, /function f<XTypeUnknown>\(list: unknown\[\], x: XTypeUnknown\): void/);
  assert.match(output, /\nlist\.push\(x\);/);
  assert.match(output, /JS draft: table\.insert\(list, x\);/);
});
