import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeState } from './state-analysis.mjs';
import { stateAPI, stateAPIs } from './state-api.mjs';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitSourceScaffold } from './stickhead-scaffold.mjs';
import { emitStateScaffold } from './state-scaffold.mjs';

const file = 'components/example.lua';
const source = `local Example = Class(function(self, inst)
  self.inst = inst
  self.heat = 0
end)
function Example:Tick()
  local x, y, z = self.inst.Transform:GetWorldPosition()
  local saved = self.heat
  local delta = saved + x
  self.heat = delta
  self.inst.Light:SetRadius(delta)
  self.inst:PushEvent("warm")
  self.task = self.inst:DoTaskInTime(1, function() self.inst:Remove() end)
end
function Example:Stop()
  self.task:Cancel()
end
return Example`;

test('state API is receiver-specific, with separate state, operation and TS destination', () => {
  const registry = new Map(stateAPIs());
  assert.equal(registry.get('Light:SetRadius'), stateAPI('Light', 'SetRadius'));
  assert.equal(stateAPI('Light', 'SetRadius').tsOwner, 'PrefabInstance.light.set');
  assert.equal(stateAPI('bathingpool', 'SetRadius'), undefined);
  assert.equal(stateAPI('AnimState', 'GetCurrentAnimationFrame').access, 'read');
  assert.equal(stateAPI('EntityScript', 'AddTag').owner, stateAPI('entity', 'HasTag').owner);
});

test('component fields, position snapshots, derived values, task handles and events stay distinct', () => {
  const { sites } = analyzeState(source, file);
  const at = (expression, line) => sites.find(site => site.expression === expression && (!line || site.line === line));
  for (const name of ['x', 'y', 'z']) {
    const site = at(name);
    assert.deepEqual([site.kind, site.owner, site.within], ['snapshot', 'Transform.position', 'Example:Tick']);
  }
  assert.equal(at('saved').owner, 'Example.heat');
  assert.equal(at('delta').kind, 'temporary');
  assert.deepEqual(at('self.heat', 9).inputs, ['Example.heat', 'Transform.position']);
  assert.equal(at('self.inst.Light:SetRadius(delta)').kind, 'engine-retained');
  assert.deepEqual(at('self.inst.Light:SetRadius(delta)').inputs, ['Example.heat', 'Transform.position']);
  assert.equal(at('self.task', 12).kind, 'lua-retained');
  assert.equal(at('self.task:Cancel()').kind, 'task');
  assert.equal(at('self.inst:PushEvent("warm")').kind, 'event');
  assert.equal(at('self.inst:Remove()').kind, 'lifecycle');
});

test('nested callbacks capture aliases, shadowed locals and conflicting assignments do not inherit a receiver', () => {
  const { sites } = analyzeState(
    `local function fn(inst, flag)
  local anim = inst.AnimState
  local function draw() anim:PlayAnimation("idle") end
  do local anim = {} anim:PlayAnimation("other") end
  if flag then anim = {} end
  anim:PlayAnimation("ambiguous")
  inst.components.bathingpool:SetRadius(5)
  inst.Light:SetMystery(1)
  local self = inst.components.example
  self.count = 1
end`,
    file,
  );
  assert.ok(sites.find(s => s.expression === 'anim').captured);
  assert.deepEqual(
    sites.filter(s => s.api).map(s => s.kind),
    ['engine-retained', 'unknown', 'unknown', 'unknown', 'unknown'],
  );
  assert.equal(sites.at(-1).owner, 'Example.count');
});

test('annotated holes keep Lua source, JS draft and TODO and cover a whole loop even without a draft', () => {
  const options = { stateHints: true };
  const plain = emitComponentScaffold(source, file);
  const annotated = emitComponentScaffold(source, file, options);
  assert.equal(annotated.replace(/^\/\/ State: .*\n/gm, ''), plain);
  assert.match(annotated, /State: lua-retained write Example.heat/);
  assert.match(
    emitSourceScaffold(source, file, 'Example:Tick', [], options),
    /State: snapshot bind z ← Transform.position/,
  );
  const prefab = `local function fn(inst)
  local targets = TheSim:FindEntities(0,0,0,4)
  for i,v in ipairs(targets) do
    v:AddTag("heated")
  end
  local follower = inst.entity:AddFollower()
  follower:FollowSymbol(inst.GUID, "swap")
end`;
  const output = emitPrefabScaffold(prefab, 'prefabs/example.lua', options);
  assert.match(output, /State: engine-retained write Entity.tags/);
  assert.match(output, /State: engine-retained write Follower.attachment/);
  const sg = 'local idle = State{ name="idle", onenter=function(inst) inst.AnimState:PlayAnimation("idle") end }';
  assert.match(
    emitStateScaffold(sg, 'stategraphs/SGexample.lua', 'State:idle', [], options),
    /State: engine-retained write AnimState.animation/,
  );
});

test('break terminators preserve exact locations and unrelated syntax errors still fail', () => {
  const source = 'while true do break; end\nlocal function fn(inst) inst:AddTag("break;") end';
  const { sites } = analyzeState(source, file);
  const tag = sites.find(site => site.owner === 'Entity.tags');
  assert.deepEqual([tag.line, tag.column, tag.expression], [2, 25, 'inst:AddTag("break;")']);
  assert.throws(() => analyzeState('while true do break; x = 1 end', file), SyntaxError);
});
