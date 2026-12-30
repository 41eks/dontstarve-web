import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitSourceScaffold, emitStickHeadScaffold } from './stickhead-scaffold.mjs';
import { emitStateScaffold } from './state-scaffold.mjs';
import { analyzeState } from './state-analysis.mjs';
import { COMPONENT_QUERIES, stateAPI, stateField } from './state-api.mjs';
import { componentClass, componentMethod } from './ts-components.mjs';

const options = { stateDrafts: true };
const file = 'components/propagator.lua';
const drafts = text =>
  text
    .split('\n')
    .filter(line => line.includes('// JS draft:'))
    .join('\n');

test('typed snapshots, derived lengths and captured assignments use the owning component', () => {
  const source = `local Propagator = Class(function(self, inst)
  self.inst = inst
  self.currentheat = 0
end)
function Propagator:Tick(dt)
  local prop_range = TheWorld.state.isspring and self.propagaterange * TUNING.SPRING_FIRE_RANGE_MOD or self.propagaterange
  local prop_range_sq = prop_range * prop_range
  local heat = self.currentheat
  local function change() heat = heat + 1 end
  if self.spreading then
    local heat = 2
    self.currentheat = self.currentheat + heat
  end
  self.spreading = self.acceptsheat or self.damages
  self.flashpoint = 0
end
return Propagator`;
  const { sites } = analyzeState(source, file);
  assert.equal(stateField('Propagator.flashpoint').write, undefined);
  assert.equal(sites.find(s => s.expression === 'prop_range_sq').unit, 'dst²');
  const [outer, shadow] = sites.filter(s => s.expression === 'heat' && s.access === 'bind');
  assert.ok(outer.reassigned && outer.captured);
  assert.ok(!shadow.reassigned);
  const text = emitComponentScaffold(source, file, options);
  const notes = drafts(text);
  assert.match(notes, /const prop_range: number = this.propagationRange.value;/);
  assert.match(notes, /const prop_range_sq: number = \(prop_range \* prop_range\);/);
  assert.match(notes, /let heat = this.currentheat.value;/);
  assert.match(text, /\n\s*let _heat: number = 2;/);
  assert.match(notes, /this.currentheat.set\(\(this.currentheat.value \+ _heat\)\);/);
  assert.match(notes, /this.spreading.set\(\(this.acceptsheat \|\| this.damages\)\);/);
  assert.doesNotMatch(text, /this\.(flashpoint|currentheat) =/);
  assert.doesNotMatch(
    drafts(emitComponentScaffold(source.replace('Tick(dt)', 'Tick(TheWorld)'), file, options)),
    /const prop_range:/,
  );
  assert.doesNotMatch(emitComponentScaffold(source, file, { stateHints: true }), /this.currentheat.set/);
});

