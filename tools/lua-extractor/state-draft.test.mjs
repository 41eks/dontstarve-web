import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitSourceScaffold, emitStickHeadScaffold } from './stickhead-scaffold.mjs';
import { emitStateScaffold } from './state-scaffold.mjs';
import { analyzeState } from './state-analysis.mjs';
import { stateAPI, stateField } from './state-api.mjs';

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
  assert.match(notes, /const heat: number = 2;/);
  assert.match(notes, /this.currentheat.set\(\(this.currentheat.value \+ heat\)\);/);
  assert.match(notes, /this.spreading.set\(\(this.acceptsheat \|\| this.damages\)\);/);
  assert.doesNotMatch(text, /this\.(flashpoint|currentheat) =/);
  assert.doesNotMatch(
    drafts(emitComponentScaffold(source.replace('Tick(dt)', 'Tick(TheWorld)'), file, options)),
    /prop_range/,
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
  assert.match(notes, /const _position: Vector3 = inst.getPosition\(\); const \{ x, y, z \} = _position;/);
  assert.match(notes, /const first: number = inst.getPosition\(\).x;/);
  assert.match(notes, /target.setPosition\(x, y, z\);/);
  assert.match(notes, /target.setPosition\(dstUnitsToWorld\(2\), 0, dstUnitsToWorld\(3\)\);/);
  assert.match(notes, /target.copyPosition\(inst.getPosition\(\)\);/);
  assert.doesNotMatch(notes, /bad|invalid|mixed|setPosition\(inst|x \+ 1|return/);
  assert.match(text, /return TODO<unknown>\(14\);/);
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
  assert.doesNotMatch(drafts(text), /task|DoTaskInTime|return this.IsBurning/);
  assert.match(text, /State: task call EntityScript.DoTaskInTime/);
  assert.match(text, /TODO<void>\(8\);/);
  const other = `local function fn(inst)
  if inst.components.burnable ~= nil then
    inst.components.burnable.burning = true
    local hot = inst.components.burnable.burning
    local cap = inst.components.propagator.heat_this_update
  end
end`;
  const notes = drafts(emitPrefabScaffold(other, 'prefabs/example.lua', options));
  assert.match(notes, /inst.components.burnable !== undefined/);
  assert.match(notes, /const hot: boolean = inst.components.burnable!.burning.value/);
  assert.doesNotMatch(notes, /SetBurning|burning =|heat_this_update/);
});

test('unresolved side effects, shadowed builtins and references to omitted locals do not get syntax drafts', () => {
  const source = `local function fn(inst, math)
  local anim = inst.AnimState
  local duration = anim:GetCurrentAnimationLength()
  anim:PlayAnimation("idle")
  local fx = SpawnPrefab("smoke")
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
  assert.match(notes, /inst.PushEvent\("done"\)/);
  assert.doesNotMatch(notes, /bad|fx|mystery|Math|result|temp \+|SetRadius|change|IsEnabled/);
  assert.match(text, /Lua 12: inst:AddTag\(mystery\(\)\)/);
  assert.match(text, /TODO<void>\(12\);/);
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
  const notes = drafts(emitPrefabScaffold(source, file, options));
  assert.match(notes, /inst.AnimState.SetScale\(-1, 1\)/);
  assert.match(notes, /inst.setScale\(/);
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
    assert.match(drafts(text), /const flag: boolean = (inst|sg.context).hasTag\("hot"\);/);
    assert.doesNotMatch(drafts(text), /Unknown/);
  }
});
