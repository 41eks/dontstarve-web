import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';

for (const stateDrafts of [false, true]) {
  const scaffold = source => emitComponentScaffold(source, 'components/bag.lua', { stateDrafts });
  const mode = stateDrafts ? ' with state drafts' : '';

  test(`a list of a component is a field of its class${mode}`, () => {
    const output = scaffold(
      `local Bag = Class(function(self, inst)
        self.list = {}
        self.queue = nil
      end)
      function Bag:Add(x, i)
        table.insert(self.list, x)
        table.remove(self.list, i)
        self.queue = {}
        self.queue = nil
        self.list = {}
        local later = function() return #self.list end
        return #self.list
      end
      function Bag:Queued()
        if self.queue ~= nil and #self.queue > 0 then
          return true
        end
      end
      return Bag`,
    );
    assert.match(output, /\ndeclare list: unknown\[\];/);
    // It is nil at times.
    assert.match(output, /\ndeclare queue\?: unknown\[\];/);
    assert.equal(output.match(/\nthis\.list = \[\];/g).length, 2);
    assert.match(output, /\nthis\.queue = undefined;/);
    assert.match(output, /\nthis\.list\.push\(x\);/);
    assert.match(output, /\nthis\.list\.splice\(i - 1, 1\);/);
    assert.equal(output.match(/\nreturn this\.list\.length;/g).length, 2);
    assert.match(output, /this\.queue !== undefined/);
    assert.match(output, /this\.queue!\.length > 0/);
  });

  test(`a field with keys, a string and a field of another object are no lists of the class${mode}`, () => {
    const output = scaffold(
      `local Bag = Class(function(self, inst)
        self.keyed = {}
        self.text = "x"
      end)
      function Bag:Count(other)
        self.keyed.name = 1
        local a = #self.keyed
        local b = #self.text
        local c = #other.list
      end
      local function count(other)
        other.items = {}
        return #other.items
      end
      return Bag`,
    );
    assert.doesNotMatch(output, /unknown\[\]/);
    assert.match(output, /\nlet a = TODO<number>\(7\);/);
    assert.match(output, /\nlet b = TODO<number>\(8\);/);
    assert.match(output, /\nlet c = TODO<number>\(9\);/);
    assert.match(output, /\nreturn TODO<number>\(13\);/);
  });
}
