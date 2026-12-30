import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseLua } from './lua-eval.mjs';
import { setterKind } from './lua-setters.mjs';
import { loadLuaConstants } from './lua-signatures.mjs';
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
  inst.components.notported:SetRadius(5)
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

test('annotated holes keep Lua source, JS draft and TODO and cover a loop body even without a draft', () => {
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

test('a call lists its argument types and the callee declaration: the ported TS signature, else the Lua parameters', async t => {
  const luaRoot = mkdtempSync(join(tmpdir(), 'lua-signatures-'));
  t.after(() => rmSync(luaRoot, { recursive: true }));
  mkdirSync(join(luaRoot, 'components'));
  writeFileSync(join(luaRoot, 'components/notported.lua'), 'function NotPorted:SetPower(amount, source)\nend\n');
  writeFileSync(join(luaRoot, 'stats.lua'), 'function ProfileStatsAdd(item, value)\nend\n');
  writeFileSync(join(luaRoot, 'tuning.lua'), 'TUNING = {\n        SMOTHER_DAMAGE = 3,\n        NAMES = { "a" },\n}\n');
  await loadLuaConstants(luaRoot);
  const { sites } = analyzeState(
    `local function helper(a, b) end
local function fn(inst, guy, flag)
  guy.components.health:DoFireDamage(TUNING.SMOTHER_DAMAGE, nil, true)
  guy:PushEvent("burnt", { owner = guy, 2 * FRAMES })
  inst.components.notported:SetPower(flag or 1, TUNING.NAMES)
  ProfileStatsAdd("x" .. inst.prefab)
  helper(inst.Transform:GetWorldPosition())
  inst.components.health:DoFireDamage()
  inst.components.health:DoFireDamage(flag:Get())
  math.max(1, 2)
end`,
    file,
    undefined,
    luaRoot,
  );
  const call = line => sites.find(site => site.line === line && site.args && site.owner !== 'Transform.position');
  // `guy` is an entity by its `components`; the count and order of the arguments are Lua's.
  assert.deepEqual(call(3).args, ['number', 'nil', 'boolean']);
  assert.match(call(3).signature, /^\(amount: number, doer\?: \w+, instant\?: boolean\): void$/);
  assert.deepEqual(call(3).accepts, [1, 3]);
  assert.deepEqual([call(4).kind, ...call(4).args], ['event', '"burnt"', '{ owner: EntityScript, number }']);
  assert.deepEqual(
    [call(5).args, call(5).luaParams],
    [
      ['unknown', 'string[]'],
      ['amount', 'source'],
    ],
  );
  assert.deepEqual([call(6).args, call(6).luaParams], [['string'], ['item', 'value']]);
  assert.deepEqual([call(7).args, call(7).luaParams], [Array(3).fill('number (world)'), ['a', 'b']]);
  assert.equal(call(10), undefined);

  const scaffold = emitSourceScaffold(
    `function Example:Test(guy)
  guy.components.health:DoFireDamage()
  guy.components.health:DoFireDamage(guy:Get())
  guy:AddTag("hot")
  self.onhit(guy, 1)
end`,
    file,
    'Example:Test',
    [],
    { stateHints: true, luaRoot },
  );
  assert.match(scaffold, /component call Health.DoFireDamage\(\) → .* \(passes 0, TS takes 1-3\)/);
  // pos:Get() can return several values, so its count is open.
  assert.match(scaffold, /Health.DoFireDamage\(\.\.\.unknown\) → (?!.*passes)/);
  assert.match(scaffold, /Entity.tags via AddTag\("hot"\) → PrefabInstance.addTag\(tag: string\): void/);
  assert.match(scaffold, /function call Example.onhit\(EntityScript, number\)/);
});

test('a call of a callback field shows the ported field type, and the parameters of a ported method are typed', () => {
  const { sites } = analyzeState(
    `local InventoryItem = Class(function(self, inst) self.inst = inst end)
function InventoryItem:OnPickup(pickupguy, src_pos)
  return self.onpickupfn and self.onpickupfn(self.inst, pickupguy, src_pos)
end`,
    'components/inventoryitem.lua',
  );
  const call = sites.find(site => site.kind === 'function');
  assert.deepEqual([call.owner, call.args[0], call.args.length], ['InventoryItem.onpickupfn', 'EntityScript', 3]);
  assert.match(call.args[2], /\| nil$/);
  assert.match(call.signature, /^: InventoryItemOnPickupFn/);
});

test('constants are read by running their scripts, except those the running game replaces', async t => {
  const luaRoot = mkdtempSync(join(tmpdir(), 'lua-constants-'));
  t.after(() => rmSync(luaRoot, { recursive: true }));
  const write = (name, text) => writeFileSync(join(luaRoot, name), text);
  write(
    'constants.lua',
    `FRAMES = 1/30
EQUIPSLOTS = { HANDS = "hands" }
WORLD_SPECIAL_EVENT = "none"
PLATFORM_SIZE = TheSim:GetSize() * 2
`,
  );
  write(
    'tuning.lua',
    `local day = 480
TUNING = {
    LONG_TIME = day * 2,
    THIRD = 1/3,
    SPAWNS = true,
}
`,
  );
  write('actions.lua', 'Action = {}\nACTIONS = { CHOP = setmetatable({ code = 1 }, Action) }\n');
  write('gamelogic.lua', 'function Load(event)\n    WORLD_SPECIAL_EVENT = event\nend\n');
  write('strings.lua', 'STRINGS = {\n    EQUIPSLOTS =\n    {\n        HANDS = "Hands",\n    },\n}\n');
  write('worldsettings_overrides.lua', 'local tuning_vars = {\n    SPAWNS = false,\n}\n');
  await loadLuaConstants(luaRoot);
  const scaffold = emitSourceScaffold(
    `function Example:Test(guy)
  self:Use(EQUIPSLOTS.HANDS, ACTIONS.CHOP, 3 * FRAMES, TUNING.THIRD)
  if TUNING.SPAWNS and guy:GetTimeAlive() > TUNING.LONG_TIME then
    self:Check(WORLD_SPECIAL_EVENT, PLATFORM_SIZE)
  end
  local TUNING = {}
  self:Local(TUNING.THIRD)
end`,
    file,
    'Example:Test',
    [],
    { stateHints: true, luaRoot },
  );
  assert.match(scaffold, /Use\(string, Action, number, number\)/);
  assert.match(scaffold, /State: constant EQUIPSLOTS\.HANDS = "hands", TUNING\.THIRD ≈ 0\.333333\n/);
  // A value used outside a call is listed too.
  assert.match(scaffold, /TUNING\.SPAWNS = true \(a world setting can change it\), TUNING\.LONG_TIME = 960\n/);
  assert.match(scaffold, /Check\(unknown, unknown\)/);
  assert.match(scaffold, /Local\(unknown\)/);
});

test('field reads and writes show the type, the assigned value and the property setter', t => {
  const luaRoot = mkdtempSync(join(tmpdir(), 'lua-fields-'));
  t.after(() => rmSync(luaRoot, { recursive: true }));
  mkdirSync(join(luaRoot, 'components'));
  writeFileSync(
    join(luaRoot, 'components/otherpart.lua'),
    `local function onlevel(self, level) self.inst:AddOrRemoveTag("leveled", level > 0) end
local OtherPart = Class(function(self, inst)
  self.inst = inst
  self.level = 0
end, nil, { level = onlevel })
`,
  );
  const source = `local function onholder(self, holder) end
local FieldDemo = Class(function(self, inst)
  self.inst = inst
  self.holder = nil
  self.count = 0
  self.mode = "idle"
  self.onhit = nil
  self.part = inst.components.otherpart
end, nil, {
  holder = onholder,
  count = function(self, count) end,
})
function FieldDemo:Hold(thing)
  self.holder = thing
  self.holder:AddTag("held")
  self.count = self.count + 1
  self.mode = "held"
  self.onhit(thing)
  self.inst.components.otherpart.level = 3
  self.part.level = thing.size
end`;
  const { sites } = analyzeState(source, 'components/fielddemo.lua', undefined, luaRoot);
  const written = line => sites.find(s => s.line === line && s.kind === 'lua-retained' && s.access === 'write');
  // The assignments open the type; what the type table makes of the uses (a call, a tag) settles the rest.
  assert.equal(written(4).type, 'EntityScript | nil');
  assert.equal(written(5).type, 'number');
  assert.equal(written(6).type, '"idle" | "held"');
  assert.equal(written(7).type, 'function | nil');
  assert.deepEqual(written(14).setter, { name: 'onholder', line: 1, does: 'effects' });

  const scaffold = emitComponentScaffold(source, 'components/fielddemo.lua', { stateHints: true, luaRoot });
  assert.match(
    scaffold,
    /write FieldDemo\.holder: EntityScript \| nil = nil \(runs setter onholder, Lua 1: side effects\)\n/,
  );
  assert.match(scaffold, /write FieldDemo\.count: number \(runs setter, Lua 11: side effects\)/);
  // Another component's field, also through a field that holds that component, comes from its own file.
  const level =
    /write otherpart\.level: number(?: = unknown)? \(runs setter onlevel, components\/otherpart\.lua:1: tags only\)/g;
  assert.equal(scaffold.match(level)?.length, 2);
});

test('a property setter is classified by everything it does, through its helpers and locals', () => {
  const kind = text => {
    const chunk = parseLua(text);
    return setterKind(text, chunk, chunk.body.at(-1).identifier);
  };
  const helpers = `local function light(self) self.inst:AddOrRemoveTag("canlight", not self:IsBurning()) end
local function sync(self, replica, value) replica:SetCurrent(value) end
`;
  assert.equal(kind(`${helpers}local function on(self, value) light(self) end`), 'tags');
  assert.equal(
    kind(`${helpers}local function on(self, value) sync(self, self.inst.replica.sanity, value) end`),
    'replica',
  );
  assert.equal(
    kind(`local function on(self, value)
  local classified = self.inst.player_classified
  if classified ~= nil then classified.speed:set(math.ceil(value)) end
end`),
    'replica',
  );
  // Replication beside tags needs no port; any other work makes the whole setter a side effect.
  assert.equal(
    kind('local function on(self, v) self.inst.replica.x:Set(v) self.inst:AddOrRemoveTag("x", v) end'),
    'tags',
  );
  assert.equal(kind('local function on(self, v) self.inst:AddTag("x") self.step = v end'), 'effects');
  assert.equal(kind('local function on(self, v) v:AddTag("held") end'), 'effects');
});

test('a call without a TS signature shows what its Lua gives', { skip: !process.env.DST_LUA_ROOT }, () => {
  const { sites } = analyzeState(
    `local function Check(inst, target)
  local rider = inst.components.rider
  if rider:IsRiding() and inst.sg.statemem.item:IsValid() then return true end
  rider:IsRiding()
  local ok, reason = inst.components.builder:CanBuild("axe")
  local mount = rider:IsRiding() and rider:GetMount() or nil local x, y, z = mount.Transform:GetWorldPosition()
  local thing = inst.components.nosuchcomponent:GetThing()
  return inst.components.rider:GetMount()
end
local function Run(inst) return Check(inst, inst) end`,
    'prefabs/example.lua',
    undefined,
    process.env.DST_LUA_ROOT,
  );
  const returns = (line, method) =>
    sites.find(site => site.line === line && site.access === 'call' && site.expression.includes(method))?.luaReturns;
  assert.equal(returns(3, 'IsRiding'), 'boolean');
  assert.equal(returns(3, 'IsValid'), 'boolean');
  // Nothing reads the value of a statement.
  assert.equal(returns(4, 'IsRiding'), undefined);
  assert.equal(returns(6, 'GetWorldPosition'), 'number, number, number');
  assert.equal(returns(7, 'GetThing'), undefined);
  assert.equal(returns(8, 'GetMount'), 'EntityScript | nil');
  assert.equal(returns(10, 'Check'), 'EntityScript | boolean | nil');
});

test('a method of the class that a spawned effect has names its TS member', () => {
  const output = emitSourceScaffold(
    `local function OnHammered(inst, material)
  local fx = SpawnPrefab("collapse_small")
  fx:SetMaterial(material)
  fx:NoSuchMethod()
end`,
    'prefabs/x.lua',
    'OnHammered',
    [],
    { stateHints: true },
  );
  assert.match(output, /SetMaterial\([^\n]*\) → CollapseFxInstance\.SetMaterial\(material: [^\n]+\): void/);
  assert.match(output, /State: unknown call EntityScript:NoSuchMethod\(\)/);
});
