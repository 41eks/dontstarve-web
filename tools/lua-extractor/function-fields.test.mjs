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
    /interface NewthingInstance [^]*\n_onremove\?\(source: unknown\): void;\nSetSize\?\(.*size: number\): boolean;\ntarget\?: PrefabInstance;\n\}/,
  );
  assert.match(output, /const _onremove = [^]*?\n\};\ninst\._onremove = _onremove;/);
  assert.match(output, /\ninst\.SetSize = SetSize;/);
  assert.match(output, /\ninst\.ListenForEvent\("onremove", inst\._onremove!, inst\.target!\);/);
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

test("an unported prefab's value fields are declared from the type table, required where its construction sets them", () => {
  const lua = `local function onsave(inst, data)
  data.level = inst.level
  if inst.level == 0 then
    inst.level = 2
  end
  inst.target = nil
  inst.mode = "idle"
end
local function fn()
  local inst = CreateEntity()
  inst:AddComponent("inspectable")
  inst.level = math.max(1, 2)
  inst.mode = "busy"
  inst.target = inst
  inst.OnSave = onsave
  return inst
end
return Prefab("zzthing", fn)`;
  const text = emitPrefabScaffold(lua, 'prefabs/zzthing.lua', { stateDrafts: true });
  const declaration = text.slice(
    text.indexOf('interface ZzthingInstance'),
    text.indexOf('\n}\n', text.indexOf('interface ZzthingInstance')),
  );
  // The construction sets level and mode; onsave clears target.
  assert.match(declaration, /\n\s*level: number;/);
  assert.match(declaration, /\n\s*mode: string;/);
  assert.match(declaration, /\n\s*target\?: PrefabInstance;/);
  assert.match(text, /inst\.level === 0/);
  assert.match(text, /inst\.level = 2;/);
  assert.match(text, /inst\.target = undefined;/);
  assert.match(text, /inst\.mode = "idle";/);
});

test('a function that the file calls as a method takes the entity that holds it, and gives what it returns', () => {
  const output = code('inst.CanGrow = CanGrow inst.Grow = Grow inst.Shrink = Shrink', {
    before: `local function CanGrow(inst) if inst:HasTag("small") then return inst.components.health:IsDead() end end
    local function Grow(inst, size) if inst:CanGrow() then inst:Shrink(2) return true end end
    local function Shrink(inst, size) end
    local function OnAttacked(inst) if not inst:Grow(1) then inst:Shrink(inst) end return inst:CanGrow() end`,
  });
  assert.match(output, /\nCanGrow\?\(inst: NewthingInstance\): boolean \| undefined;\n/);
  assert.match(output, /function CanGrow\(inst: NewthingInstance\)/);
  assert.match(output, /if \(\s*inst\.CanGrow!\(inst\)\s*\) \{\s*inst\.Shrink!\(inst, 2\);/);
});

test('a function that is also read as a value, or takes no entity, is not taken for a method', () => {
  const before = `local function Tick(source) source:AddTag("a") end
    local function Other(inst) inst.Tick(inst.target) inst:Tick() end`;
  assert.match(code('inst.Tick = Tick', { before }), /function Tick\(source: PrefabInstance\)/);
  // PrefabInstance's own slots are called by the entity.
  assert.doesNotMatch(
    code('inst.OnSave = OnSave', { before: 'local function Run(inst) inst:OnSave({}) end' }),
    /inst\.OnSave!?\(inst/,
  );
});
