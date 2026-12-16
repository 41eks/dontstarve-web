import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const scaffold = (body, before = '') =>
  emitPrefabScaffold(
    `${before}
    local function fn()
      local inst = CreateEntity()
      ${body}
      return inst
    end
    return Prefab("newthing", fn)`,
    'prefabs/newthing.lua',
  );

test('a component is added and removed with the functions of components.ts', () => {
  const output = scaffold(
    'inst:AddComponent("inspectable") inst:AddComponent("combat") inst:RemoveComponent("combat")',
  );
  assert.match(output, /\n\s*addComponent\(inst, "inspectable", Inspectable\);/);
  assert.match(output, /\n\s*addComponent\(inst, "combat", Combat\);/);
  assert.match(output, /\n\s*removeComponent\(inst, "combat"\);/);
  assert.match(output, /import \{ addComponent, removeComponent \} from '\.\/components';/);
  assert.match(output, /import \{ Inspectable \} from '\.\.\/\.\.\/componets\/src\/inspectable';/);
  assert.doesNotMatch(output, /TODO</);
});

test('a constructor argument that the Lua does not have is a hole of its type', () => {
  const output = scaffold('inst:AddComponent("health") inst:AddComponent("lootdropper") inst:AddComponent("pickable")');
  assert.match(output, /\/\/ API map: TS constructs Health\(inst, maxhealth\?, scheduler\?\)\./);
  assert.match(output, /addComponent\(inst, "health", Health, undefined, TODO<GameTimeScheduler>\(\d+\)\);/);
  assert.match(output, /addComponent\(inst, "lootdropper", LootDropper, TODO<LootSpawn>\(\d+\)\);/);
  assert.match(output, /addComponent\(inst, "pickable", Pickable, undefined, undefined\);/);
  assert.match(output, /import type \{ LootSpawn \} from '\.\.\/\.\.\/componets\/src\/lootdropper';/);
});

test('a local holds the component, whose members are then code', () => {
  const output = scaffold('local health = inst:AddComponent("health") health:SetMaxHealth(5)');
  assert.match(output, /let health = addComponent\(inst, "health", Health,/);
  assert.match(output, /\n\s*health\.SetMaxHealth\(5\);/);
});

test('a generic class gets the type arguments that the entity declares', () => {
  const item = 'inst:AddComponent("inventoryitem")';
  assert.match(
    scaffold(`${item} inst:AddComponent("watersource")`),
    /addComponent\(inst, "watersource", WaterSource<ItemEntity>\);/,
  );
  assert.match(
    scaffold('inst:AddComponent("debuff")'),
    /addComponent\(inst, "debuff", Debuff<unknown, DebuffTarget>\);/,
  );
});

test('a component without a class, or that the entity does not fit, keeps its hole', () => {
  const output = scaffold('inst:AddComponent("notported") inst:AddComponent("tool") inst:AddComponent("firefx")');
  assert.doesNotMatch(output, /addComponent\(/);
  assert.match(
    scaffold('inst:AddComponent("inventoryitem") inst:AddComponent("tool")'),
    /addComponent\(inst, "tool", Tool\);/,
  );
});

test('a name that the file declares itself is not called', () => {
  assert.doesNotMatch(
    scaffold('inst:AddComponent("combat")', 'local function addComponent() end'),
    /addComponent\(inst,/,
  );
});
