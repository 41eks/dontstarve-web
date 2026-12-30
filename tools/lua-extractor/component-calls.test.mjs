import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const COMPONENTS = ['workable', 'health', 'lootdropper', 'edible', 'timer', 'combat', 'activatable', 'debuff'];
const code = (body, before = '') =>
  emitPrefabScaffold(
    `${before}
    local function fn()
      local inst = CreateEntity()
      ${COMPONENTS.map(name => `inst:AddComponent("${name}")`).join('\n')}
      ${body}
      return inst
    end
    return Prefab("newthing", fn)`,
    'prefabs/newthing.lua',
    { luaRoot: undefined },
  )
    .replace(/^\s*\/\/.*\n/gm, '')
    .replace(/TODO<(.*)>\(\d+\)/g, 'TODO<$1>');

test('a method of a declared component is called with known arguments and typed holes', () => {
  const output = code(
    `inst.components.workable:SetWorkLeft(3)
    inst.components.lootdropper:SetLoot({"log", "log"})
    inst.components.health:SetMaxHealth(TUNING.NEW_HEALTH)
    inst.components.workable:SetWorkAction(ACTIONS.CHOP)
    inst.components.timer:StartTimer("grow", 10)`,
  );
  assert.match(output, /\ninst\.components\.workable\.SetWorkLeft\(3\);/);
  assert.match(output, /\.lootdropper\.SetLoot\(\["log", "log"\]\);/);
  assert.match(output, /\.health\.SetMaxHealth\(TODO<number>\);/);
  assert.match(
    output,
    /SetWorkAction\(TODO<Parameters<NewthingInstance\['components'\]\['workable'\]\['SetWorkAction'\]>\[0\]>\);/,
  );
  assert.match(output, /\.timer\.StartTimer\("grow", 10\);/);
});

test('a removed part of a stack is used up with Consume, or split off for another count', () => {
  const output = code(
    `inst:AddComponent("inventoryitem")
    inst:AddComponent("stackable")
    inst.components.stackable:Get():Remove()
    inst.components.stackable:Get(1):Remove()
    inst.components.stackable:Get(3):Remove()
    inst.components.workable:Get():Remove()`,
  );
  assert.equal(output.match(/\ninst\.components\.stackable\.Consume\(\);/g)?.length, 2);
  assert.match(output, /\ninst\.components\.stackable\.Get\(3\)\.remove\(\);/);
  assert.doesNotMatch(output, /workable\.(?:Get|Consume)/);
});

test('the item that a stack gives is an entity for a local, and for the name of the stack itself', () => {
  const output = code(
    `inst:AddComponent("inventoryitem")
    inst:AddComponent("stackable")
    local item = inst.components.stackable:Get()
    item:AddTag("split")
    item.components.health:SetMaxHealth(5)
    local some = inst.components.stackable:Get(UnknownCount())`,
    'local function ondeploy(inst, pt) inst = inst.components.stackable:Get() inst:Remove() end',
  );
  assert.match(
    output,
    /let item = inst\.components\.stackable\.Get\(\) as NewthingInstance;\n\s*item\.addTag\("split"\);/,
  );
  assert.match(output, /item\.components\.health\.SetMaxHealth\(5\);/);
  assert.match(output, /let some = inst\.components\.stackable\.Get\(TODO<number>\) as NewthingInstance;/);
  assert.match(output, /\n\s*inst = inst\.components\.stackable!\.Get\(\);\n\s*inst\.remove\(\);/);
});

test('an argument that Lua leaves out is undefined for a required parameter', () => {
  assert.match(code('inst.components.combat:SetRetargetFunction(nil)'), /SetRetargetFunction\(undefined, undefined\);/);
});

test('a public field is assigned, and a private or unknown member keeps its hole', () => {
  const output = code(
    `inst.components.edible.hungervalue = 12.5
    inst.components.edible.foodtype = FOODTYPE.MEAT
    inst.components.workable.workleftState = 1
    inst.components.workable:NoSuchMethod(1)`,
  );
  assert.match(output, /\ninst\.components\.edible\.hungervalue = 12\.5;/);
  assert.match(output, /\ninst\.components\.edible\.foodtype = TODO<string>;/);
  assert.doesNotMatch(output, /workleftState|NoSuchMethod/);
});

test('a callback is named when its parameters and result fit', () => {
  const output = code(
    `inst.components.workable:SetOnFinishCallback(onhammered)
    inst.components.workable:SetOnWorkCallback(function(inst, worker) inst:AddTag("hit") end)
    inst.components.combat:SetKeepTargetFunction(keeps)
    inst.components.combat:SetKeepTargetFunction(names)`,
    `local function onhammered(inst, worker) inst:AddTag("hammered") end
    local function keeps(inst, target) return true end
    local function names(inst, target) return "no" end`,
  );
  assert.match(output, /SetOnFinishCallback\(onhammered\);/);
  assert.match(output, /\};\ninst\.components\.workable\.SetOnWorkCallback\(callback_\w+\);/);
  assert.match(output, /SetKeepTargetFunction\(keeps\);/);
  assert.doesNotMatch(output, /SetKeepTargetFunction\(names\)/);
});

