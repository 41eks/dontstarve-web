import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const scaffold = (source, stateDrafts) => emitPrefabScaffold(source, 'prefabs/newthing.lua', { stateDrafts });

for (const stateDrafts of [false, true]) {
  test(`#list of a known list is its length${stateDrafts ? ' with state drafts' : ''}`, () => {
    const output = scaffold(
      `local function f(inst, list, maybe)
        local items = {}
        if #items == 0 or #list > 2 then
          items = {}
        end
        local delta = TWOPI / #inst.debris
        for i = 1, #inst.debris do
          inst:AddTag("x")
        end
        inst.debris = {}
        inst.components.health:SetMaxHealth(100)
        if maybe ~= nil and #maybe > 0 then
          inst.debris = nil
        end
        return #list
      end`,
      stateDrafts,
    );
    assert.match(
      output,
      /function f\(inst: PrefabInstance & \{ debris\?: unknown\[\] \}, list: unknown\[\], maybe: unknown\[\] \| undefined\): number/,
    );
    assert.match(output, /\nlet items: unknown\[\] = \[\];/);
    assert.match(output, /items\.length === 0/);
    assert.match(output, /list\.length > 2/);
    assert.match(output, /\nitems = \[\];/);
    assert.match(output, /\nlet delta = PI2 \/ inst\.debris!\.length;/);
    assert.match(output, /\nfor \(let i = 1, last = inst\.debris!\.length; i <= last; i\+\+\) \{/);
    assert.match(output, /\ninst\.debris = \[\];/);
    assert.match(output, /\ninst\.components\.health!\.SetMaxHealth\(100\);/);
    assert.match(output, /maybe\.length > 0/);
    assert.match(output, /\ninst\.debris = undefined;/);
    assert.match(output, /\nreturn list\.length;/);
  });
}

test('a callback takes an entity with its list fields', () => {
  const output = scaffold(`local function OnHit(inst)
      return #inst.debris
    end
    local function fn()
      local inst = CreateEntity()
      inst.debris = {}
      inst:ListenForEvent("attacked", OnHit)
      return inst
    end
    return Prefab("newthing", fn)`);
  assert.match(output, /function OnHit\(inst: PrefabInstance & \{ debris\?: unknown\[\] \}\): number/);
  assert.match(output, /\nreturn inst\.debris!\.length;/);
});

test('a length that is not of a known list is a draft, and the index of a last element counts from 0', () => {
  const output = scaffold(`local function f(inst, data, word, anim)
      local a = #data.names
      local last = data.names[#data.names]
      local before = data.names[#data.names - 1]
      data.names[#data.names + 1] = last
      local b = #inst.label
      inst.label = "x"
      if word.."s" == "As" and #word > 1 then
        inst:Remove()
      end
      if type(anim) == "table" then
        local c = #anim
      end
    end`);
  assert.match(output, /JS draft: let a = data\.names\.length;\nlet a = TODO<number>\(2\);/);
  assert.match(output, /JS draft: let last = data\.names\[data\.names\.length - 1\];/);
  assert.match(output, /JS draft: let before = data\.names\[data\.names\.length - 2\];/);
  assert.match(output, /JS draft: data\.names\[data\.names\.length\] = last;/);
  assert.match(output, /\nword\.length > 1\n/);
  // A field that holds a string, a string and a value that may be one are no lists.
  assert.match(output, /\nlet b = TODO<number>\(6\);/);
  assert.match(output, /word: string/);
  assert.doesNotMatch(output, /unknown\[\]/);
});

test('a field of a component is a draft', () => {
  const output = emitComponentScaffold(
    `local Bag = Class(function(self, inst) self.list = {} end)
    function Bag:Count() return #self.list end
    return Bag`,
    'components/bag.lua',
  );
  assert.match(output, /JS draft: return this\.list\.length;\nreturn TODO<number>\(2\);/);
});
