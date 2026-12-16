import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';

for (const stateDrafts of [false, true]) {
  const scaffold = source => emitComponentScaffold(source, 'components/bag.lua', { stateDrafts });
  const mode = stateDrafts ? ' with state drafts' : '';

  test(`the self of a local function is the class of the file${mode}`, () => {
    const output = scaffold(
      `local function onlist(self, list) self:Refresh(1) end
      local function Reset(inst, self)
        self.list = {}
        table.insert(self.list, inst)
        local later = function() return #self.list end
        local other = function(self) return #self.list end
        local n = self:Count()
        return #self.list
      end
      local Bag = Class(function(self, inst)
        self.list = {}
      end, nil, { list = onlist })
      function Bag:Refresh(n) end
      function Bag:Count() return #self.list end
      return Bag`,
    );
    assert.match(output, /function onlist\w*<\w+>\(self: Bag, list: \w+\): void/);
    assert.match(output, /\nself\.Refresh\(1\);/);
    assert.match(output, /function Reset<\w+>\(inst: \w+, self: Bag\): number/);
    // onlist runs after this one, which the port has to do too.
    assert.doesNotMatch(output, /\nself\.list = \[\];/);
    assert.equal(output.includes('// JS draft: self.list = [];\nTODO<void>(3);'), !stateDrafts);
    assert.match(output, /\nself\.list\.push\(inst\);/);
    assert.match(output, /const later = \(\): number => \{\n(?:\/\/.*\n)+return self\.list\.length;/);
    // Its own parameter hides the instance.
    assert.match(output, /const other = \(self: unknown\): number => \{[^}]*\nreturn TODO<number>\(6\);/);
    assert.match(output, /\nlet n = TODO<number>\(7\);/);
    assert.match(output, /\nreturn self\.list\.length;\n\}/);
    assert.match(output, /\ndeclare list: unknown\[\];/);
  });

  test(`a file with two classes goes by the uses of the function${mode}`, () => {
    const output = scaffold(
      `local function online(self) end
      local function shared(self) end
      local function unused(self) end
      local function called(self) end
      local function method(self) end
      local Line = Class(function(self) shared(self) end, nil, { x = online })
      local Bag = Class(function(self, inst) shared(self) end)
      function Bag:Go() called(self) end
      Bag.Method = method
      return Bag`,
    );
    assert.match(output, /function online\(self: Line\)/);
    assert.match(output, /function shared\(self: unknown\)/);
    assert.match(output, /function unused\(self: unknown\)/);
    assert.match(output, /function called\(self: Bag\)/);
    assert.match(output, /function method\(self: Bag\)/);
    assert.match(output, /\nMethod\(\): void \{\nmethod\(this\);/);
  });

  test(`a method that listens to an event keeps its instance${mode}`, () => {
    const output = scaffold(
      `local Bag = Class(function(self, inst)
        self.list = {}
        local function OnEvent(src, data)
          self:Refresh()
          table.insert(self.list, src)
          local later = function() self:Refresh() end
        end
        inst:ListenForEvent("ms_event", OnEvent, TheWorld)
        inst:ListenForEvent("attacked", OnEvent)
      end)
      function Bag:Refresh() end
      return Bag`,
    );
    assert.doesNotMatch(output, /object Object/);
    assert.equal(output.match(/\nthis\.Refresh\(\);/g).length, 2);
    assert.match(output, /\nthis\.list\.push\(src\);/);
  });
}
