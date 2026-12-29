import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';

/** The code of a callback of an unported prefab, without comments. */
const scaffold = (body, more = '') =>
  emitPrefabScaffold(
    `local function Cb(inst, data)
      ${body}
    end
    ${more}
    local function fn()
      local inst = CreateEntity()
      inst:AddComponent("health")
      inst:ListenForEvent("itemget", Cb)
      return inst
    end
    return Prefab("newthing", fn)`,
    'prefabs/newthing.lua',
  );
const code = (body, more) => scaffold(body, more).replace(/^\s*\/\/.*\n/gm, '');

test('a spawned prefab in a field is code at the position the Lua gives it later', () => {
  const output = code(`if inst._light == nil or not inst._light:IsValid() then
      inst._light = SpawnPrefab("newlight")
    end
    inst._light.entity:SetParent(inst.entity)
    inst._light = nil`);
  assert.match(output, /interface NewthingInstance extends PrefabInstance \{[\s\S]*?\n_light\?: PrefabInstance;\n\}/);
  assert.match(output, /inst\._light === undefined \|\|\s*!\(\s*inst\._light!\.isValid\(\)/);
  assert.match(
    output,
    /\ninst\._light = inst\.worldServices\?\.spawnPrefab\?\.\("newlight", inst\.getPosition\(\)\);\n/,
  );
  assert.match(output, /\ninst\._light = undefined;\n/);
  assert.match(output, /\ninst\._light!\.entityParent = inst;\n/);
});

test('entity:SetParent of a known entity assigns entityParent, with a hole for an unknown parent', () => {
  const output = scaffold(`inst.entity:SetParent(nil)
    inst.entity:SetParent(data.item.entity)
    inst.entity:SetParent((data.other or inst).entity)
    data.other.entity:SetParent(inst.entity)`);
  assert.match(output, /\ninst\.entityParent = undefined;\n/);
  assert.match(output, /\ninst\.entityParent = data\.item!?;\n/);
  assert.match(output, /\ninst\.entityParent = TODO<PrefabInstance>\(4\);\n/);
  // An unknown child keeps the hole of the whole statement.
  assert.match(output, /\nTODO<void>\(5\);\n/);
  // The child does not follow its parent by this alone, which the file says once.
  assert.equal(output.split('It does not move the child with it').length, 2);
  const inner = scaffold('inst:DoTaskInTime(0, function() inst.entity:SetParent(nil) end)');
  assert.match(inner, /\ninst\.entityParent = undefined;\n/);
  assert.match(inner, /It does not move the child with it/);
  assert.doesNotMatch(scaffold('inst:Remove()'), /entityParent/);
});

test('a field that holds anything else, or that the entity classes have, is not declared', () => {
  for (const body of [
    'inst._light = SpawnPrefab("newlight") inst._light = {}',
    'inst.sprite = SpawnPrefab("newlight")',
    'inst._light = SpawnPrefab("newlight", data.skin)',
  ]) {
    const output = code(body);
    assert.doesNotMatch(output, /spawnPrefab|\?: PrefabInstance/, body);
  }
});

test('the SetPosition that gives a new local its position becomes the argument of the spawn', () => {
  const spawn = 'let thing = inst.worldServices?.spawnPrefab?.("thing", inst.getPosition());';
  for (const place of [
    'thing.Transform:SetPosition(inst.Transform:GetWorldPosition())',
    'thing.Transform:SetPosition(inst:GetPosition():Get())',
    'if thing ~= nil then thing.Transform:SetPosition(inst.Transform:GetWorldPosition()) end',
    'local x, y, z = inst.Transform:GetWorldPosition() thing.Transform:SetPosition(x, y, z)',
  ]) {
    const output = scaffold(`local thing = SpawnPrefab("thing")\n${place}\nthing:Remove()`);
    assert.ok(output.includes(spawn), `${place}\n${output}`);
    assert.match(output, /\/\/ Ported: the position spawnPrefab takes \(Lua 2\)\./, place);
  }
});

test('a position that is not known at the spawn is a hole', () => {
  for (const place of [
    'thing.Transform:SetPosition(1, 0, 2)',
    // Another y than the entity's.
    'local x, y, z = inst.Transform:GetWorldPosition() thing.Transform:SetPosition(x, 0, z)',
    'local x, y, z = inst.Transform:GetWorldPosition() x = x + 1 thing.Transform:SetPosition(x, y, z)',
    // The entity moves, or its name is another variable after the spawn.
    'inst.Transform:SetPosition(1, 0, 2) thing.Transform:SetPosition(inst.Transform:GetWorldPosition())',
    'local inst = data.other thing.Transform:SetPosition(inst.Transform:GetWorldPosition())',
    'if data.other then return end thing.Transform:SetPosition(inst.Transform:GetWorldPosition())',
    '',
  ]) {
    const output = scaffold(`local thing = SpawnPrefab("thing")\n${place}`);
    assert.match(output, /let thing = inst\.worldServices\?\.spawnPrefab\?\.\("thing", TODO<Vector3>\(2\)\);/, place);
    assert.doesNotMatch(output, /Ported:/, place);
  }
  assert.match(
    code('local thing = SpawnPrefab(data.other)'),
    /spawnPrefab\?\.\(TODO<string>\(2\), TODO<Vector3>\(2\)\)/,
  );
});

test('an effect of world_fx.ts is spawned as one when the Lua only places it, and is a hole otherwise', () => {
  const place = 'fx.Transform:SetPosition(inst.Transform:GetWorldPosition())';
  const placed = code(`local fx = SpawnPrefab("explode_small")\n${place}`);
  assert.match(placed, /\ninst\.worldServices\?\.fx\?\.spawn\("explode_small", inst\.getPosition\(\)\);\n/);
  assert.doesNotMatch(placed, /let fx/);
  const used = code(`local fx = SpawnPrefab("explode_small")\n${place}\nfx:AddTag("big")`);
  assert.doesNotMatch(used, /worldServices/);
  assert.match(used, /let fx = TODO<PrefabInstance(?: \| undefined)?>\(2\);/);
});
