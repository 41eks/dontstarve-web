import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const code = (body, { id = '"newthing"', before = '' } = {}) =>
  emitPrefabScaffold(
    `${before}
    local function fn()
      local inst = CreateEntity()
      ${body}
      return inst
    end
    return Prefab(${id}, fn)`,
    'prefabs/newthing.lua',
  ).replace(/^\s*\/\/.*\n/gm, '');

test("CreateEntity() has the type of the function's prefabs, which its fields and conditions use", () => {
  const output = code(`inst:AddComponent("health")
    inst.fx = SpawnPrefab("newfx")
    inst.fx.entity:SetParent(inst.entity)
    if inst.components.health ~= nil then return inst end`);
  assert.match(output, /import \{ CreateEntity \} from '\.\/prefabInstance';/);
  assert.match(output, /interface NewthingInstance extends PrefabInstance \{[\s\S]*?\nfx\?: PrefabInstance;\n\}/);
  assert.match(output, /\nlet inst = CreateEntity\(\) as NewthingInstance;\n/);
  assert.match(output, /inst\.components\.health !== undefined/);
  assert.match(output, /\ninst\.fx!\.entityParent = inst;\n/);
  assert.match(output, /\nreturn inst;\n/);
});

test('an entity whose prefab is unknown is a plain PrefabInstance', () => {
  assert.match(code('inst:AddComponent("health")', { id: 'name' }), /\nlet inst = CreateEntity\(\);\n/);
  // The display name is not ported.
  const named = code('local other = CreateEntity("debug name")');
  assert.doesNotMatch(named, /let other/);
});

test('an item or a prefab with a class is made by its constructor, a hole of its type', () => {
  const item = 'inst:AddComponent("inventoryitem")';
  assert.match(
    code(item),
    /interface NewthingInstance extends ItemEntity[\s\S]*let inst = TODO<NewthingInstance>\(3\);/,
  );
  const unknown = code(item, { id: 'name' });
  assert.match(unknown, /import type \{ ItemEntity \} from '@dontstarve-web\/inventory';/);
  assert.match(unknown, /let inst = TODO<ItemEntity>\(3\);/);
  const ported = code('', { id: '"pigman"' });
  assert.match(ported, /let inst = TODO<PigmanInstance>\(3\);/);
  assert.doesNotMatch(ported + unknown, /import \{ CreateEntity \}/);
});

test("the prefab's fn has no world or position from its own entity, but a function it registers has", () => {
  const place = 'fx.Transform:SetPosition(inst.Transform:GetWorldPosition())';
  const output = code(`inst:AddComponent("health")
    local fx = SpawnPrefab("newfx")
    ${place}
    inst:DoTaskInTime(0, function()
      local later = SpawnPrefab("newfx")
      later.Transform:SetPosition(inst.Transform:GetWorldPosition())
    end)`);
  assert.match(output, /import type \{ PrefabWorldContext \} from '\.\/worldContext';/);
  assert.match(output, /let fx = TODO<PrefabWorldContext>\(5\)\.spawnPrefab\?\.\("newfx", TODO<Vector3>\(5\)\);/);
  assert.match(output, /let later = inst\.worldServices\?\.spawnPrefab\?\.\("newfx", inst\.getPosition\(\)\);/);
});
