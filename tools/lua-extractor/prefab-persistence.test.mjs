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
  assert.match(text, /function save\(owner: MonkeyInstance, record: EntityPersistData\)/);
  assert.match(text, /function restore\(owner: MonkeyInstance, record: EntityPersistData\)/);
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
  assert.match(text, /restore\(owner: MonkeyInstance, record: EntityPersistData\)/);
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
