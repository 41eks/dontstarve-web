import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { componentResult } from './component-results.mjs';
import { indexDeclarations } from './declarations.mjs';
import { mergeTables } from './table.mjs';

const roots = [];
after(() => roots.forEach(root => rmSync(root, { recursive: true })));

/** A directory of DST scripts with the given components, which no TS class declares. */
function scripts(components, prefabs = {}) {
  const root = mkdtempSync(join(tmpdir(), 'component-results-'));
  roots.push(root);
  for (const [dir, files] of Object.entries({ components, prefabs })) {
    mkdirSync(join(root, dir));
    for (const [name, source] of Object.entries(files)) {
      writeFileSync(join(root, dir, `${name}.lua`), source);
    }
  }
  return root;
}

const functionsOf = (sourceRoot, source, file = 'prefabs/example.lua') =>
  Object.fromEntries(
    mergeTables(indexDeclarations(file, source, { sourceRoot }).functions, [], { sourceRoot }).map(fn => [fn.name, fn]),
  );

const zzrider = `local Rider = Class(function(self, inst)
  self.inst = inst
  self.riding = false
  self.target = nil
  self.speeds = {}
  function self:IsReady() return self.riding end
end)
function Rider:IsRiding() return self.riding end
function Rider:GetMount() return self.riding and self.inst or nil end
function Rider:CanRide(x) if x then return false, "NO" end return true end
function Rider:GetTarget() return self.target end
function Rider:GetAnything(x) return x.y end
function Rider:Ride() self.riding = true end
function Rider:OnSave() return { riding = self.riding } end
return Rider`;

test("a component's method returns what its own Lua file gives", () => {
  const root = scripts({ zzrider });
  const fns = functionsOf(
    root,
    `local function IsRiding(inst) return inst.components.zzrider:IsRiding() end
local function IsReady(inst) local rider = inst.components.zzrider return rider:IsReady() end
local function Added(inst) local rider = inst:AddComponent("zzrider") return rider:IsRiding() end
local function Mount(inst) return inst.components.zzrider:GetMount() end
local function Reason(inst) local ok, reason = inst.components.zzrider:CanRide(inst) return reason end
local function Target(inst) return inst.components.zzrider:GetTarget() end
local function Anything(inst) return inst.components.zzrider:GetAnything(inst) end
local function Saved(inst) return inst.components.zzrider:OnSave() end
local function Missing(inst) return inst.components.zznone:IsRiding() end`,
  );
  const returns = name => fns[name].returns;
  assert.deepEqual(returns('IsRiding'), ['boolean']);
  assert.deepEqual(returns('IsReady'), ['boolean']);
  assert.deepEqual(returns('Added'), ['boolean']);
  assert.deepEqual(returns('Mount'), ['EntityScript | undefined']);
  assert.deepEqual(returns('Reason'), ['string | undefined']);
  // Only nil in the file: what other files write to the field is not known.
  for (const name of ['Target', 'Anything', 'Saved', 'Missing']) {
    assert.deepEqual(returns(name), ['unknown'], name);
  }
});

test('components that call each other have the same results whichever is typed first', () => {
  const components = {
    zzfirst: `local First = Class(function(self, inst) self.inst = inst end)
function First:IsOn() return self.inst.components.zzsecond:IsOn() end
function First:Loop() return self.inst.components.zzsecond:Loop() end
return First`,
    zzsecond: `local Second = Class(function(self, inst) self.inst = inst self.on = false end)
function Second:IsOn() return self.on end
function Second:Loop() return self.inst.components.zzfirst:Loop() end
return Second`,
  };
  const names = ['zzfirst', 'zzsecond'];
  const typed = order => {
    const root = scripts(components);
    const found = order.map(name => [
      name,
      ['IsOn', 'Loop'].map(method => componentResult(root, name, method, 0, { depth: 2, merge: mergeTables })),
    ]);
    return Object.fromEntries(found);
  };
  assert.deepEqual(typed(names), { zzfirst: ['boolean', undefined], zzsecond: ['boolean', undefined] });
  assert.deepEqual(typed(names.toReversed()), typed(names));
});

test('a component file reads its own methods from the table being solved', () => {
  const source = `${zzrider.replace('return Rider', '')}
local function Check(inst) return inst.components.zzrider:IsRiding() end
return Rider`;
  assert.deepEqual(functionsOf(scripts({ zzrider }), source, 'components/zzrider.lua').Check.returns, ['boolean']);
});

test('a list or nil keeps its nil apart', () => {
  const root = scripts({
    zzpets: `local Pets = Class(function(self, inst) self.inst = inst end)
function Pets:Find(x) local found = nil if x then found = {} table.insert(found, x) end return found end
return Pets`,
  });
  const { First } = functionsOf(
    root,
    `local function First(inst) local pets = inst.components.zzpets:Find(inst) if pets ~= nil then return pets end return nil end`,
  );
  assert.deepEqual(First.returns, ['(unknown)[] | undefined']);
});

test("a replica's method returns what its client copy gives, with the classified entity's net variables", () => {
  const root = scripts(
    {
      zzrider: zzrider,
      zzrider_replica: `local Rider = Class(function(self, inst) self.inst = inst self.classified = nil end)
function Rider:IsRiding()
  if self.inst.components.zzrider ~= nil then return self.inst.components.zzrider:IsRiding() end
  return self.classified ~= nil and self.classified.riding:value()
end
function Rider:Speed() local classified = self.classified return classified.speed:value() end
function Rider:Other() return self.classified.notnet:value() end
return Rider`,
    },
    {
      zzrider_classified: `local function fn()
  local inst = CreateEntity()
  inst.riding = net_bool(inst.GUID, "rider.riding")
  inst.speed = net_float(inst.GUID, "rider.speed")
  return inst
end`,
    },
  );
  const fns = functionsOf(
    root,
    `local function Riding(inst) return inst.replica.zzrider:IsRiding() end
local function Speed(inst) local rider = inst.replica.zzrider return rider:Speed() end
local function Other(inst) return inst.replica.zzrider:Other() end`,
  );
  assert.deepEqual(fns.Riding.returns, ['boolean']);
  assert.deepEqual(fns.Speed.returns, ['number']);
  assert.deepEqual(fns.Other.returns, ['unknown']);
});
