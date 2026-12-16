import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const scaffold = (body, { before = '', id = 'newthing', luaRoot } = {}) =>
  emitPrefabScaffold(
    `local function OnSave(inst, data) end
    local function SetSize(inst, size) return size < 2 end
    ${before}
    local function fn()
      local inst = CreateEntity()
      inst:AddComponent("health")
      ${body}
      return inst
    end
    return Prefab("${id}", fn)`,
    'prefabs/newthing.lua',
    { luaRoot },
  );
const code = (...args) => scaffold(...args).replace(/^\s*\/\/.*\n/gm, '');

test('a field that only holds functions is declared, assigned and read', () => {
  const output = code(
    `inst._onremove = function(source) inst:AddTag("gone") end
    inst.SetSize = SetSize
    inst:ListenForEvent("onremove", inst._onremove, inst.target)`,
    { before: 'local function stop(inst) if inst._onremove ~= nil then inst._onremove = nil end end' },
  );
  assert.match(
    output,
    /interface NewthingInstance [^]*\n_onremove\?\(source: unknown\): void;\nSetSize\?\(.*size: number\): unknown;\n\}/,
  );
  assert.match(output, /const _onremove = [^]*?\n\};\ninst\._onremove = _onremove;/);
  assert.match(output, /\ninst\.SetSize = SetSize;/);
  assert.match(output, /\ninst\.ListenForEvent\("onremove", inst\._onremove!, TODO<PrefabInstance>\(\d+\)\);/);
});

test('a slot of PrefabInstance takes a function with the parameters it passes', () => {
  assert.match(code('inst.OnSave = OnSave'), /\ninst\.OnSave = OnSave;/);
  // OnEntitySleep passes the entity only.
  assert.doesNotMatch(code('inst.OnEntitySleep = OnSave'), /inst\.OnEntitySleep =/);
});

test('a field that a TS type cannot declare stays a hole', () => {
  // Another value, a member of PrefabInstance, and a prefab whose TS class declares its own fields.
  assert.doesNotMatch(code('inst.SetSize = SetSize inst.SetSize = Other()'), /SetSize\?|inst\.SetSize =/);
  assert.doesNotMatch(code('inst.CanMouseThrough = OnSave'), /CanMouseThrough/);
  assert.doesNotMatch(code('inst.SetSize = SetSize', { id: 'pigman' }), /inst\.SetSize =/);
});

test('a note names the Lua files that read a field which no TS code reads', () => {
  const luaRoot = mkdtempSync(join(tmpdir(), 'lua-fields-'));
  ['components', 'stategraphs', 'brains', 'behaviours', 'widgets', 'screens'].forEach(name =>
    mkdirSync(join(luaRoot, name)),
  );
  writeFileSync(join(luaRoot, 'entityscript.lua'), 'function E:Name() return self.nosuchnamefn(self) end');
  const output = scaffold('inst.nosuchnamefn = SetSize inst.SetSize = SetSize', { luaRoot });
  assert.match(
    output,
    /API map: entityscript\.lua reads inst\.nosuchnamefn\. No TS code does yet\.\ninst\.nosuchnamefn = SetSize;/,
  );
  assert.doesNotMatch(output, /reads inst\.SetSize/);
});
