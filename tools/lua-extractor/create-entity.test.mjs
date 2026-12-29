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
  assert.match(output, /\nlet inst = CreateEntity\(world\) as NewthingInstance;\n/);
  assert.match(output, /inst\.components\.health !== undefined/);
  assert.match(output, /\ninst\.fx!\.entityParent = inst;\n/);
  assert.match(output, /\nreturn inst;\n/);
});

test('an entity whose prefab is unknown is a plain PrefabInstance', () => {
  assert.match(code('inst:AddComponent("health")', { id: 'name' }), /\nlet inst = CreateEntity\(world\);\n/);
  // The display name is not ported.
  const named = code('local other = CreateEntity("debug name")');
  assert.match(named, /\nlet other = TODO<PrefabInstance>\(\d+\);/);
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
  assert.match(ported, /let inst = TODO<PigmanInstance>\(3\);\ninst\.BindWorld\(world\);/);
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
  assert.match(output, /let fx = world\.spawnPrefab\?\.\("newfx", TODO<Vector3>\(5\)\);/);
  assert.match(output, /let later = inst\.worldServices\?\.spawnPrefab\?\.\("newfx", inst\.getPosition\(\)\);/);
});

test('an entity that a callback makes has the world of the one it knows', () => {
  const output = code('inst:ListenForEvent("attacked", OnAttacked)', {
    before: `local function CreateFx(anim) local fx = CreateEntity() return fx end
    local function OnAttacked(inst) local flash = CreateEntity() local fx = CreateFx("hit") end`,
  });
  assert.match(output, /let flash = CreateEntity\(inst\.worldServices\);/);
  assert.match(output, /let fx = CreateFx\(inst\.worldServices as PrefabWorld, "hit"\)/);
});

/** Two prefabs of one shared constructor, with `body` in the function of the second. */
const shared = (body, { common = 'inst:AddComponent("health")', call = 'common("bank", -1, true, name)' } = {}) =>
  emitPrefabScaffold(
    `local name = "thing"
    local function common(bank, layer, big, build, extra)
      local inst = CreateEntity()
      ${common}
      inst.AnimState:SetBank(bank)
      return inst
    end
    local function first() return common("first") end
    local function second()
      local inst = ${call}
      ${body}
      return inst
    end
    return Prefab("firstthing", first), Prefab("secondthing", second)`,
    'prefabs/newthing.lua',
  ).replace(/^\s*\/\/.*\n/gm, '');

test('the entity a shared function makes has the type of the prefab that calls it', () => {
  const output = shared('if inst.components.health ~= nil then inst.entity:SetParent(nil) end');
  assert.match(output, /let inst = CreateEntity\(world\) as FirstthingInstance \| SecondthingInstance;/);
  // Omitted arguments are Lua's nil.
  assert.match(output, /\nlet inst = common\(world, "bank", -1, true, name, undefined\) as SecondthingInstance;\n/);
  assert.match(output, /\nreturn common\(world, "first", undefined, undefined, undefined, undefined\);\n/);
  assert.match(output, /inst\.components\.health !== undefined/);
  assert.match(output, /\ninst\.entityParent = undefined;\n/);
});

test('an argument that is not known is a hole, and so is a call that makes no entity', () => {
  assert.match(
    shared('', { call: 'common({}, 1 + 2)' }),
    // `1 + 2` is a number, and the other call leaves the parameter out.
    /common\(world, TODO<unknown>\(10\), TODO<number \| undefined>\(10\), undefined,/,
  );
  const other = shared('local count = Count(inst)', {
    call: 'Count()',
    common:
      'inst:AddComponent("health") end local function Count() return 5 end local function rest()\nlocal inst = nil',
  });
  assert.doesNotMatch(other, /(?:let inst|let count) = Count/);
});

test('an entity that a callback of the same parameter name hides is still marked as used', () => {
  const output = shared('local tail = common("tail") inst:DoTaskInTime(0, function(tail) tail:Remove() end)');
  assert.match(output, /let tail = common\(world, "tail".*\) as \w+;\nvoid \[tail\];/);
  const loop = shared('local tail = common("tail") for tail in pairs(Others()) do tail:Remove() end');
  assert.match(loop, /let tail = common\(world, "tail".*\) as \w+;\nvoid \[tail\];/);
});
