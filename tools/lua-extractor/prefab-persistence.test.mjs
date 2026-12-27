import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitStickHeadScaffold } from './stickhead-scaffold.mjs';

const factory = `local function fn()
  local inst = CreateEntity()
  inst.OnSave = save
  inst.OnLoad = restore
  return inst
end
return Prefab("monkey", fn)`;
const source = `local function save(owner, record)
  record.nightmare = owner:HasTag("nightmare") or nil
end
local function restore(owner, record)
  if record ~= nil and record.nightmare then wake(owner) end
  if record.unregistered then unported() end
end
${factory}`;
const file = 'prefabs/monkey.lua';

test('prefab persistence follows the registration and the factory result, including a renamed callback', () => {
  const text = emitPrefabScaffold(source, file, { stateDrafts: true });
  assert.match(text, /import type \{ MonkeyInstance \} from '\.\/monkey';/);
  assert.match(text, /import type \{ EntityPersistData \} from '\.\/saveRecord';/);
  // monkey has generated save data (save-data-types.mjs).
  assert.match(text, /import type \{ MonkeySaveData \} from '\.\/generated\/saveData';/);
  assert.match(text, /function save\(owner: MonkeyInstance, record: EntityPersistData & MonkeySaveData\)/);
  assert.match(text, /function restore\(owner: MonkeyInstance, record: EntityPersistData & MonkeySaveData\)/);
  assert.match(text, /record !== undefined &&\s*record.nightmare/);
  assert.match(text, /TODO<boolean>\(6\)/);
  assert.doesNotMatch(text, /TODO<\w+>\(2\)/);

  const profile = emitStickHeadScaffold(source, file, 'save', {
    stateDrafts: true,
    schema: 'monkey',
    signatures: 'export type save = (inst: MonkeyInstance, data: EntityPersistData) => void;',
  });
  assert.doesNotMatch(profile, /TODO/);
  const js = ts.transpileModule(profile, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const save = new Function('exports', js + '\nreturn exports.save;')({});
  const record = { other: 1 };
  save({ hasTag: tag => tag === 'nightmare' }, record);
  assert.deepEqual(record, { other: 1, nightmare: true });
  save({ hasTag: () => false }, record);
  assert.deepEqual(record, { other: 1 });
});

test('only the returned instance gets the concrete type and a shared factory keeps the base type', () => {
  const text = emitPrefabScaffold(
    source.replace('inst.OnSave = save', 'local child = CreateEntity() child.OnSave = save'),
    file,
  );
  assert.match(text, /save\(owner: PrefabInstance, record: EntityPersistData\)/);
  assert.match(text, /restore\(owner: MonkeyInstance, record: EntityPersistData & MonkeySaveData\)/);
  const shared = emitPrefabScaffold(source + ', Prefab("other", fn)', file);
  assert.match(shared, /save\(owner: PrefabInstance, record: EntityPersistData\)/);
  assert.doesNotMatch(shared, /MonkeyInstance/);
});

test('a callback with other uses or a shadowed registration cannot narrow an unrelated function', () => {
  const text = emitPrefabScaffold(
    source
      .replace('local inst = CreateEntity()', 'local inst = CreateEntity() local save = other')
      .replace('inst.OnLoad = restore', 'inst.OnLoad = restore restore(other, false)'),
    file,
  );
  assert.doesNotMatch(text, /function (?:save|restore)\b.*(?:MonkeyInstance|EntityPersistData)/);
  assert.match(text, /TODO<void>\(2\)/);
});

test('true-only player flags round trip through OnSave and OnLoad without writing false', () => {
  const lua = `local function save(owner, record)
  record.is_ghost = owner:HasTag("playerghost") or nil
end
local function restore(owner, record)
  if record ~= nil and record.is_ghost then owner:AddTag("playerghost") end
end
${factory}`;
  const output = emitPrefabScaffold(lua, file, { stateDrafts: true });
  assert.match(output, /record !== undefined &&\s*record.is_ghost/);
  const js = ts.transpileModule(output, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const { save, restore } = new Function('exports', js + '\nreturn exports;')({});
  const record = { color: 'red' };
  const tags = [];
  const owner = { addTag: tag => tags.push(tag) };
  save({ hasTag: tag => tag === 'playerghost' }, record);
  assert.deepEqual(record, { color: 'red', is_ghost: true });
  restore(owner, record);
  assert.deepEqual(tags, ['playerghost']);
  save({ hasTag: () => false }, record);
  assert.deepEqual(record, { color: 'red' });
  restore(owner, record);
  assert.deepEqual(tags, ['playerghost']);
});

test('nested save records require each guard, including fields reached through relative imports', () => {
  const lua = `local function save(owner, record)
  record.building.burnt = true
  if record.building then record.building.burnt = true end
  record.is_ghost = false
  record.burnt = nil
end
local function restore(owner, record)
  if record.firepit.fueled.fuel then return end
  if record.firepit and record.firepit.fueled and record.firepit.fueled.fuel > 0 then return end
  if record.firepit.fueled then return end
  if record.capped == 1 and record.EyeboneState == "SNOW" then return end
  if record.broken then return end
  record.burnt = true
  if not record.workable then return end
  if record.workable.workleft > 0 then return end
end
${factory}`;
  const output = emitPrefabScaffold(lua, file, { stateDrafts: true });
  assert.match(output, /TODO<void>\(2\)/);
  assert.match(output, /\nrecord.building.burnt = true;/);
  assert.match(output, /TODO<void>\(4\)/);
  assert.match(output, /\ndelete record.burnt;/);
  assert.match(output, /TODO<boolean>\(8\)/);
  assert.match(output, /\nrecord.firepit.fueled.fuel > 0/);
  assert.match(output, /TODO<boolean>\(10\)/);
  assert.match(output, /record.capped === 1 &&\s*record.EyeboneState === "SNOW"/);
  assert.match(output, /TODO<boolean>\(12\)/);
  assert.match(output, /TODO<void>\(13\)/);
  assert.match(output, /\nrecord.workable.workleft > 0/);
});

test("the save data of a prefab with a schema is typed with the prefab's generated fields", () => {
  const carrat = `local function onsave(inst, data)
  data.color = inst._color
end
local function onload(inst, data)
  if data ~= nil and data.color ~= nil then
    inst._color = data.color
  end
end
local function fn()
  local inst = CreateEntity()
  inst.OnSave = onsave
  inst.OnLoad = onload
  return inst
end
return Prefab("carrat", fn)`;
  const text = emitPrefabScaffold(carrat, 'prefabs/carrat.lua', { stateDrafts: true });
  assert.match(text, /import type \{ CarratSaveData \} from '\.\/generated\/saveData';/);
  assert.match(text, /function onload\(inst: CarratInstance, data: EntityPersistData & CarratSaveData\)/);
  assert.match(text, /data !== undefined &&\s*data.color !== undefined/);
});

test('a save callback writes the plain value fields a ported class declares', () => {
  // RockyInstance declares `colour_idx!: number`.
  const text = emitPrefabScaffold(
    `local function onsave(inst, data)
  data.colour = inst.colour_idx
end
local function onload(inst, data)
  if data.colour ~= nil then
    inst.colour_idx = data.colour
  end
end
local function fn()
  local inst = CreateEntity()
  inst.OnSave = onsave
  inst.OnLoad = onload
  return inst
end
return Prefab("rocky", fn)`,
    'prefabs/rocky.lua',
  );
  assert.match(text, /^\s*data\.colour = inst\.colour_idx;$/m);
  assert.match(text, /^\s*inst\.colour_idx = data\.colour;$/m);
});

test('an fx.lua effect spawns through fx.spawn and a structure collapse through fx.collapse with its material', () => {
  const text = emitPrefabScaffold(
    `local function onhammered(inst, worker)
  local fx = SpawnPrefab("collapse_small")
  fx.Transform:SetPosition(inst.Transform:GetWorldPosition())
  fx:SetMaterial("wood")
  local puff = SpawnPrefab("spawn_fx_medium")
  puff.Transform:SetPosition(inst.Transform:GetWorldPosition())
  local hit = SpawnPrefab("impact")
  hit.Transform:SetPosition(inst.Transform:GetWorldPosition())
end
local function fn()
  local inst = CreateEntity()
  inst:AddComponent("workable")
  inst.components.workable:SetOnFinishCallback(onhammered)
  return inst
end
return Prefab("zzhut", fn)`,
    'prefabs/zzhut.lua',
    { luaRoot: process.env.DST_LUA_ROOT },
  );
  assert.match(text, /inst\.worldServices\?\.fx\?\.collapse\?\.\("small", inst\.getPosition\(\), "wood"\);/);
  assert.match(text, /Ported: the material fx\.collapse takes \(Lua 2\)/);
  // fx.lua defines spawn_fx_medium, which world_fx.ts has yet to port: the port adds it to FX_PREFABS.
  assert.match(text, /inst\.worldServices\?\.fx\?\.spawn\("spawn_fx_medium", inst\.getPosition\(\)\);/);
  // impact.lua is a prefab of its own.
  assert.match(text, /inst\.worldServices\?\.spawnPrefab\?\.\("impact", inst\.getPosition\(\)\)/);
});

test('an effect spawned and scaled spawns through fx.spawn with that scale', () => {
  const text = emitPrefabScaffold(
    `local function spawn_ground_fx(inst)
  local fx = SpawnPrefab("slide_puff")
  fx.Transform:SetPosition(inst.Transform:GetWorldPosition())
  fx.Transform:SetScale(1.3, 1.3, 1.3)
end
local function fn()
  local inst = CreateEntity()
  inst:ListenForEvent("attacked", spawn_ground_fx)
  return inst
end
return Prefab("zzpuff", fn)`,
    'prefabs/zzpuff.lua',
    { luaRoot: process.env.DST_LUA_ROOT },
  );
  assert.match(
    text,
    /inst\.worldServices\?\.fx\?\.spawn\("slide_puff", inst\.getPosition\(\), \[1\.3, 1\.3, 1\.3\]\);/,
  );
  assert.match(text, /Ported: the scale fx\.spawn takes \(Lua 2\)/);
});

test('an effect parented to an entity and following its symbol attaches through fx.attach', () => {
  const text = emitPrefabScaffold(
    `local function splash(inst)
  local fx = SpawnPrefab("splash")
  fx.entity:SetParent(inst.entity)
  fx.entity:AddFollower()
  fx.Follower:FollowSymbol(inst.GUID, "swap_object", 0, -20, 0)
end
local function fn()
  local inst = CreateEntity()
  inst:ListenForEvent("attacked", splash)
  return inst
end
return Prefab("zzsplash", fn)`,
    'prefabs/zzsplash.lua',
    { luaRoot: process.env.DST_LUA_ROOT },
  );
  assert.match(
    text,
    /inst\.worldServices\?\.fx\?\.attach\?\.\("splash", \{ parent: inst, follow: \{ target: inst, symbol: "swap_object", y: -20 \} \}\);/,
  );
  assert.equal(text.match(/Ported: the attachment fx\.attach takes \(Lua 2\)/g)?.length, 3);
});

// Needs the original scripts: fx.lua is what tells that ember_short_fx is an effect.
test('an effect chained to a parent attaches through fx.attach', { skip: !process.env.DST_LUA_ROOT }, () => {
  const text = emitPrefabScaffold(
    `local function ember(inst)
  SpawnPrefab("ember_short_fx").entity:SetParent(inst.entity)
end
local function fn()
  local inst = CreateEntity()
  inst:ListenForEvent("death", ember)
  return inst
end
return Prefab("zzember", fn)`,
    'prefabs/zzember.lua',
    { luaRoot: process.env.DST_LUA_ROOT },
  );
  assert.match(text, /inst\.worldServices\?\.fx\?\.attach\?\.\("ember_short_fx", \{ parent: inst \}\);/);
});