test('world coordinates expand once, scalar contexts take x and incompatible units keep the hole', () => {
  const source = `local function fn(inst, target)
  local position = 2
  local x, y, z = inst.Transform:GetWorldPosition()
  local first = inst.Transform:GetWorldPosition()
  target.Transform:SetPosition(x, y, z)
  target.Transform:SetPosition(2, 0, 3)
  target.Transform:SetPosition(inst.Transform:GetWorldPosition())
  local bad = math.max(inst.Transform:GetWorldPosition())
  target:PushEvent("bad", inst.Transform:GetWorldPosition())
  local invalid = x + inst.components.propagator.propagaterange
  target.Transform:SetPosition(x + 1, 0, z)
  local mixed = math.max(x, 3)
  target.Transform:SetPosition(inst:GetPosition(), 0, z)
  return inst.Transform:GetWorldPosition()
end`;
  const { sites } = analyzeState(source, 'prefabs/example.lua');
  assert.equal(stateAPI('Transform', 'GetWorldPosition').result.arity, 3);
  for (const name of ['x', 'y', 'z', 'first']) {
    const { valueType, unit } = sites.find(s => s.expression === name);
    assert.deepEqual([valueType, unit], ['number', 'world']);
  }
  const text = emitPrefabScaffold(source, 'prefabs/example.lua', options);
  const notes = drafts(text);
  assert.match(text, /\nlet \{ x, y, z \} = inst.getPosition\(\);/);
  assert.match(notes, /const first: number = inst.getPosition\(\).x;/);
  assert.match(text, /\ntarget.setPosition\(x, y, z\);/);
  assert.match(notes, /target.setPosition\(dstUnitsToWorld\(2\), 0, dstUnitsToWorld\(3\)\);/);
  assert.match(text, /\ntarget.copyPosition\(inst.getPosition\(\)\);/);
  assert.doesNotMatch(notes, /bad|invalid|mixed|setPosition\(inst|x \+ 1|return/);
  assert.match(text, /return TODO<FnTypeUnknown>\(14\);/);
});

test('private setters stay inside the class and getters do not draft a recursive call', () => {
  const source = `local Burnable = Class(function(self, inst)
  self.burning = false
end)
function Burnable:IsBurning() return self.burning end
function Burnable:Ignite()
  self.burning = true
  self.smoldering = false
  self.task = self.inst:DoTaskInTime(2, function() end)
end
return Burnable`;
  const text = emitComponentScaffold(source, 'components/burnable.lua', options);
  assert.match(text, /this.SetBurning\(true\);/);
  assert.match(text, /this.SetSmoldering\(false\);/);
  assert.match(text, /return this.burning.value;/);
  assert.doesNotMatch(drafts(text), /return this.IsBurning/);
  assert.match(drafts(text), /this\.task = this\.inst\.DoTaskInTime\(2, callback_L8C41\);/);
  assert.match(text, /State: task call EntityScript.DoTaskInTime/);
  assert.match(text, /TODO<void>\(8\);/);
  const other = `local function fn(inst)
  if inst.components.burnable ~= nil then
    inst.components.burnable.burning = true
    local hot = inst.components.burnable.burning
    local cap = inst.components.propagator.heat_this_update
  end
end`;
  const scaffold = emitPrefabScaffold(other, 'prefabs/example.lua', options);
  assert.match(scaffold, /^\s*inst.components.burnable !== undefined$/m);
  const notes = drafts(scaffold);
  assert.match(scaffold, /^\s*let hot = inst\.components\.burnable!?\.burning\.value;$/m);
  assert.doesNotMatch(notes, /SetBurning|burning =|heat_this_update/);
});

test('unresolved side effects, shadowed builtins and references to omitted locals do not get syntax drafts', () => {
  const source = `local function fn(inst, math)
  local anim = inst.AnimState
  local duration = anim:GetCurrentAnimationLength()
  anim:PlayAnimation("idle")
  local fx = mysteryfx("smoke")
  fx.AnimState:PlayAnimation("bad")
  local result = math.max(duration, 1)
  local temp = 0
  temp = mystery()
  temp = temp + 1
  inst.Light:SetRadius(temp)
  inst:AddTag(mystery())
  local value = inst:PushEvent("change")
  local other = inst.components.Light:IsEnabled()
  inst:PushEvent("done")
end`;
  const file = 'prefabs/example.lua';
  const text = emitPrefabScaffold(source, file, options);
  const notes = drafts(text);
  assert.match(notes, /const duration: number = anim.GetCurrentAnimationLength\(\)/);
  assert.match(notes, /anim.PlayAnimation\("idle"\)/);
  assert.match(text, /\ninst\.PushEvent\("done"\);/);
  assert.doesNotMatch(notes, /bad|fx|mystery|Math|result|temp \+|SetRadius|change|IsEnabled/);
  assert.match(text, /Lua 12: inst:AddTag\(mystery\(\)\)/);
  assert.match(text, /\ninst\.addTag\(TODO<string>\(12\)\);/);
  assert.equal(analyzeState(source, file).sites.find(s => s.expression === 'duration').unit, 'seconds');
});

test('AnimState:SetScale scales the art and Transform:SetScale the entity, each with its own draft', () => {
  const source = `local function fn(inst)
  inst.AnimState:SetScale(-1, 1)
  inst.Transform:SetScale(2, 2, 2)
end`;
  const file = 'prefabs/example.lua';
  const owners = analyzeState(source, file)
    .sites.filter(site => site.api)
    .map(site => site.owner);
  assert.deepEqual(owners, ['AnimState.scale', 'Transform.scale']);
  assert.equal(stateAPI('AnimState', 'SetScale').tsOwner, 'InstanceAnimState.SetScale');
  const output = emitPrefabScaffold(source, file, options);
  assert.match(output, /\ninst.AnimState.SetScale\(-1, 1\);/);
  assert.match(output, /\ninst.setScale\(2, 2, 2\);/);
});

test('a required module function calls its TS export, and a guarded record field reads through ?. and ??', () => {
  const source = `local cooking = require("cooking")
local Stewer = Class(function(self, inst)
  self.inst = inst
end)
function Stewer:Harvest(other)
  local recipe = cooking.GetRecipe(self.inst.prefab, self.product)
  local stacksize = recipe and recipe.stacksize or 1
  if stacksize > 1 then
    print(stacksize)
  end
  local perish = recipe and recipe.cookpot_perishtime or 0
  local wrong = recipe and other.stacksize or 1
  local named = recipe and recipe.foodtype or 1
  local result = cooking.CalculateRecipe(self.inst.prefab, {})
end
function Stewer:Shadowed(require)
  local cooking = require("cooking")
  local recipe = cooking.GetRecipe(self.inst.prefab, self.product)
end
return Stewer`;
  const file = 'components/stewer.lua';
  const call = analyzeState(source, file).sites.find(site => site.api === 'cooking.GetRecipe');
  assert.equal(call.kind, 'module');
  assert.equal(call.tsOwner, 'GetRecipe (packages/componets/src/cooking.ts)');
  const text = emitComponentScaffold(source, file, options);
  const notes = drafts(text);
  assert.equal(notes.match(/const recipe = GetRecipe\(this.inst.prefab, this.product\);/g).length, 1);
  assert.match(notes, /const stacksize: number = \(recipe\?.stacksize \?\? 1\);/);
  assert.match(text, /\nstacksize > 1\n/);
  // An unregistered field or function, another table's field and a default of another type keep their holes.
  assert.doesNotMatch(notes, /perish|wrong|named|CalculateRecipe|result/);
});

test('ported component methods draft as statements, and only registered queries inside expressions', () => {
  const source = `local function fn(inst)
  local x, y, z = inst.Transform:GetWorldPosition()
  inst.components.container:Close()
  inst.components.container:SetNumSlots(4)
  inst.components.container:SetNumSlots()
  inst.components.container:SetNumSlots(4, 5)
  inst.components.container:SetNumSlots(x)
  inst.components.container:watchOpeners()
  inst.components.container:LuaOnlyMethod()
  local count = inst.components.container:NumItems()
  if inst.components.container:IsFull() then
    inst.components.container:DropEverything()
  end
end`;
  const file = 'prefabs/example.lua';
  const close = analyzeState(source, file).sites.find(site => site.api === 'Container:Close');
  assert.equal(close.kind, 'component');
  assert.equal(close.tsOwner, 'Container.Close (packages/componets/src/container.ts)');
  const notes = drafts(emitPrefabScaffold(source, file, options));
  assert.match(notes, /inst.components.container!.Close\(\);/);
  assert.match(notes, /inst.components.container!.SetNumSlots\(4\);/);
  assert.match(notes, /inst.components.container!.IsFull\(\)/);
  // Too few or too many arguments, a length, a private method, a method TS lacks and a query nobody registered.
  assert.equal(notes.match(/SetNumSlots/g).length, 1);
  assert.doesNotMatch(notes, /watchOpeners|LuaOnlyMethod|NumItems|count/);
  // A component's own methods draft on `this`, private ones included.
  const own = `local Container = Class(function(self, inst) self.inst = inst end)
function Container:Tidy()
  self:watchOpeners()
  self:Close()
end
return Container`;
  const ownNotes = drafts(emitComponentScaffold(own, 'components/container.lua', options));
  assert.match(ownNotes, /this.watchOpeners\(\);/);
  assert.match(ownNotes, /this.Close\(\);/);
});

test('registered component queries match their ported TS methods', () => {
  for (const [component, method, valueType] of COMPONENT_QUERIES) {
    const ts = componentMethod(component, method);
    assert.ok(ts, `${component}.${method} has no TS method`);
    assert.equal(ts.required, 0, `${component}.${method} takes arguments`);
    assert.ok(!ts.private, `${component}.${method} is private`);
    assert.equal(ts.returnType, valueType, `${component}.${method} returns ${ts.returnType}`);
  }
  assert.equal(componentClass('container').className, 'Container');
  assert.equal(componentMethod('Container', 'Close').accepted, 1);
  assert.equal(componentClass('nosuchcomponent'), undefined);
});

test('spawning a prefab at an entity goes through its world services, with holes for what is not known', () => {
  const source = `local function OnGoingHome(inst)
  SpawnPrefab("impact").Transform:SetPosition(inst.Transform:GetWorldPosition())
  SpawnPrefab("impact").Transform:SetPosition(1, 0, 2)
  local id = mystery()
  SpawnPrefab(id).Transform:SetPosition(inst.Transform:GetWorldPosition())
  SpawnPrefab("impact").Transform:SetPosition(TheWorld.Map:GetTileCenterPoint(1, 2))
end`;
  const file = 'prefabs/frog.lua';
  const text = emitPrefabScaffold(source, file, options);
  // The lengths 1 and 2 have no draft.
  assert.equal(drafts(text), '// JS draft: SpawnPrefab(id, inst.getPosition());');
  assert.match(text, /\nSpawnPrefab\("impact", inst.getPosition\(\)\);/);
  assert.match(text, /\nSpawnPrefab\(TODO<string>\(5\), inst.getPosition\(\)\);/);
  assert.match(text, /\nSpawnPrefab\("impact", TODO<Vector3>\(6\)\);/);
});

test('CreateEntity() declares the inst the rest of fn drafts on, and SetPrefabName maps to the same method', () => {
  const source = `local function fn()
  local inst = CreateEntity()
  inst.AnimState:SetBank("frog")
  inst:AddTag("animal")
  inst:SetPrefabName("frog")
  local named = CreateEntity("debug name")
  named:AddTag("fx")
  return inst
end`;
  const output = emitPrefabScaffold(source, 'prefabs/frog.lua', options);
  const notes = drafts(output);
  assert.match(output, /\nlet inst = CreateEntity\(world\);\n/);
  assert.match(output, /\ninst.AnimState.SetBank\("frog"\);/);
  assert.match(output, /\ninst.addTag\("animal"\);/);
  assert.match(output, /\ninst.SetPrefabName\("frog"\);/);
  // The display-name argument is not ported, so that entity and its uses keep their holes.
  assert.doesNotMatch(notes, /named|debug name|"fx"/);
});

test('a same-name public function is code with the radius of its collider in DST units, and notes say where handle calls go', () => {
  const source = `local function onhaunt(inst) return true end
local function fn()
  local inst = CreateEntity()
  inst.entity:AddTransform()
  inst.Transform:SetFourFaced()
  MakeCharacterPhysics(inst, 1, .3)
  MakeHauntableLaunch(inst)
  AddHauntableCustomReaction(inst, onhaunt)
  return inst
end`;
  const output = emitPrefabScaffold(source, 'prefabs/frog.lua', options);
  const notes = drafts(output);
  assert.match(output, /\nMakeCharacterPhysics\(inst, 1, 0\.3\);/);
  assert.doesNotMatch(output, /dstUnitsToWorld/);
  // A callback argument keeps the hole: the TS signature decides its parameters.
  assert.doesNotMatch(notes, /AddHauntableCustomReaction/);
  assert.match(output, /\ninst\.AddTransform\(\);/);
  assert.match(notes, /inst\.SetFourFaced\(\);/);
});

test('single selectors, profile functions and State callbacks use state drafts only when requested', () => {
  const source = 'local function fn(inst) local flag = inst:HasTag("hot") inst:Unknown() end';
  for (const text of [
    emitSourceScaffold(source, file, 'fn', [], options),
    emitStickHeadScaffold(source, 'prefabs/example.lua', 'fn', options),
    emitStateScaffold(
      'local idle = State{name="idle", onenter=function(inst) local flag = inst:HasTag("hot") inst:Unknown() end}',
      'stategraphs/SGexample.lua',
      'State:idle',
      [],
      options,
    ),
  ]) {
    assert.match(text, /State: engine-retained read Entity.tags/);
    // A known entity's query is code; without its type it stays a draft beside the hole.
    assert.match(text, /^\s*(?:\/\/ JS draft: const flag: boolean|let flag) = inst.hasTag\(["']hot["']\);/m);
    assert.doesNotMatch(drafts(text), /Unknown/);
  }
});

test('sound calls are presentation, named playback is a boolean read and creation is lifecycle', () => {
  const source = `local function ondeploy(inst, pt, deployer)
    inst.entity:AddSoundEmitter()
    if deployer.SoundEmitter ~= nil then
      deployer.SoundEmitter:PlaySound("dontstarve/common/plant")
    end
    local sound = inst.SoundEmitter
    local playing = sound:PlayingSound("loop")
    sound:SetParameter("loop", "speed", 1)
    sound:KillSound("loop")
    sound:PlaySound("extra", nil, 1, sideEffect())
    inst.components.example:PlaySound("unknown")
  end`;
  const file = 'prefabs/example.lua';
  const { sites } = analyzeState(source, file);
  assert.deepEqual(
    sites.filter(s => s.api).map(s => s.kind),
    ['lifecycle', ...Array(5).fill('presentation'), 'unknown'],
  );
  const output = emitPrefabScaffold(source, file, options);
  const notes = drafts(output);
  assert.match(output, /\ninst.AddSoundEmitter\(\);/);
  assert.match(output, /\ndeployer.SoundEmitter!.PlaySound\("dontstarve\/common\/plant"\);/);
  assert.match(notes, /const playing: boolean = sound.PlayingSound\("loop"\)/);
  assert.match(notes, /sound.SetParameter\("loop", "speed", 1\)/);
  assert.match(notes, /sound.KillSound\("loop"\)/);
  assert.doesNotMatch(notes, /extra|unknown/);
});

test('only known network handles get local port notes, even across callbacks', () => {
  const source = `local function fn(inst)
    inst.entity:AddNetwork()
    inst.entity:SetPristine()
    inst.entity:SetCanSleep(false)
    inst.flag = net_bool(inst.GUID, "flag")
    local event = net_event(inst.GUID, "pulse")
    event:push()
    local dedicated = TheNet:IsDedicated()
  end
  local function update(inst, other)
    local flag = inst.flag
    flag:set(true)
    flag:set_local(false)
    return flag:value()
  end
  local function shadow(inst, TheNet, net_bool)
    TheNet:IsDedicated()
    local flag = net_bool()
    flag:set(1)
    inst.components.test:value()
  end`;
  const file = 'prefabs/example.lua';
  const calls = analyzeState(source, file).sites.filter(s => s.api);
  assert.deepEqual(
    calls.map(s => s.kind),
    ['network', 'network', 'lifecycle', ...Array(5).fill('network'), 'unknown', 'unknown', 'unknown'],
  );
  const output = emitPrefabScaffold(source, file, options);
  assert.match(output, /skip replication in single-player/);
  assert.match(output, /local write without dirty notification/);
  assert.match(drafts(output), /const dedicated: boolean = false/);
  assert.doesNotMatch(drafts(output), /flag|Network|Pristine|SetCanSleep|TheNet/);
});

test('component helpers resolve netvars against the declared Class spelling', () => {
  const source = `local function dirty(inst)
    local self = inst.components.aoecharging
    return self.enabled:value()
  end
  local AOECharging = Class(function(self, inst)
    self.enabled = net_bool(inst.GUID, "enabled")
  end)
  local function update(self) self.enabled:set(true) end`;
  const sites = analyzeState(source, 'components/aoecharging.lua').sites;
  assert.deepEqual(
    sites.filter(s => s.api).map(s => s.api),
    ['netvar:value', 'netvar:set'],
  );
});

test('sg uses the shared method names and the callback receiver', () => {
  const source = `local function update(inst)
    local graph = inst.sg
    local elapsed = graph:GetTimeInState()
    local allowed = graph:HasAnyStateTag("idle", "busy")
    if inst.sg:HasStateTag("busy") then
      graph:GoToState("idle")
    end
    graph:HandleEvent("attack")
    inst.components.sg:GoToState("unknown")
  end`;
  const output = emitPrefabScaffold(source, 'prefabs/example.lua', options);
  const notes = drafts(output);
  assert.match(notes, /const elapsed: number = graph.GetTimeInState\(\);/);
  assert.match(notes, /const allowed: boolean = graph.hasAnyStateTag\("idle", "busy"\)/);
  // Known without a hole, so it is code instead of a draft.
  assert.match(output, /\ninst.sg!.hasStateTag\("busy"\)\n/);
  assert.match(notes, /graph.goToState\("idle"\)/);
  assert.match(notes, /graph.handleEvent\("attack"\)/);
  assert.doesNotMatch(notes, /unknown/);
  const state = 'local idle = State{name="idle", onenter=function(inst) inst.sg:GoToState("walk") end}';
  assert.match(
    emitStateScaffold(state, 'stategraphs/SGexample.lua', 'State:idle', [], options),
    /\ninst\.sg\.goToState\("walk"\);/,
  );
});

test('entity queries preserve world units and leave factories and subscriptions for the owner', () => {
  const source = `local function fn(inst, target, radius)
    local sleeping = inst:IsAsleep()
    local hidden = inst:IsInLimbo()
    local near = inst:IsNear(target, 3)
    local size = target:GetPhysicsRadius(2)
    local alsoNear = inst:IsNear(target, size)
    local distance = inst:GetDistanceSqToInst(target)
    local point = target:GetPosition()
    local dsq = inst:GetDistanceSqToPoint(point)
    local triplet = inst:GetDistanceSqToPoint(target.Transform:GetWorldPosition())
    local wrong = distance < 4
    local unknown = inst:IsNear(target, radius)
    local coords = inst:GetDistanceSqToPoint(1, 0, 2)
    local name = inst:GetSkinName()
    inst:SetStateGraph("SGtest")
    inst:WatchWorldState("isday", OnDay)
    inst:ClearStateGraph()
  end`;
  const file = 'prefabs/example.lua';
  const output = emitPrefabScaffold(source, file, options);
  const notes = drafts(output);
  assert.match(notes, /const sleeping: boolean = inst.IsAsleep\(\)/);
  assert.match(notes, /const hidden: boolean = inst.inlimbo/);
  assert.match(notes, /inst.IsNear\(target, dstUnitsToWorld\(3\)\)/);
  assert.match(notes, /target.getPhysicsRadius\(dstUnitsToWorld\(2\)\)/);
  assert.match(notes, /inst.IsNear\(target, size\)/);
  assert.match(notes, /inst.GetDistanceSqToPoint\(point\)/);
  assert.match(notes, /inst.GetDistanceSqToPoint\(target.getPosition\(\)\)/);
  assert.match(notes, /const name: string \| undefined = inst.skinId/);
  assert.match(notes, /inst.ClearStateGraph\(\)/);
  assert.match(output, /State: lifecycle call EntityScript.WatchWorldState/);
  assert.doesNotMatch(notes, /SetStateGraph|WatchWorldState|coords|unknown|wrong/);
  assert.equal(analyzeState(source, file).sites.find(s => s.expression === 'distance').unit, 'world²');
});

test('engine handles separate declarations from adapters and move the transform before teleporting', () => {
  const source = `local function fn(inst, target)
    local hadMap = inst.MiniMapEntity ~= nil
    local hadPhysics = inst.Physics ~= nil
    inst.entity:AddMiniMapEntity()
    inst.MiniMapEntity:SetIcon("plant.png")
    inst.entity:AddDynamicShadow()
    inst.DynamicShadow:SetSize(2, 1)
    inst.Transform:SetSixFaced()
    inst.AnimState:SetLayer(LAYER_BACKGROUND)
    inst.AnimState:SetSymbolLightOverride("glow", 1)
    inst.AnimState:SetSymbolMultColour("glow", 1, 1, 1, .6)
    local frames = inst.AnimState:GetCurrentAnimationNumFrames()
    inst.entity:AddPhysics()
    inst.Physics:SetCollisionMask(COLLISION.WORLD, COLLISION.CHARACTERS)
    inst.Physics:SetCapsule(1, 2)
    inst.Physics:Teleport(3, 0, 4)
    inst.Physics:Teleport(target.Transform:GetWorldPosition())
    inst.Physics:SetCollisionCallback(OnHit)
    inst.components.Physics:Teleport(3, 0, 4)
  end`;
  const file = 'prefabs/example.lua';
  const output = emitPrefabScaffold(source, file, options);
  const notes = drafts(output);
  assert.match(output, /\ninst.minimap.SetIcon\("plant.png"\)/);
  assert.match(output, /\ninst.AnimState.SetSymbolLightOverride\("glow", 1\)/);
  assert.match(output, /\ninst.AnimState.SetSymbolMultColour\("glow", 1, 1, 1, 0.6\)/);
  assert.match(notes, /inst.physics.SetCollisionMask\(COLLISION.WORLD, COLLISION.CHARACTERS\)/);
  assert.match(output, /\ninst.physics.SetCapsule\(1, 2\);/);
  assert.match(notes, /inst.setPosition\(dstUnitsToWorld\(3\), 0, dstUnitsToWorld\(4\)\); inst.physics.Teleport\(\)/);
  assert.match(notes, /inst.copyPosition\(target.getPosition\(\)\); inst.physics.Teleport\(\)/);
  assert.doesNotMatch(notes, /hadMap|hadPhysics|SetLayer|SetSize|OnHit|components.Physics/);
  assert.match(notes, /const frames: number = inst.sprite.numFrames/);
  assert.match(output, /State: engine-retained write DynamicShadow.size/);
  assert.match(output, /State: engine-retained write Transform.facing/);
  assert.equal(analyzeState(source, file).sites.find(s => s.expression === 'frames').unit, 'frames');
});

test('drafts reads of retained fields by their TS declaration, and no write', () => {
  const source = `local Armor = Class(function(self, inst) self.inst = inst end)
function Armor:Check(other)
  if self.condition <= 0 then return self.maxcondition end
  if self.weakness ~= nil then return self.condition < self.maxcondition end
  if other.components.combat.unportedfield == 1 then return true end
  if self.inst.inlimbo then return false end
  self.condition = 0
end
return Armor`;
  const text = emitComponentScaffold(source, 'components/armor.lua', { stateDrafts: true });
  // A signal, a plain getter, and a field the port does not declare.
  assert.match(text, /\/\/ JS draft: \(this\.condition\.value <= 0\)\nTODO<number>\(3\) <= 0/);
  assert.match(text, /\/\/ JS draft: return this\.maxcondition;/);
  assert.match(text, /\/\/ JS draft: \(this\.weakness !== undefined\)/);
  assert.match(
    text,
    /\/\/ JS draft: return \(this\.condition\.value < this\.maxcondition\);\nreturn TODO<number>\(4\) < TODO<number>\(4\);/,
  );
  assert.match(text, /\/\/ JS draft: this\.inst\.inlimbo\nTODO<boolean>\(6\)/);
  // Another component's undeclared field and a write keep their holes alone.
  assert.match(text, /TODO<unknown>\(5\) === 1/);
  assert.doesNotMatch(drafts(text), /unportedfield|condition = /);
});

test('a task field drafts Cancel through the class of the prefab, not through a list of field names', () => {
  const cancel = field => `if inst.${field} ~= nil then inst.${field}:Cancel() end`;
  const monkey = emitPrefabScaffold(
    `local function Forget(inst) end
    local function OnAttacked(inst, data)
      ${cancel('task')}
      inst.task = inst:DoTaskInTime(60, Forget)
      ${cancel('_harassovertask')}
      ${cancel('HasAmmo')}
      local pending = inst.task
      pending:Cancel()
      if inst.curious then Use() end
    end
    local function fn()
      local inst = CreateEntity()
      inst:AddComponent("health")
      inst:ListenForEvent("attacked", OnAttacked)
      return inst
    end
    return Prefab("monkey", fn)`,
    'prefabs/monkey.lua',
    options,
  );
  assert.match(monkey, /OnAttacked\(inst: MonkeyInstance/);
  assert.match(monkey, /State: task call Task\.Cancel\(\) → EntityTask\.Cancel\(\): void/);
  assert.match(drafts(monkey), /\(inst\.task !== undefined\)/);
  assert.match(drafts(monkey), /inst\.task!\.Cancel\(\);/);
  // MonkeyInstance alone says that this one is a task: the Lua here never assigns it.
  assert.match(drafts(monkey), /inst\._harassovertask!\.Cancel\(\);/);
  assert.match(drafts(monkey), /pending!\.Cancel\(\);/);
  assert.doesNotMatch(drafts(monkey), /HasAmmo.*Cancel/);
  // Its other fields read by name too: a plain boolean field of MonkeyInstance is code.
  assert.match(monkey, /^\s*inst\.curious$/m);
});

test('a task field of an unknown prefab goes by the entity classes, and a component task drafts whatever its TS type', () => {
  const emitFn = (body, name) => emitSourceScaffold(`local function fn(inst) ${body} end`, name, 'fn', [], options);
  const restart = field => `inst.${field}:Cancel() inst.${field} = inst:DoTaskInTime(1, print)`;
  assert.match(drafts(emitFn(restart('_curioustask'), 'brains/example.lua')), /inst\._curioustask!\.Cancel\(\);/);
  // No class declares it, or the classes disagree: some keep `task` private.
  for (const field of ['_notafieldtask', 'task']) {
    const text = emitFn(restart(field), 'brains/example.lua');
    assert.match(text, /State: task call Task\.Cancel/);
    assert.doesNotMatch(drafts(text), /Cancel/);
  }
  // A component's port may keep the task as another type: the draft is still what Lua writes.
  const stop = (name, file, field) =>
    emitSourceScaffold(
      `function ${name}:Stop()
        self.${field}:Cancel()
        self.${field} = self.inst:DoTaskInTime(1, print)
      end`,
      file,
      `${name}:Stop`,
      [],
      options,
    );
  assert.match(drafts(stop('Combat', 'components/combat.lua', 'retargettask')), /self\.retargettask!\.Cancel\(\);/);
  const timer = stop('Witherable', 'components/witherable.lua', 'task');
  assert.match(timer, /State: lua-retained read Witherable\.task: ComponentTimer/);
  assert.match(drafts(timer), /self\.task\.Cancel\(\);/);
});

test('what DoTaskInTime returns types the field or local that holds it, and drafts as its value', () => {
  const monkey = emitPrefabScaffold(
    `local function SetHarassPlayer(inst, player)
      inst._harassovertask = inst:DoTaskInTime(120, SetHarassPlayer, nil)
      local pending = inst:DoTaskInTime(1, SetHarassPlayer)
      pending:Cancel()
    end
    local function fn()
      local inst = CreateEntity()
      inst:DoTaskInTime(0, SetHarassPlayer)
      return inst
    end
    return Prefab("monkey", fn)`,
    'prefabs/monkey.lua',
    options,
  );
  assert.match(monkey, /write EntityScript\._harassovertask: EntityTask \| undefined = EntityTask$/m);
  assert.ok(
    drafts(monkey).includes('inst._harassovertask = inst.DoTaskInTime(120, inst => SetHarassPlayer(inst, undefined));'),
  );
  assert.match(drafts(monkey), /const pending = inst\.DoTaskInTime\(1, SetHarassPlayer\);/);
  assert.match(drafts(monkey), /pending\.Cancel\(\);/);

  const start = (name, field) =>
    emitSourceScaffold(
      `function ${name}:Start(tick) self.${field} = self.inst:DoPeriodicTask(1, tick) end
      function ${name}:Stop() self.${field} = nil end`,
      `components/${name.toLowerCase()}.lua`,
      `${name}:Start`,
      [],
      options,
    );
  // No port declares this field: the Lua alone types it.
  assert.match(start('Sleeper', '_notafieldtask'), /write Sleeper\._notafieldtask: EntityTask \| nil = EntityTask$/m);
  // The port keeps a ComponentTimer there: the draft follows the Lua, and the port adapts it.
  const timer = start('Witherable', 'task');
  assert.match(timer, /write Witherable\.task: .*ComponentTimer.* = EntityTask$/m);
  assert.match(drafts(timer), /self\.task = self\.inst\.DoPeriodicTask\(1, tick\);/);
});

test('a loop variable whose uses make it an entity drafts as one, and one whose uses do not stays unknown', () => {
  const body = `for i, v in ipairs(list) do
    if not v:HasTag("busy") then
      v.sg:HasStateTag("idle")
    end
  end
  for i, other in ipairs(others) do
    other.sg:HasStateTag("idle")
    other:Remove()
  end`;
  const source = `local function mark(inst, list, others)\n  ${body}\nend`;
  const output = emitPrefabScaffold(source, 'prefabs/example.lua', options);
  assert.match(output, /read Entity\.tags via HasTag\("busy"\) → PrefabInstance\.hasTag/);
  assert.match(drafts(output), /v\.sg!\.hasStateTag\("idle"\);/);
  // Remove is a method of other classes too, so it proves nothing.
  assert.match(output, /State: unknown call other:Remove\(\)/);
  assert.doesNotMatch(drafts(output), /other\.sg/);

  const state = `return StateGraph("x", { State{ name = "idle", onenter = function(inst, list, others)
  ${body}
end } }, {}, "idle")`;
  const scaffold = emitStateScaffold(state, 'stategraphs/SGexample.lua', 'State:idle', [], options);
  assert.match(drafts(scaffold), /v\.sg!\.hasStateTag\("idle"\);/);
});

test('TheSim:FindEntities drafts as the global TheSim, in world units', () => {
  const text = emitPrefabScaffold(
    `local RANGE = 6
local function onhit(inst, worker)
  local x, y, z = inst.Transform:GetWorldPosition()
  for i, v in ipairs(TheSim:FindEntities(x, y, z, 4, { "_combat" }, { "INLIMBO", "FX" })) do
    v:PushEvent("startle")
  end
  local pt = inst:GetPosition()
  local near = TheSim:FindEntities(pt.x, 0, pt.z, RANGE, nil, { "INLIMBO" })
  return #near
end
local function fn()
  local inst = CreateEntity()
  inst:AddComponent("workable")
  inst.components.workable:SetOnWorkCallback(onhit)
  return inst
end
return Prefab("zzfind", fn)`,
    'prefabs/zzfind.lua',
    options,
  );
  assert.match(
    drafts(text),
    /for \(let v of TheSim\.FindEntities\(x, y, z, dstUnitsToWorld\(4\), \["_combat"\], \["INLIMBO", "FX"\]\)\) \{/,
  );
  // A nil tag list is undefined.
  assert.match(
    drafts(text),
    /const near = TheSim\.FindEntities\(pt\.x, 0, pt\.z, dstUnitsToWorld\(RANGE\), undefined, \["INLIMBO"\]\);/,
  );
  // The type table reads FindEntities' result from its TS declaration: a loop over it has PrefabInstance elements.
  assert.match(text, /for \(let v of TODO<Iterable<PrefabInstance>>\(\d+\)\) \{/);
});

test('TheSim:CountEntities drafts as FindEntities does, as a number', () => {
  const output = emitPrefabScaffold(
    `local function Count(inst)
      local pt = inst:GetPosition()
      local near = TheSim:CountEntities(pt.x, 0, pt.z, 4, nil, { "INLIMBO" })
      return near
    end`,
    'prefabs/newthing.lua',
    { stateDrafts: true, luaRoot: undefined },
  );
  assert.match(output, /State: query read TheSim\.CountEntities/);
  assert.match(
    output,
    /const near: number = TheSim\.CountEntities\(pt\.x, 0, pt\.z, dstUnitsToWorld\(4\), undefined, \["INLIMBO"\]\);/,
  );
});

test('a `local self` drafts as the variable it is, in a module function and inside a method', () => {
  const text = emitComponentScaffold(
    `local function OnHealthErodeAway(inst)
  local self = inst.components.burnable
  self.fastextinguish = true
  self:KillFX()
  inst:DoTaskInTime(1, function() self:KillFX() end)
end
local function unknownSelf()
  self:KillFX()
end
local Burnable = Class(function(self, inst) self.inst = inst end)
function Burnable:Spread(other)
  self:KillFX()
  local self = other.components.burnable
  self.fastextinguish = true
end`,
    'components/burnable.lua',
    options,
  );
  // `inst` is an entity, so what its component gives is code.
  const [helper, unknown, rest] = text
    .replace(/^\/\/ (?!JS draft).*$/gm, '')
    .split(/^function unknownSelf|^class Burnable/m);
  assert.match(helper, /let self = inst\.components\.burnable;/);
  assert.match(helper, /self!?\.fastextinguish = true;/);
  assert.equal(helper.match(/self!?\.KillFX\(\);/g).length, 2);
  // A `self` that nothing declares has no JS form.
  assert.equal(drafts(unknown), '');
  assert.match(rest, /this\.KillFX\(\);[^]*self!?\.fastextinguish = true;/);
  assert.doesNotMatch(rest, /this\.fastextinguish/);
});

test('an empty table and its keys draft as what the uses in the file make the table', () => {
  const text = drafts(
    emitComponentScaffold(
      `local function fill(inst, targets, r)
  local grid = {}
  for dx = -r, r do
    local inner = grid[dx]
    if not inner then
      inner = {}
      grid[dx] = inner
    end
    inner[dx] = { ent = inst }
  end
  local hit = {}
  inst:AddTag("filled")
  hit[inst] = true
  hit[inst] = nil
  local was = hit[inst]
  local named = {}
  named.first = 1
  named["second"] = nil
  local slots = {}
  for i = 1, r do slots[i] = inst end
  local both = {}
  both[1] = inst
  both.name = "x"
  local unused = {}
  local list = {}
  list[1] = inst
  return #list
end
local Example = Class(function(self, inst) self.inst = inst end)`,
      'components/example.lua',
      options,
    ),
  );
  assert.match(text, /const grid = \{\};/);
  // `inner` holds what the grid does, so the keys of either say what both are.
  assert.match(text, /let inner = grid\[dx\];/);
  assert.match(text, /[^ ]* inner = \{\};\n.*grid\[dx\] = inner;/);
  assert.match(text, /const hit = new Map\(\);/);
  assert.match(text, /hit\.set\(inst, true\);\n.*hit\.delete\(inst\);\n.*const was = hit\.get\(inst\);/);
  assert.match(text, /const named = \{\};/);
  assert.match(text, /delete named\["second"\];/);
  // Keys that count from 1 may be those of a list or not, and a list's own keys count from 0 in TS.
  assert.doesNotMatch(text, /slots|both =|unused|list\[/);
});

test('a table field that the port declares drafts as its declared collection', () => {
  const text = drafts(
    emitComponentScaffold(
      `local RainDome = Class(function(self, inst)
  self.inst = inst
  self.targets = {}
end)
function RainDome:Track(target)
  self.targets[target] = true
  self.targets[target] = nil
end`,
      'components/raindome.lua',
      options,
    ),
  );
  assert.match(text, /this\.targets = new Set\(\);/);
  assert.match(text, /this\.targets!?\.add\(target\);/);
  assert.match(text, /this\.targets!?\.delete\(target\);/);
});

test('a call of a component method that TS lacks says so, and drafts when the component is not ported', () => {
  const root = mkdtempSync(join(tmpdir(), 'unported-'));
  try {
    mkdirSync(join(root, 'components'));
    writeFileSync(
      join(root, 'components/examplemount.lua'),
      `local ExampleMount = Class(function(self, inst) self.inst = inst; self.riding = false end)
function ExampleMount:Mount() self.riding = true end
function ExampleMount:IsRiding() return self.riding end
function ExampleMount:Near(range) return self.riding end
return ExampleMount`,
    );
    const source = `local function f(inst, other)
  local mounted = inst.components.examplemount ~= nil and inst.components.examplemount:IsRiding()
  if inst.components.examplemount:Near(function() end) then other:Remove() end
  inst.components.health:NoSuchMethod()
end`;
    const output = emitPrefabScaffold(source, 'prefabs/example.lua', { ...options, luaRoot: root });
    assert.match(
      output,
      /State: no TS method examplemount:IsRiding\(\) \[Lua \(\): boolean\] \(component examplemount is not ported\)/,
    );
    assert.match(drafts(output), /inst\.components\.examplemount!\.IsRiding\(\)/);
    // A callback's form is the port's to settle.
    assert.doesNotMatch(drafts(output), /Near/);
    // The component is ported, without the method; a receiver of no known class stays unknown.
    assert.match(output, /State: no TS method health:NoSuchMethod\(\)(?!.*is not ported)/);
    assert.match(output, /State: unknown call other:Remove\(\)/);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('symbol overrides draft by the names in them, with the GUID as the entity id', () => {
  const source = `local function f(inst, owner, saddler, skin_build)
  owner.AnimState:OverrideSymbol("swap_object", "swap_axe", "swap_axe")
  owner.AnimState:OverrideSymbol("swap_saddle", saddler.swapbuild, saddler.swapsymbol)
  owner.AnimState:OverrideItemSkinSymbol("swap_object", skin_build, "swap_axe", inst.GUID, "swap_axe")
  owner.AnimState:OverrideItemSkinSymbol("swap_saddle", saddler.swapbuild, saddler.swapsymbol, saddler.skin_guid, "saddle_basic")
  owner.AnimState:OverrideSymbol("swap_object", nil, "swap_axe")
  owner.AnimState:OverrideSymbol("swap_object", 1, "swap_axe")
end`;
  const output = emitPrefabScaffold(source, 'prefabs/example.lua', options);
  assert.deepEqual(
    [...output.matchAll(/\/\/ JS draft: (.*)/g)].map(([, draft]) => draft),
    [
      'owner.AnimState.OverrideSymbol("swap_object", "swap_axe", "swap_axe");',
      'owner.AnimState.OverrideSymbol("swap_saddle", saddler.swapbuild, saddler.swapsymbol);',
      'owner.AnimState.OverrideItemSkinSymbol("swap_object", skin_build, "swap_axe", String(inst.entityId), "swap_axe");',
      'owner.AnimState.OverrideItemSkinSymbol("swap_saddle", saddler.swapbuild, saddler.swapsymbol, String(saddler.skin_guid), "saddle_basic");',
    ],
  );
});

test('a field write of an unported component says so and drafts, unless a setter, length or unknown value is in it', () => {
  const root = mkdtempSync(join(tmpdir(), 'unported-'));
  try {
    mkdirSync(join(root, 'components'));
    writeFileSync(
      join(root, 'components/exampleshelter.lua'),
      `local function onlevel(self, level) self.inst:PushEvent("level") end
local ExampleShelter = Class(function(self, inst) self.inst = inst; self.mounted = false; self.level = 1 end, nil, { level = onlevel })
return ExampleShelter`,
    );
    const source = `local function f(inst, other)
  inst.components.exampleshelter.mounted = false
  inst.components.exampleshelter.mounted = nil
  inst.components.exampleshelter.level = 2
  inst.components.exampleshelter.range = 4
  inst.components.exampleshelter.mounted = other.foo
  inst.components.exampleshelter.fn = function() end
  inst.components.health.nofadeout = true
end`;
    const output = emitPrefabScaffold(source, 'prefabs/example.lua', { ...options, luaRoot: root });
    assert.match(output, /write exampleshelter\.mounted: boolean \(component exampleshelter is not ported\)/);
    assert.doesNotMatch(output, /component [Hh]ealth is not ported/);
    assert.deepEqual(
      [...output.matchAll(/\/\/ JS draft: (.*exampleshelter.*)/g)].map(([, draft]) => draft),
      ['inst.components.exampleshelter!.mounted = false;', 'inst.components.exampleshelter!.mounted = undefined;'],
    );
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('the data of an EventHandler has the fields that EntityEventData declares, unless the function is called too', () => {
  const graph = extra => `local function onattack(inst, data)
  inst.sg:GoToState(not (data.target ~= nil and data.target:IsValid()) and "idle" or "attack")
end
${extra}
local events = { EventHandler("doattack", onattack) }
return StateGraph("example", {}, events, "idle")`;
  const emit = extra => emitSourceScaffold(graph(extra), 'stategraphs/SGexample.lua', 'onattack', [], options);
  assert.match(
    drafts(emit('')),
    /goToState\(\(!\(\(data\.target !== undefined\) && data\.target\.isValid\(\)\) \? "idle" : "attack"\)\);/,
  );
  assert.equal(drafts(emit('local function other(inst) onattack(inst, {}) end')), '');
});

test('a squared distance is compared in world units, and with a number of unknown unit it keeps the hole', () => {
  const output = emitSourceScaffold(
    `local function pick(inst, target, range)
  inst:Say(inst:GetDistanceSqToInst(target) < 4 * 4 and "a" or "b")
  if inst:GetDistanceSqToInst(target) <= 3 * 3 + 1 then return 1 end
  if 9 > inst:GetDistanceSqToInst(target) then return 2 end
  if inst:GetDistanceSqToInst(target) > 0 then return 3 end
  if inst:GetDistanceSqToInst(target) < range * range then return 4 end
end`,
    'prefabs/newthing.lua',
    'pick',
    [],
    options,
  );
  const code = output.replace(/^\s*\/\/.*$/gm, '').replace(/\s+/g, ' ');
  assert.match(code, /<= \(\(3 \* 3\) \+ 1\) \* dstUnitsToWorld\(1\) \*\* 2/);
  assert.match(code, /9 \* dstUnitsToWorld\(1\) \*\* 2 > /);
  assert.match(code, /> 0\b/);
  assert.match(code, /TODO<number>\(6\) < TODO<number>\(6\)/);
  assert.match(output, /import \{ dstUnitsToWorld \} from '@dontstarve-web\/animation\/units';/);
  assert.match(drafts(output), /GetDistanceSqToInst\(target\) <= \(\(3 \* 3\) \+ 1\) \* dstUnitsToWorld\(1\) \*\* 2/);
});

test('a local that starts as nil is the component a branch gives it, unless branches differ', () => {
  const emit = (init, branch) =>
    emitPrefabScaffold(
      `local function f(inst)
  ${init}
  if inst.x then
    ${branch}
  end
  if c then c:IsDead() end
end`,
      'prefabs/example.lua',
      options,
    );
  for (const [init, branch] of [
    ['local c = nil', 'c = inst.components.health'],
    ['local c', 'c = inst.components.health'],
    ['local c = nil', 'if inst.y then c = inst.components.health end'],
  ]) {
    const output = emit(init, branch);
    assert.match(output, /let c: Health \| undefined;/);
    assert.match(output, /State: component call Health\.IsDead\(\)/);
    assert.match(drafts(output), /c\.IsDead\(\);/);
  }
  for (const [init, branch] of [
    ['local c = nil', 'c = inst.components.health else c = inst.components.combat'],
    ['local c = nil', 'c = inst.components.health if inst.y then c = inst.components.combat end'],
    ['local c = 5', 'c = inst.components.health'],
  ]) {
    const output = emit(init, branch);
    assert.doesNotMatch(output, /let c: Health/);
    assert.match(output, /State: unknown call c:IsDead\(\)/);
  }
});
