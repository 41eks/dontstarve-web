import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold, isPrefabScaffold } from './prefab-scaffold.mjs';

test('scaffolds a whole prefab file: local, nested, table and guarded functions, with the rest as notes', () => {
  const source = [
    'local assets = { Asset("ANIM", "anim/thing.zip") }', // 1
    'local fns = {}', // 2
    'local function onsave(inst, data)', // 3
    '    data.on = inst.on or nil',
    'end',
    'fns.Toggle = function(inst)', // 6
    '    inst.on = not inst.on',
    'end',
    'function fns:Describe() return "thing" end', // 9
    'local DebugFn = BRANCH == "dev" and function(inst) end or nil', // 10
    'local function MakeThing(name, data)', // 11
    '    local function fn()', // 12
    '        local inst = CreateEntity()',
    '        inst:AddTag(name)',
    '        if data.hot then',
    '            local function onburnt(inst) inst:Remove() end', // 16
    '        end',
    '        inst.OnSave = onsave',
    '        return inst',
    '    end',
    '    return Prefab(name, fn, assets)',
    'end',
    'local function fn() end', // 23
    'return MakeThing("thing", {})', // 24
  ].join('\n');
  const output = emitPrefabScaffold(source, 'prefabs/thing.lua');

  assert.match(output, /^\/\/ Scaffold from prefabs\/thing\.lua\./);
  assert.match(
    output,
    /\/\/ Module-level Lua to port by hand:\n\/\/ Lua 1: local assets = .*\n\/\/ Lua 2: local fns = \{\}\n\/\/ Lua 24: return MakeThing/,
  );
  assert.match(
    output,
    /\/\*\* Lua 3-5: `local function onsave`\. \*\/\nexport function onsave<InstTypeUnknown, DataTypeUnknown>\(inst: InstTypeUnknown, data: DataTypeUnknown\): void \{/,
  );
  assert.match(
    output,
    /\/\*\* Lua 6-8: `fns\.Toggle`\. \*\/\nexport function fns_Toggle<InstTypeUnknown>\(inst: InstTypeUnknown\): void \{/,
  );
  assert.match(
    output,
    /\/\*\* Lua 9: `fns:Describe`\. \*\/\nexport function fns_Describe\(self: unknown\): unknown \{/,
  );
  assert.match(
    output,
    /`DebugFn`\. Defined only when `BRANCH == "dev"`; otherwise nil\. \*\/\nexport function DebugFn<InstTypeUnknown>\(inst: InstTypeUnknown\)/,
  );
  // A nested function moves out with a note in its place, inside an `if` too; a later top-level `fn` keeps its name.
  assert.match(
    output,
    /\/\/ Lua 12-20: local function fn is scaffolded as the module function fn_L12C5 below; it closes over the enclosing function's locals\./,
  );
  assert.match(output, /\/\/ Lua 16: local function onburnt is scaffolded as the module function onburnt below;/);
  assert.match(
    output,
    /\/\*\* Lua 12-20: `local function fn`\. Declared inside another function: it closes over that function's locals\. \*\/\nexport function fn_L12C5\(\): unknown \{\n\/\/ Lua 13: local inst = CreateEntity\(\)\n\/\/ JS draft: let inst = CreateEntity\(\);\nTODO<void>\(13\);/,
  );
  assert.match(output, /\/\*\* Lua 23: `local function fn`\. \*\/\nexport function fn\(\): void \{/);
  assert.ok(isPrefabScaffold('prefabs/thing.lua'));
  assert.ok(!isPrefabScaffold('prefabs/thing.lua#fn'));
  assert.ok(!isPrefabScaffold('components/thing.lua'));
});
