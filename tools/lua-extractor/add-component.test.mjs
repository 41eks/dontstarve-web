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
  assert.match(output, /\/\/ API map: TS constructs Health\(inst, maxhealth\?\)\./);
  assert.match(output, /addComponent\(inst, "health", Health\);/);
  assert.match(scaffold('inst:AddComponent("herdmember")'), /"herdmember", HerdMember, TODO<HerdSpawn>\(\d+\)\);/);
  assert.match(output, /addComponent\(inst, "pickable", Pickable\);/);
});

test('a component that follows the world state reads the global TheWorld, and gets no world', () => {
  const output = scaffold(
    'inst:AddComponent("sleeper") inst:AddComponent("lootdropper") inst:AddComponent("embarker") inst:AddComponent("playerprox")',
  );
  // The class leaves the unit at 1, which is not the project's scale.
  assert.match(output, /"sleeper", Sleeper, undefined, WORLD_SCALE\);/);
  assert.match(output, /"lootdropper", LootDropper, instLootSpawner\(inst\)\);/);
  assert.match(output, /"embarker", Embarker, WORLD_SCALE\);/);
  assert.match(output, /"playerprox", PlayerProx\);/);
  assert.match(output, /import \{ WORLD_SCALE \} from '@dontstarve-web\/animation\/units';/);
  assert.match(output, /import \{ instLootSpawner \} from '\.\/groundPrefab';/);
  // Only the loot is spawned in the world.
  assert.match(output, /Pick<PrefabWorldContext, 'spawnGroundItem'>/);
  const callback = scaffold(
    'inst:AddComponent("combat") inst:ListenForEvent("attacked", OnAttacked)',
    'local function OnAttacked(inst) inst:AddComponent("sleeper") inst:AddComponent("playerprox") end',
  );
  assert.match(callback, /Sleeper, undefined, WORLD_SCALE\);/);
  assert.match(callback, /PlayerProx\);/);
  assert.doesNotMatch(callback, /worldServices/);
});

test('an item has its own way to add the components that it follows', () => {
  const output = scaffold(`inst:AddComponent("inventoryitem") inst:AddComponent("perishable")
    inst:AddComponent("fueled") inst.components.perishable:StartPerishing()`);
  assert.match(output, /\/\/ Ported: the constructor of ItemEntity adds perishable/);
  assert.match(output, /\n\s*inst\.AddFueled\(\);/);
  assert.match(output, /\n\s*inst\.components\.perishable\.StartPerishing\(\);/);
  assert.doesNotMatch(output, /addComponent\(inst, "(?:perishable|fueled)"/);
  // Any other entity gets the component itself; it keeps game time on the global scheduler.
  assert.match(scaffold('inst:AddComponent("fueled")'), /addComponent\(inst, "fueled", Fueled\);/);
});

test('a local holds the component, whose members are then code', () => {
  const output = scaffold('local health = inst:AddComponent("health") health:SetMaxHealth(5)');
  assert.match(output, /let health = addComponent\(inst, "health", Health\);/);
  assert.match(output, /\n\s*health\.SetMaxHealth\(5\);/);
});

test('a generic class gets the type arguments that the entity declares, where TS does not infer them', () => {
  const item = 'inst:AddComponent("inventoryitem")';
  assert.match(
    scaffold(`${item} inst:AddComponent("watersource")`),
    /addComponent\(inst, "watersource", WaterSource\);/,
  );
  assert.match(scaffold('inst:AddComponent("debuff")'), /addComponent\(inst, "debuff", Debuff\);/);
  // A container has none that TS infers: the item's are those ItemEntity declares.
  assert.match(
    scaffold(`${item} inst:AddComponent("container")`),
    /"container",\s*Container<InventoryStack, ItemEntity, StorageSlot>,/,
  );
});

test('the limit of a stack is a field of the component, on an item only', () => {
  const stack = 'inst:AddComponent("stackable") inst.components.stackable.maxsize = 10';
  const item = scaffold(`inst:AddComponent("inventoryitem") ${stack}`);
  assert.match(item, /addComponent\(inst, "stackable", Stackable\);/);
  assert.match(item, /inst\.components\.stackable\.maxsize = 10;/);
  // A moon spore has a stackable without an inventoryitem, which the class does not take.
  assert.doesNotMatch(scaffold(stack), /addComponent\(/);
});

test('a component without a class, or that the entity does not fit, keeps its hole', () => {
  // An armor takes an item, and a FireFX an entity of a kind that a PrefabInstance is not.
  const output = scaffold('inst:AddComponent("notported") inst:AddComponent("armor") inst:AddComponent("firefx")');
  assert.doesNotMatch(output, /addComponent\(/);
  // A tool takes any PrefabInstance.
  assert.match(scaffold('inst:AddComponent("tool")'), /addComponent\(inst, "tool", Tool\);/);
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
