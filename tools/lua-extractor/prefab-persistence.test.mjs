import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitStickHeadScaffold } from './stickhead-scaffold.mjs';

const source = `local function save(owner, record)
  record.nightmare = owner:HasTag("nightmare") or nil
end
local function restore(owner, record)
  if record ~= nil and record.nightmare then wake(owner) end
  if record.unregistered then unported() end
end
local function fn()
  local inst = CreateEntity()
  inst.OnSave = save
  inst.OnLoad = restore
  return inst
end
return Prefab("monkey", fn)`;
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
