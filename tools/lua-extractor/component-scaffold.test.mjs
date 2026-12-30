import assert from 'node:assert/strict';
import test from 'node:test';

import { emitComponentScaffold, isComponentScaffold } from './component-scaffold.mjs';

test('scaffolds a component class with its setters, methods, aliases and local functions', () => {
  const source = [
    'local MAX = 3', // 1
    'local function onvalue(self, value)', // 2
    '    self.inst:AddTag("full")',
    'end',
    'local function Cleanup(self, reason)', // 5
    '    self.value = nil',
    'end',
    'local Counter = Class(function(self, inst)', // 8
    '    self.inst = inst',
    '    self.value = 0',
    'end, nil, { value = onvalue })',
    'function Counter:Add(n)', // 12
    '    if n > MAX then',
    '        return false',
    '    end',
    '    self.value = self.value + n',
    '    return true',
    'end',
    'function Counter.Clamp(n) return math.min(n, MAX) end', // 19
    'Counter.Increment = Counter.Add', // 20
    'Counter.OnRemoveFromEntity = Cleanup', // 21
    'Counter.defaults = { value = 0 }', // 22
    'return Counter',
  ].join('\n');
  const output = emitComponentScaffold(source, 'components/counter.lua');

  assert.match(output, /^\/\/ Scaffold from components\/counter\.lua\./);
  assert.match(output, /\/\/ Module-level Lua to port by hand:\n\/\/ Lua 1: local MAX = 3/);
  assert.match(output, /function onvalue<ValueTypeUnknown>\(self: \w+, value: ValueTypeUnknown\): void \{/);
  assert.match(output, /Property setters \(Lua 11\): `value` → `onvalue`/);
  assert.match(output, /Lua 22: `Counter\.defaults = \{ value = 0 \}` \(port by hand\)/);
  assert.match(
    output,
    /export class Counter \{\ndeclare inst: PrefabInstance;\n\nconstructor\(inst: PrefabInstance\) \{\nvoid \[inst\];\n\/\/ Lua 9: self\.inst = inst\nthis\.inst = inst;/,
  );
  assert.match(output, /\/\/ Lua 10: self\.value = 0\n\/\/ JS draft: this\.value = 0;\nTODO<void>\(10\);/);
  assert.match(
    output,
    /Add\(n: number\): boolean \{\nvoid \[n\];\nif \(\n\/\/ Lua 13: n > MAX\n\/\/ JS draft: \(n > MAX\)\nn > TODO<number>\(13\)\n\) \{\n\/\/ Lua 14: return false\nreturn false;/,
  );
  // Method bodies are drafted with `this` for the Lua `self`; a module function keeps its `self` parameter.
  assert.match(output, /\/\/ JS draft: this\.value = \(this\.value \+ n\);\nTODO<void>\(16\);/);
  assert.match(output, /\/\/ Lua 3[^\n]*\nself\.inst\.addTag\("full"\);/);
  assert.match(
    output,
    /static Clamp\(n: number\): number \{\nvoid \[n\];\n\/\/ Lua 19[^\n]*\n\/\/ JS draft: return Math\.min\(n, MAX\);/,
  );
  assert.match(
    output,
    /\/\/ Lua 20: Counter\.Increment = Counter\.Add\nIncrement\(n: number\): boolean \{\nreturn this\.Add\(n\);\n\}/,
  );
  assert.match(
    output,
    /OnRemoveFromEntity<ReasonTypeUnknown>\(reason: ReasonTypeUnknown\): void \{\nCleanup\(this, reason\);\n\}/,
  );
  assert.ok(isComponentScaffold('components/counter.lua'));
  assert.ok(!isComponentScaffold('components/counter.lua#Counter:Add'));
});

test('translates plain constructor fields in place and drafts collection and entity operations', () => {
  const source = [
    'local function OnRespawn(inst) end',
    'return Class(function(self, inst)',
    '    inst:AddTag("bearded")',
    '    self.bits = 0',
    '    self.callbacks = {}',
    '    self.prize = nil',
    '    self.attackrange = 5',
    '    inst:ListenForEvent("ms_respawnedfromghost", OnRespawn)',
    '    self.inst:RemoveTag("shaven")',
    'end)',
  ].join('\n');
  const output = emitComponentScaffold(source, 'components/beard.lua');

  assert.match(output, /declare bits\?: unknown;\ndeclare prize\?: unknown;/);
  assert.match(
    output,
    /\/\/ JS draft: inst.addTag\("bearded"\);\nTODO<void>\(3\);\n\/\/ Lua 4: self.bits = 0\nthis.bits = 0;/,
  );
  assert.match(output, /\/\/ JS draft: this.callbacks = \{\};\nTODO<void>\(5\);/);
  assert.match(output, /\/\/ Lua 6: self.prize = nil\nthis.prize = undefined;/);
  assert.match(
    output,
    /\/\/ Lua 7: self.attackrange = 5\n\/\/ Units: [^\n]+\n\/\/ JS draft: this.attackrange = 5;\nTODO<void>\(7\);/,
  );
  assert.match(output, /\/\/ JS draft: inst.ListenForEvent\("ms_respawnedfromghost", OnRespawn\);\nTODO<void>\(8\);/);
  assert.match(output, /\/\/ JS draft: this.inst.removeTag\("shaven"\);\nTODO<void>\(9\);/);
});

test("moves a manager constructor's own functions into methods and keeps the last of a redefined name", () => {
  const source = [
    'return Class(function(self, inst)', // 1
    '    local _active = false',
    '    local function Start(delay)', // 3
    '        _active = true',
    '    end',
    '    function self:Start()', // 6
    '        Start(0)',
    '    end',
    '    self.OnPlayerJoined = function(src, player)', // 9
    '        Start(1)',
    '    end',
    '    local OnDelta = _ismastersim and function(src, delta)', // 12
    '        _active = delta > 0',
    '    end or nil',
    '    self.OnSave = _ismastersim and function() return {} end', // 15
    'end)',
  ].join('\n');
  const output = emitComponentScaffold(source, 'components/spawn_manager.lua');

  assert.match(output, /export class SpawnManager \{/);
  assert.match(output, /\/\/ Lua 2: local _active = false\nlet _active: boolean = false;/);
  assert.match(output, /\/\/ Lua 3-5: local function Start is scaffolded as the method Start_L3C5 below\./);
  assert.match(output, /\/\/ Lua 6-8: self:Start is scaffolded as the method Start below\./);
  // The calls `Start(0)` and `Start(1)` type the parameter.
  assert.match(output, /private Start_L3C5\(delay: number\): void \{/);
  assert.match(output, /\nStart\(\): void \{/);
  assert.match(
    output,
    /\nOnPlayerJoined<SrcTypeUnknown, PlayerTypeUnknown>\(src: SrcTypeUnknown, player: PlayerTypeUnknown\): void \{/,
  );
  assert.match(output, /\/\/ Lua 12-14: local OnDelta is scaffolded as the method OnDelta below\./);
  assert.match(
    output,
    /\/\*\* Lua 12-14\. A constructor local function: it closes over the constructor's locals\. Defined only when `_ismastersim`; otherwise nil\. \*\/\nprivate OnDelta<SrcTypeUnknown>\(src: SrcTypeUnknown, delta: number\): void \{/,
  );
  assert.match(output, /Defined only when `_ismastersim`; otherwise nil\. \*\/\nOnSave\(\): OnSaveTypeUnknown \{/);
  assert.throws(() => emitComponentScaffold('return {}', 'components/util.lua'), /defines no Class/);
});

test("calls the class's own methods with a hole for each unknown argument", () => {
  const output = emitComponentScaffold(
    `local Armor = Class(function(self, inst) self.inst = inst end)
function Armor:SetCondition(amount, source) self.condition = math.min(amount, 5) end
function Armor:Break(...) end
function Armor:TakeDamage(damage, weapon)
  self:SetCondition(self.condition - damage * 2, weapon)
  self:SetCondition(0)
  self:Break(damage)
end
return Armor`,
    'components/armor.lua',
  );
  assert.match(output, /SetCondition<SourceTypeUnknown>\(amount: number, source: SourceTypeUnknown\): void/);
  assert.match(output, /\nthis\.SetCondition\(TODO<number>\(5\) - \(damage \* 2\), weapon\);\n/);
  // Fewer arguments than parameters, and varargs.
  assert.match(output, /\nTODO<void>\(6\);\n/);
  assert.match(output, /\nTODO<void>\(7\);\n/);
});

test('a spawned entity, whose methods are not listed, leaves a hole where a method needs some', () => {
  const output = emitComponentScaffold(
    `local Generator = Class(function(self, inst) self.inst = inst end)
function Generator:Track(target) target:AddTag("flotsam") end
function Generator:Spawn(prefab)
  local flotsam = SpawnPrefab(prefab)
  self:Track(flotsam)
end
return Generator`,
    'components/zzgenerator.lua',
  );
  assert.match(output, /\nthis\.Track\(TODO<[^\n]+>\(5\)\);\n/);
});
