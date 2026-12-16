import assert from 'node:assert/strict';
import test from 'node:test';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

for (const stateDrafts of [false, true]) {
  const scaffold = source => emitPrefabScaffold(source, 'prefabs/newthing.lua', { stateDrafts });
  const mode = stateDrafts ? ' with state drafts' : '';

  test(`table.remove from a known list is pop or splice${mode}`, () => {
    const output = scaffold(
      `local function f(items, i, data)
        table.remove(items)
        table.remove(items, #items)
        table.remove(items, 1)
        table.remove(items, i)
        table.remove(items, math.random(#items))
        table.remove(items, data.index)
        table.remove(data.list, i)
        data.last = table.remove(data.list, i)
      end`,
    );
    assert.match(output, /items: unknown\[\], i: number/);
    assert.equal(output.match(/\nitems\.pop\(\);/g).length, 2);
    // TS counts from 0.
    assert.match(output, /\nitems\.splice\(0, 1\);/);
    assert.match(output, /\nitems\.splice\(i - 1, 1\);/);
    assert.match(output, /\nitems\.splice\(Math\.floor\(Math\.random\(\) \* items\.length\), 1\);/);
    assert.match(output, /\nitems\.splice\(TODO<number>\(7\) - 1, 1\);/);
    if (!stateDrafts) {
      assert.match(output, /JS draft: data\.list\.splice\(i - 1, 1\);\nTODO<void>\(8\);/);
      assert.match(output, /JS draft: data\.last = data\.list\.splice\(i - 1, 1\)\[0\];/);
    }
  });

  test(`the element that table.remove gives has the type its uses need${mode}`, () => {
    const output = scaffold(
      `local function f(items, others, i)
        local fx = table.remove(items, i)
        fx:AddTag("x")
        local any = table.remove(items)
        table.insert(others, table.remove(items, 1))
        table.insert(others, any)
        fx = table.remove(items)
        fx:Remove()
        return table.remove(items, i)
      end`,
    );
    assert.match(output, /\nlet fx = items\.splice\(i - 1, 1\)\[0\] as PrefabInstance;/);
    assert.match(output, /\nfx\.addTag\("x"\);/);
    assert.match(output, /\nlet any = items\.pop\(\);/);
    assert.match(output, /\nothers\.push\(items\.splice\(0, 1\)\[0\]\);/);
    assert.match(output, /\nothers\.push\(any\);/);
    assert.match(output, /\nfx = items\.pop\(\) as PrefabInstance;/);
    assert.match(output, /\nreturn items\.splice\(i - 1, 1\)\[0\] as \w+;/);
  });
}