test('lengths keep a hole for the port to convert', () => {
  const output = code(
    `inst.components.combat:SetRange(3)
    inst.components.lootdropper.min_speed = 2`,
  );
  assert.doesNotMatch(output, /SetRange\(3|min_speed = 2/);
});

test('a component that a condition found missing keeps its hole, which TS has narrowed to never', () => {
  const output = code('if inst.components.health == nil then inst.components.health:SetMaxHealth(5) end');
  assert.doesNotMatch(output, /SetMaxHealth/);
});

test('a local whose name is only a string or a property afterwards is marked as unused', () => {
  const output = code('local grow = 2 inst.components.timer:StopTimer("grow")');
  assert.match(output, /let grow = 2;\nvoid \[grow\];/);
});

test('a field of a component is read in a condition, with the value of a signal and the null of a getter', () => {
  const output = code(`inst:AddComponent("prototyper") inst:AddComponent("inventoryitem")
    if inst.components.workable.workleft <= 3 and inst.components.prototyper.on then inst:AddTag("a") end
    if inst.components.inventoryitem.owner == nil then inst:AddTag("b") end
    if inst.components.inventoryitem.owner then inst:AddTag("c") end
    local owner = inst.components.inventoryitem.owner
    if owner ~= nil then inst:AddTag("d") end`);
  assert.match(output, /\.workable\.workleft\.value <= 3 &&\n\s*inst\.components\.prototyper!?\.on\n/);
  assert.match(output, /\.inventoryitem\.owner === null\n/);
  assert.match(output, /\.inventoryitem\.owner !== null\n/);
  // Code in scope tests a name for undefined.
  assert.doesNotMatch(output, /owner = inst\.components\.inventoryitem\.owner;/);
});

test('a component that any entity may have is called, but not with the children of one prefab', () => {
  const output = emitPrefabScaffold(
    `local function OnHit(inst, other)
      if other.components.homeseeker ~= nil and other.components.homeseeker.home ~= nil then
        other.components.childspawner:StopSpawning()
        other.components.childspawner.childreninside = 0
        other.components.childspawner:GoHome(inst)
      end
    end
    local function fn()
      local inst = CreateEntity()
      inst:AddComponent("homeseeker")
      inst:ListenForEvent("onhit", function(inst, data) OnHit(inst, inst) end)
      return inst
    end
    return Prefab("newthing", fn)`,
    'prefabs/newthing.lua',
    { luaRoot: undefined },
  );
  assert.match(output, /\.components\.homeseeker!?\.home !== undefined/);
  assert.match(output, /\n\s*other\.components\.childspawner!\.StopSpawning\(\);/);
  assert.match(output, /\n\s*other\.components\.childspawner!\.childreninside = 0;/);
  assert.doesNotMatch(output, /^[^/\n]*childspawner!?\.GoHome/m);
  // TS infers the Home that PrefabInstance declares from it (construction-check.mjs).
  assert.match(output, /addComponent\(inst, "homeseeker", HomeSeeker\);/);
});

test('the home of a homeseeker is an entity, whose components are tested and called', () => {
  const output = emitPrefabScaffold(
    `local function OnAttacked(inst, data)
      local home = inst.components.homeseeker ~= nil and inst.components.homeseeker.home or nil
      if home ~= nil and home.components.pickable ~= nil and home.components.pickable:CanBePicked() then
        return
      end
      return inst.components.homeseeker.home:IsValid()
    end
    local function fn()
      local inst = CreateEntity()
      inst:ListenForEvent("attacked", OnAttacked)
      return inst
    end
    return Prefab("newthing", fn)`,
    'prefabs/newthing.lua',
    { luaRoot: undefined, stateDrafts: true },
  );
  assert.match(output, /State: component call Pickable\.CanBePicked\(\)/);
  assert.match(output, /let home = TODO<PrefabInstance \| undefined>/);
  assert.match(output, /JS draft: return inst\.components\.homeseeker!\.home!\.isValid\(\);/);
  assert.match(output, /\n\s*home\.components\.pickable !== undefined\n/);
  assert.match(output, /\n\s*home\.components\.pickable!\.CanBePicked\(\)\n/);
});

test('a field that the type of an entity picks from the class is read and set, and one that it leaves out is a hole', () => {
  const output = emitPrefabScaffold(
    `local function Accept(inst, item)
      if item.components.equippable ~= nil and item.components.equippable.equipslot == "head" then return true end
      item.components.fueled.accepting = true
      item.components.fueled.rate = item.components.fueled.rate + 1
      return item.components.equippable.dapperfn ~= nil
    end
    local function fn()
      local inst = CreateEntity()
      inst:AddComponent("trader")
      inst.components.trader:SetAcceptTest(Accept)
      return inst
    end
    return Prefab("newthing", fn)`,
    'prefabs/newthing.lua',
    { luaRoot: undefined },
  );
  assert.match(output, /item\.components\.equippable!?\.equipslot === "head"/);
  assert.match(output, /\n\s*item\.components\.fueled!\.accepting = true;/);
  assert.match(output, /\n\s*item\.components\.fueled!\.rate = item\.components\.fueled!\.rate \+ 1;/);
  assert.doesNotMatch(output, /^[^/\n]*equippable!?\.dapperfn/m);
});
