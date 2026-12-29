import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { LuaFactory } from 'wasmoon';

import frogPrefab from './frog-config.mjs';
import { indexDeclarations } from '../lua-types/declarations.mjs';
import { explorationPlans, stubSpec } from './type-explore.mjs';
import { conflicts } from './type-report.mjs';
import { globalModules } from '../lua-types/globals.mjs';
import { loadLuaConstants } from '../lua-extractor/lua-signatures.mjs';
import { mergeTables } from '../lua-types/table.mjs';
import { recordTypes } from './types.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test('types the values the frog scenarios pass, return and hold', { skip: !sourceRoot }, async () => {
  const functions = await recordTypes(sourceRoot, 'frog', frogPrefab.profile);
  const at = (file, line) => functions.find(fn => fn.file === file && fn.line === line);
  // frog.lua OnAttacked: the event data's fields, one of them absent from some events.
  assert.deepEqual(at('prefabs/frog.lua', 88).params, [
    { name: 'inst', type: 'PrefabInstance', source: 'declaration', observed: 'EntityScript' },
    {
      name: 'data',
      type: "EventData<'attacked'>",
      source: 'declaration',
      observed: '{ attacker: EntityScript; damage?: number; stimuli?: string }',
    },
  ]);
  const attacked = at('prefabs/frog.lua', 88);
  const electric = attacked.observations.find(row => row.scenario === 'replay-electric-attack');
  assert.deepEqual(electric.params[1].scenario.shape.fields.stimuli.atoms, { string: 1 });
  const master = attacked.observations.find(row => row.scenario === 'master');
  assert.equal(master.params[1].scenario.shape.present.stimuli, undefined);
  // The profile's signature supplies the omitted callback. CreateEntity's TS return types the local.
  const constructor = at('prefabs/frog.lua', 121);
  assert.deepEqual(constructor.params[1], {
    name: 'common_postinit',
    type: '((inst: PrefabInstance) => void) | undefined',
    source: 'declaration',
    observed: 'undefined',
  });
  assert.deepEqual(constructor.returns, ['PrefabInstance']);
  assert.equal(constructor.locals.inst, 'PrefabInstance');
  assert.equal(constructor.sources.locals.inst, 'declaration');
  assert.deepEqual(constructor.sources.returns, ['declaration']);
  const creation = constructor.observations[0].stubReturns.find(call => call.name === 'CreateEntity');
  assert.equal(creation.line, 122);
  assert.deepEqual(creation.returns[0].stub.atoms, { EntityScript: 1 });
  const lunar = at('prefabs/frog.lua', 213);
  assert.equal(lunar.name, 'lunar_common_postinit');
  assert.equal(lunar.calls, 0);
  assert.deepEqual(lunar.params, [{ name: 'inst', type: 'PrefabInstance', source: 'declaration' }]);
  assert.equal(lunar.returns, null);
  assert.deepEqual(lunar.observations, []);
  const step = functions.find(fn => fn.name === 'BehaviourNode:Step');
  assert.equal(step.params[0].type, 'class:BehaviourNode');
  assert.match(step.params[0].observed, /class:PriorityNode/);
});

test('the index includes nested functions, method receivers, varargs and loop locals before a run', () => {
  const index = indexDeclarations(
    'demo.lua',
    `local Base = Class(function(self) end)
function Base:Visit(arg, ...)
    local function nested(x) local copy = x end
    for i = 1, 3 do nested(i) end
end`,
  );
  const [ctor, visit, nested] = mergeTables(index.functions, []);
  assert.equal(ctor.params[0].type, 'class:Base');
  assert.equal(visit.id, 'demo.lua:2:0');
  assert.equal(visit.owner, 'Base');
  assert.equal(visit.variadic, true);
  assert.deepEqual(visit.params, [
    { name: 'self', type: 'class:Base', source: 'declaration' },
    { name: 'arg', type: 'unknown', source: 'unknown' },
  ]);
  // Uncalled, the code still says what the locals hold and what the loop passes to nested.
  assert.deepEqual(visit.locals, { nested: 'function@demo.lua:3', i: 'number' });
  assert.deepEqual(visit.sources.locals, { nested: 'static', i: 'static' });
  assert.equal(nested.parentId, visit.id);
  assert.deepEqual(nested.params, [{ name: 'x', type: 'number', source: 'static' }]);
  assert.deepEqual(nested.locals, { copy: 'number' });
  assert.equal(nested.calls, 0);
});

async function recordSample(t, source, scenario, setup = '') {
  const index = indexDeclarations('sample.lua', source);
  const lua = await new LuaFactory().createEngine({ enableProxy: false });
  t.after(() => lua.global.close());
  lua.global.set('recorderSource', readFileSync(new URL('runtime/recorder.lua', import.meta.url), 'utf8'));
  lua.global.set('hookSource', readFileSync(new URL('runtime/types.lua', import.meta.url), 'utf8'));
  lua.global.set('source', index.instrument());
  const functions = lua.doStringSync(`
    local recorder = assert(load(recorderSource, "@recorder.lua"))({})
    local scenario = {}
    ${setup}
    local types = assert(load(hookSource, "@types.lua"))(recorder, {}, scenario)
    __profileEnter = recorder.typeEntry
    local run = assert(load(source, "@sample.lua"))
    debug.sethook(function(event) types.hook(event, 3) end, "clr")
    run()
    debug.sethook()
    return types.functions
  `);
  return mergeTables(index.functions, [{ scenario, functions }]);
}

test('Wasmoon separates same-line callbacks and shadowed locals without renaming fields or captured values', async t => {
  const source = `local function run()
    local a, b = function(x) return x end, function(x) return x end
    local result
    for k, v in pairs({ name = 12 }) do
        result = function() return k, v end
    end
    for k, v in ipairs({ "item" }) do
        local pair = { k = k, v = v }
        assert(pair.k == 1 and pair.v == "item")
    end
    local k, v = result()
    return a(k), b(v)
end
local key, value = run()
assert(key == "name" and value == 12)`;
  const [run, a, b] = await recordSample(t, source, 'scope');
  assert.deepEqual(run.observations[0].locals['k@4:8'].runtime.atoms, { string: 1 });
  assert.notEqual(a.id, b.id);
  assert.deepEqual(a.returns, ['string']);
  assert.deepEqual(b.returns, ['number']);
  assert.equal(run.locals['k@4:8'], 'string');
  assert.equal(run.locals['k@7:8'], 'number');
  assert.equal(run.locals['k@11:10'], 'string');
  assert.equal(run.locals['v@4:11'], 'number');
  assert.equal(run.locals['v@7:11'], 'string');
});

test('a scenario, an engine stub and Lua calls keep independent observations in one run', async t => {
  const [use, run] = await recordSample(
    t,
    `local function use(data, ...)
    if data.label then return data.label end
    return data.amount, nil, true
end
local function run()
    local supplied = Engine()
    use(supplied, true)
    use(input, 3)
    use({ amount = 10 }, 4)
    use({ amount = 20 }, 5)
end
run()`,
    'mixed',
    `
    input = { label = "scenario" }
    scenario.data = input
    Engine = assert(load("return function() return { label = true }, 19 end", "@stub:test"))()
  `,
  );
  assert.equal(use.params[0].source, 'runtime');
  assert.equal(use.params[0].type, '{ amount: number }');
  assert.equal(use.params[0].observed, '{ amount?: number; label?: string | boolean }');
  const [sample] = use.observations;
  assert.equal(sample.params[0].runtime.shape.present.amount, 2);
  assert.deepEqual(sample.params[0].scenario.shape.fields.label.atoms, { string: 1 });
  assert.deepEqual(sample.params[0].stub.shape.fields.label.atoms, { boolean: 1 });
  assert.deepEqual(sample.varargs[0].runtime.atoms, { number: 3, boolean: 1 });
  assert.deepEqual(sample.arities, { 1: 2, 3: 2 });
  assert.equal(use.returns[2], 'boolean | undefined');
  assert.deepEqual(sample.returns[2].runtime.atoms, { boolean: 2 });
  assert.equal(sample.returns[1].runtime.atoms.nil, 2);
  const stub = run.observations[0].stubReturns[0];
  assert.equal(stub.file, 'stub:test');
  assert.deepEqual(stub.returns[1].stub.atoms, { number: 1 });
});

test('unexecuted registrations resolve lexical callbacks and combine only declared event payloads', () => {
  const index = indexDeclarations(
    'events.lua',
    `
local function listener(inst, data) end
local alias = listener
local function setup(inst, source)
  inst:ListenForEvent("attacked", alias)
  inst:ListenForEvent("newcombattarget", listener)
  local listener = function(inst, data) end
  inst:ListenForEvent("attacked", listener)
  inst:ListenForEvent("unregistered", listener)
  inst:ListenForEvent("attacked", function(sender, data) end, source)
  inst:WatchWorldState("isday", function(inst, value) end)
  EventHandler("attacked", function(inst, data) end)
end`,
  );
  const [outer, , inner, fromSource, watcher, handler] = mergeTables(index.functions, []);
  assert.equal(outer.calls, 0);
  assert.deepEqual(outer.params[1], {
    name: 'data',
    type: "EventData<'attacked'> | EventData<'newcombattarget'>",
    source: 'declaration',
  });
  assert.equal(inner.params[1].type, 'unknown');
  // ListenForEvent's source is an entity by its use there (lua-types/uses.mjs), so the sender is too.
  assert.equal(fromSource.params[0].type, 'PrefabInstance');
  assert.equal(fromSource.params[1].type, "EventData<'attacked'>");
  assert.equal(watcher.params[1].type, 'boolean');
  assert.equal(handler.params[1].type, "EventData<'attacked'>");
});

test('a declared parameter may be nil where another call leaves it out', () => {
  const index = indexDeclarations(
    'tasks.lua',
    `
local function stop(inst, istimeout) return inst end
local function kept(inst) return inst end
local function forwarded(inst) return inst end
local function setup(inst, ...)
  inst:DoTaskInTime(1, stop, true)
  inst:DoTaskInTime(1, kept)
  inst:DoTaskInTime(1, forwarded)
  stop()
  kept(inst)
  forwarded(...)
end`,
  );
  const [stop, kept, forwarded] = mergeTables(index.functions, []);
  const inst = type => ({ name: 'inst', type, source: 'declaration' });
  assert.deepEqual(stop.params[0], inst('PrefabInstance | undefined'));
  assert.deepEqual(stop.returns, ['PrefabInstance | undefined']);
  assert.deepEqual(kept.params[0], inst('PrefabInstance'));
  // `...` can give the argument.
  assert.deepEqual(forwarded.params[0], inst('PrefabInstance'));
});

test('TS reads preserve Lua return positions and leave mutable locals alone', () => {
  const index = indexDeclarations(
    'reads.lua',
    `
local function read(inst, other)
  local x, y, z = inst.Transform:GetWorldPosition()
  local first, missing = (inst.Transform:GetWorldPosition())
  local skin = inst:GetSkinName()
  local target = inst.components.combat:CanTarget(other)
  local unrelated = other:GetPosition()
  local changed = GetTime()
  local function overwrite() changed = false end
  local GetTime = other
  local shadowed = GetTime()
  return inst:GetPosition()
end
local function coordinates(inst) return inst.Transform:GetWorldPosition() end
local function conditional(inst) if inst then return inst:GetPosition() end end`,
  );
  const [read, , coordinates, conditional] = mergeTables(index.functions, []);
  assert.deepEqual(read.locals, {
    x: 'number',
    y: 'number',
    z: 'number',
    first: 'number',
    missing: 'undefined',
    skin: 'string | undefined',
    target: 'boolean',
    // `other:GetPosition()` gives a Vector3 (lua-types/flow.mjs), and EntityScript:GetPosition gives a Vector3.
    unrelated: 'Vector3',
    // The closure's write joins the initializer's TS result.
    changed: 'number | boolean',
    overwrite: 'function@reads.lua:9',
    // A local the code calls holds a function (lua-types/uses.mjs).
    GetTime: 'function',
    shadowed: 'unknown',
  });
  assert.deepEqual(read.returns, ['Vector3']);
  assert.deepEqual(coordinates.returns, ['number', 'number', 'number']);
  // The branch returns a Vector3; falling off the end returns nil.
  assert.deepEqual(conditional.returns, ['Vector3 | undefined']);
  assert.deepEqual(conditional.sources.returns, ['static']);
});

test('the engine declaration takes precedence over a mismatched stub while its raw results survive', async t => {
  const [read] = await recordSample(
    t,
    `local function read()
    local time = GetTime()
    return GetTime()
end
read()`,
    'test',
    `GetTime = assert(load("return function() return 'fixture' end", "@stub:test"))()`,
  );
  assert.equal(read.locals.time, 'number');
  assert.equal(read.sources.locals.time, 'declaration');
  assert.deepEqual(read.returns, ['number']);
  assert.deepEqual(read.sources.returns, ['declaration']);
  assert.deepEqual(read.observations[0].stubReturns[0].returns[0].stub.atoms, { string: 1 });
});

test('direct calls type the parameters a recording never passed, through callbacks and self methods', () => {
  const index = indexDeclarations(
    'calls.lua',
    `
local Thing = Class(function(self, inst) self.inst = inst end)
function Thing:Apply(amount, cause) return amount end
function Thing:Hit()
  self:Apply(3, "fire")
  self:Apply(self:Apply(1))
end
local function each(fn) fn(1, { name = "a" }) end
local function setup(inst)
  each(function(index, item) local label = item.name end)
  local fallback = inst:GetSkinName() or "none"
  local chosen = fallback == "none" and 1 or "two"
end`,
  );
  const [, apply, , , setup, callback] = mergeTables(index.functions, []);
  // A second call passes no cause: nil joins the literal string.
  assert.deepEqual(apply.params.slice(1), [
    { name: 'amount', type: 'number', source: 'static' },
    { name: 'cause', type: 'string | undefined', source: 'static' },
  ]);
  assert.deepEqual(apply.returns, ['number']);
  // `each` calls the function value its parameter holds.
  assert.deepEqual(callback.params, [
    { name: 'index', type: 'number', source: 'static' },
    { name: 'item', type: '{ name: string }', source: 'static' },
  ]);
  // `a or b` drops a's nil: the TS result of GetSkinName joins the string.
  assert.equal(setup.locals.fallback, 'string');
  // The comparison's false goes to `or`, so no boolean is left.
  assert.equal(setup.locals.chosen, 'number | string');
});

test('a value without evidence keeps the slot unknown instead of leaving the other values as the whole type', () => {
  const index = indexDeclarations(
    'unknown.lua',
    `local function GoHome(inst)
  if inst:HasTag("pig") then return BufferedAction(inst, nil, ACTIONS.GOHOME) end
end
local function Count(n) if n then return n + 1 end return 0 end
local function Loop(n) return Loop(n) end`,
  );
  const [goHome, count, loop] = mergeTables(index.functions, []);
  // BufferedAction's result has no evidence: the implicit nil at the end is not all it returns.
  assert.deepEqual(goHome.returns, ['unknown']);
  assert.deepEqual(count.returns, ['number']);
  // A result only a recursion would give has no evidence once the solution settles.
  assert.deepEqual(loop.returns, ['unknown']);
});

test('a call of a global another module defines returns its class instance or its return type', t => {
  const root = mkdtempSync(join(tmpdir(), 'global-results-'));
  t.after(() => rmSync(root, { recursive: true }));
  writeFileSync(
    join(root, 'bufferedaction.lua'),
    'BufferedAction = Class(function(self, doer) self.doer = doer end)\n',
  );
  writeFileSync(join(root, 'mathutil.lua'), 'function Half(list) return #list end\nfunction Nothing() end\n');
  const index = indexDeclarations(
    'brains/demo.lua',
    `local function Act(inst) return BufferedAction(inst) end
local function Size(inst) return Half(4) end
local function Leader(target) return target.components.combat:CanTarget(target) end
local function Missing() return NotDefined() end`,
  );
  const [act, size, leader, missing] = mergeTables(index.functions, [], { sourceRoot: root });
  assert.deepEqual(act.returns, ['class:BufferedAction']);
  assert.deepEqual(size.returns, ['number']);
  // Any `X.components.combat` is an entity's component: Combat.CanTarget is declared boolean.
  assert.deepEqual(leader.returns, ['boolean']);
  assert.deepEqual(missing.returns, ['unknown']);
});

test('the uses of a parameter or local type it where no other evidence does', () => {
  const index = indexDeclarations(
    'usage.lua',
    `local function Near(target, range)
  if target:HasTag("pig") then return range * 2 end
  return target
end
local function Passed(n) return n end
local function Caller() return Passed("text") end`,
  );
  const [near, passed] = mergeTables(index.functions, []);
  assert.deepEqual(near.params, [
    { name: 'target', type: 'EntityScript', source: 'usage' },
    // A vector can be multiplied too: arithmetic alone types nothing.
    { name: 'range', type: 'unknown', source: 'unknown' },
  ]);
  // So `range * 2` may be a vector: the return is unknown.
  assert.deepEqual(near.returns, ['unknown']);
  // What a call passes is evidence: the use does not override it.
  assert.deepEqual(passed.params, [{ name: 'n', type: 'string', source: 'static' }]);
});

test("a field is typed by the writes of its class or of the file's entities", () => {
  const index = indexDeclarations(
    'fields.lua',
    `local Timer = Class(function(self, inst) self.inst = inst self.time = 0 self.name = nil end)
function Timer:Set(name) self.name = name .. "!" end
function Timer:Get() return self.time, self.name, self.never end
local function fn(inst) inst.level = 3 return inst.level, inst.prefab end`,
  );
  const [, , get, fn] = mergeTables(index.functions, []);
  assert.deepEqual(get.returns, ['number', 'string | undefined', 'unknown']);
  // prefab is a declared PrefabInstance field; level is what the file writes.
  assert.deepEqual(fn.returns, ['number', 'string']);
});

test('library calls, net variables, component fields and vector arithmetic have their types', () => {
  const index = indexDeclarations(
    'library.lua',
    `local Meter = Class(function(self, inst) self.inst = inst self._level = net_tinybyte(inst.GUID, "level") end)
function Meter:Level() return self._level:value() end
local function describe(inst, offset)
  local pos = inst:GetPosition() + Vector3(0, 0, 0)
  return string.format("%d", 1), math.max(1, 2), inst.components.combat.target, pos
end`,
  );
  const [, level, describe] = mergeTables(index.functions, []);
  assert.deepEqual(level.returns, ['number']);
  assert.deepEqual(describe.returns, ['string', 'number', 'CombatInst | undefined', 'Vector3']);
});

test(
  'lists, branches that all return, `and` chains and constants have their types',
  { skip: !sourceRoot },
  async () => {
    await loadLuaConstants(sourceRoot);
    const index = indexDeclarations(
      'components/station.lua',
      `local Station = Class(function(self, inst) self.inst = inst self.items = {} end)
function Station:Learn(item) table.insert(self.items, item) end
function Station:OnLoad(data) self.items = data.items or self.items end
function Station:GetItems() return self.items end
function Station:Rewards() local rewards = {} if self.inst then rewards = self:GetItems() end return rewards end
function Station:Percent(x) if x then return 1 else return 0 end end
function Station:Near(x) return x ~= nil and x > 1 end
function Station:Health() return TUNING.PIG_HEALTH end
local function maybe(inst) if inst.on then return inst.thing end end
local function use(inst) local found = maybe(inst) return found end`,
      { sourceRoot },
    );
    const returns = Object.fromEntries(
      mergeTables(index.functions, [], { sourceRoot }).map(fn => [fn.name, fn.returns?.[0]]),
    );
    // A field its uses make a list is one, whatever unknown value is written to it.
    assert.equal(returns['Station:GetItems'], '(unknown)[]');
    // An empty table is an empty list where the slot holds a list.
    assert.equal(returns['Station:Rewards'], '(unknown)[]');
    // Both branches return: the function does not fall through to nil.
    assert.equal(returns['Station:Percent'], 'number');
    // The false of an `and` chain is part of the boolean.
    assert.equal(returns['Station:Near'], 'boolean');
    assert.equal(returns['Station:Health'], 'number');
    // What `maybe` returns is unknown once the solution settles, and `use` returns that, not maybe's nil alone.
    assert.equal(returns.use, 'unknown');
  },
);

test('exploration calls unreached functions found through upvalues, labels its arguments and stops a loop', async t => {
  const index = indexDeclarations(
    'explore.lua',
    `local function helper(n) local doubled = n * 2 return doubled end
local function uses(inst, data) return helper(data.amount) end
local function spin() while true do end end
local function main()
  local refs = { uses, spin }
  return refs
end
main()`,
  );
  const [helper, uses, spin] = index.functions;
  const plan = (fn, args) => ({ id: fn.id, file: fn.file, line: fn.line, last: fn.last, args });
  const lua = await new LuaFactory().createEngine({ enableProxy: false });
  t.after(() => lua.global.close());
  lua.global.set('recorderSource', readFileSync(new URL('runtime/recorder.lua', import.meta.url), 'utf8'));
  lua.global.set('hookSource', readFileSync(new URL('runtime/types.lua', import.meta.url), 'utf8'));
  lua.global.set('source', index.instrument());
  lua.global.set('plans', {
    functions: [
      plan(uses, [{ entity: 'self' }, { table: { fields: { amount: { number: 1 } }, items: [] } }]),
      plan(spin, []),
    ],
    perCall: 50,
    total: 1000,
  });
  const { functions, outcomes } = lua.doStringSync(`
    local recorder = assert(load(recorderSource, "@recorder.lua"))({})
    local scenario = { explore = plans }
    local types = assert(load(hookSource, "@types.lua"))(recorder, {}, scenario)
    __profileEnter = recorder.typeEntry
    -- A one-statement hook: with a count hook, its own instructions could swallow every count event of spin's loop.
    debug.sethook(function(event) types.hook(event, 3) end, "clr")
    assert(load(source, "@explore.lua"))()
    recorder.explore({})
    debug.sethook()
    return { functions = types.functions, outcomes = types.outcomes() }
  `);
  const [mergedHelper, mergedUses, mergedSpin] = mergeTables(index.functions, [
    { scenario: 'auto', functions, outcomes },
  ]);
  assert.equal(mergedUses.explored, 'ok');
  assert.equal(mergedSpin.explored, 'exploration budget exhausted');
  // The built table is the exploration's own input; what Lua computes from it is a runtime sample.
  assert.equal(mergedUses.params[1].source, 'auto');
  assert.equal(mergedHelper.params[0].source, 'runtime');
  assert.deepEqual(mergedHelper.returns, ['number']);
  assert.equal(mergedHelper.sources.returns[0], 'runtime');
  assert.equal(helper.id, mergedHelper.id);
});

test('uses tell the rest of a slot the hook saw only nil in, and leave one it saw a value in', async t => {
  const source = `local function clear(target) if target then target:HasTag("x") end end
local function mark(target) if target ~= "name" then target:HasTag("x") end end
local function negate(a) if a then return -a end end
clear(nil)
mark("name")
negate(nil)`;
  const [clear, mark, negate] = await recordSample(t, source, 'scope');
  const given = ({ params: [{ type, source: from, observed }] }) => [type, from, observed];
  assert.deepEqual(given(clear), ['EntityScript | undefined', 'runtime+usage', 'undefined']);
  assert.deepEqual(given(mark), ['string', 'runtime', undefined]);
  // A number or a vector says only what the value is not.
  assert.deepEqual(given(negate), ['undefined', 'runtime', undefined]);
});

test('exploration answers methods the sandbox lacks from their TS declarations, and only those', async t => {
  const index = indexDeclarations(
    'stand.lua',
    `local function onanim(inst)
  inst.components.locomotor:Stop()
  local done = inst.AnimState:AnimDone()
  local frozen = inst.components.freezable:IsFrozen()
  return done, frozen, inst.sg
end
local function undeclared(inst) return inst.AnimState:NotAnEngineMethod() end
local function main() return { onanim, undeclared } end
main()`,
  );
  const [onanim, undeclared] = index.functions;
  const plan = fn => ({ id: fn.id, file: fn.file, line: fn.line, last: fn.last, args: [{ entity: 'self' }] });
  const lua = await new LuaFactory().createEngine({ enableProxy: false });
  t.after(() => lua.global.close());
  lua.global.set('recorderSource', readFileSync(new URL('runtime/recorder.lua', import.meta.url), 'utf8'));
  lua.global.set('hookSource', readFileSync(new URL('runtime/types.lua', import.meta.url), 'utf8'));
  lua.global.set('source', index.instrument());
  lua.global.set('plans', { functions: [plan(onanim), plan(undeclared)], perCall: 1000, total: 10000 });
  lua.global.set('stubSpec', stubSpec);
  const { functions, outcomes, after } = lua.doStringSync(`
    local recorder = assert(load(recorderSource, "@recorder.lua"))({})
    local scenario = { explore = plans }
    local types = assert(load(hookSource, "@types.lua"))(recorder, {}, scenario)
    __profileEnter = recorder.typeEntry
    debug.sethook(function(event) types.hook(event, 3) end, "clr")
    assert(load(source, "@stand.lua"))()
    -- The recorder records where each call comes from, so the driver needs a named source.
    local inst = assert(load([[
      local recorder = ...
      local inst = recorder.createEntity()
      inst.entity:AddAnimState()
      inst:AddComponent("locomotor")
      -- freezable is no component the sandbox stands in for: exploration adds it anyway.
      recorder.setOnMissing(function() end)
      inst:AddComponent("freezable")
      recorder.setOnMissing(nil)
      return inst
    ]], "@driver.lua"))(recorder)
    recorder.explore(inst)
    debug.sethook()
    -- Outside exploration a missing method is still an error.
    local after = pcall(function() return inst.AnimState:AnimDone() end)
    return { functions = types.functions, outcomes = types.outcomes(), after = after }
  `);
  const [mergedOnanim, mergedUndeclared] = mergeTables(index.functions, [{ scenario: 'auto', functions, outcomes }]);
  assert.equal(mergedOnanim.explored, 'ok');
  assert.equal(mergedOnanim.locals.done, 'boolean');
  assert.equal(mergedOnanim.locals.frozen, 'boolean');
  // A field is not a method: inst.sg stays nil, and the code's evidence is its PrefabInstance declaration.
  assert.deepEqual(mergedOnanim.returns, ['boolean', 'boolean', 'EntityStateGraph | undefined']);
  assert.match(mergedUndeclared.explored, /attempt to call a nil value \(method 'NotAnEngineMethod'\)/);
  assert.equal(after, false);
  assert.equal(onanim.id, mergedOnanim.id);
  assert.equal(undeclared.id, mergedUndeclared.id);
});

test('exploration constructs a class instance for each colon method, through the class that defines it', async t => {
  const index = indexDeclarations(
    'counter.lua',
    `local Counter = Class(function(self, inst, step) self.inst = inst self.step = step self.count = 0 end)
function Counter:Add(n) self.count = self.count + n * self.step return self.count end
local Doubler = Class(Counter, function(self, inst) Counter._ctor(self, inst, 2) end)
function Doubler:Twice(n) return self:Add(n) + self:Add(n) end`,
  );
  const typed = { step: 'number', n: 'number' };
  const functions = index.functions.map(fn => ({
    ...fn,
    calls: 0,
    params: fn.params.map(param => ({ ...param, type: typed[param.name] ?? 'unknown' })),
  }));
  const { plans, constructors } = explorationPlans(functions, ['counter.lua']);
  const [counter, add, doubler, twice] = index.functions;
  assert.deepEqual(
    plans.map(plan => [plan.id, plan.construct ?? plan.method, plan.args]),
    [
      [counter.id, true, []],
      [add.id, true, [{ number: 1 }]],
      [doubler.id, true, []],
      [twice.id, true, [{ number: 1 }]],
    ],
  );
  // `inst` is the recorded entity and `step` a number, as for any plan.
  assert.deepEqual(constructors[`counter.lua:${counter.line}:${counter.last}`], [{ entity: 'self' }, { number: 1 }]);

  const lua = await new LuaFactory().createEngine({ enableProxy: false });
  t.after(() => lua.global.close());
  lua.global.set('recorderSource', readFileSync(new URL('runtime/recorder.lua', import.meta.url), 'utf8'));
  lua.global.set('hookSource', readFileSync(new URL('runtime/types.lua', import.meta.url), 'utf8'));
  lua.global.set('source', index.instrument());
  // Only the Counter constructor and Twice are planned, so Add and Doubler's constructor run as what Twice calls.
  lua.global.set('plans', { functions: [plans[0], plans[3]], constructors, perCall: 1000, total: 10000 });
  const run = lua.doStringSync(`
    local recorder = assert(load(recorderSource, "@recorder.lua"))({})
    local scenario = { explore = plans }
    local types = assert(load(hookSource, "@types.lua"))(recorder, {}, scenario)
    -- class.lua's registry: each class with the members it inherited.
    assert(load([[
      ClassRegistry = {}
      function Class(base, ctor)
        local c, inherited = {}, {}
        if type(base) == "function" then ctor, base = base, nil end
        for k, v in pairs(base or {}) do c[k], inherited[k] = v, v end
        c.__index, c._ctor = c, ctor
        ClassRegistry[c] = inherited
        return setmetatable(c, { __call = function(_, ...) local o = setmetatable({}, c) c._ctor(o, ...) return o end })
      end
    ]], "@class.lua"))()
    recorder.setEnvironment(_G)
    __profileEnter = recorder.typeEntry
    debug.sethook(function(event) types.hook(event, 3) end, "clr")
    assert(load(source, "@counter.lua"))()
    recorder.explore({})
    debug.sethook()
    return { functions = types.functions, outcomes = types.outcomes() }
  `);
  const [mergedCounter, mergedAdd, mergedDoubler, mergedTwice] = mergeTables(index.functions, [
    { scenario: 'auto', ...run },
  ]);
  assert.equal(mergedTwice.explored, 'ok');
  assert.equal(mergedCounter.explored, 'ok');
  assert.deepEqual(mergedTwice.returns, ['number']);
  // Add is Counter's own member: Doubler only inherits it, and Twice reached it on a Doubler.
  assert.equal(mergedAdd.returns[0], 'number');
  // The planned constructor's `step` is the exploration's 1, an `auto` sample; Doubler's constructor passes a runtime 2.
  assert.deepEqual(mergedCounter.params[2], { name: 'step', type: 'number', source: 'runtime', observed: 'number' });
  const step = mergedCounter.observations.find(o => o.scenario === 'auto').params[2];
  assert.deepEqual(Object.keys(step).sort(), ['auto', 'runtime']);
  assert.equal(mergedDoubler.explored, undefined);
});

test('a global comes from the one module that defines it at top level', t => {
  const root = mkdtempSync(join(tmpdir(), 'globals-'));
  t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(root, 'prefabs'));
  writeFileSync(join(root, 'behaviourtree.lua'), 'BehaviourNode = Class(function(self) end)\nfunction Shared() end\n');
  writeFileSync(
    join(root, 'util.lua'),
    'function GetString(x)\n  local Inner = 1\nend\nfunction Shared() end\nif a == b then end\n',
  );
  writeFileSync(join(root, 'prefabs', 'thing.lua'), 'function OnlyAPrefab() end\n');
  const modules = globalModules(root);
  assert.equal(modules.get('BehaviourNode'), 'behaviourtree');
  assert.equal(modules.get('GetString'), 'util');
  // Defined twice, indented, or in a prefab file: no module.
  assert.equal(modules.get('Shared'), undefined);
  assert.equal(modules.get('Inner'), undefined);
  assert.equal(modules.get('OnlyAPrefab'), undefined);
  assert.equal(modules.get('if'), undefined);
});

test('the report attributes declared slots a sample does not fit to their sources', () => {
  const slot = atoms => ({ count: 1, atoms });
  const fn = {
    id: 'demo.lua:1:0',
    name: 'OnHit',
    params: [
      { name: 'inst', type: 'PrefabInstance', source: 'declaration' },
      { name: 'damage', type: 'number', source: 'declaration' },
      { name: 'cb', type: '((inst: PrefabInstance) => void) | undefined', source: 'declaration' },
    ],
    returns: [],
    sources: { returns: [] },
    observations: [
      {
        scenario: 'master',
        params: [
          { stub: slot({ EntityScript: 1 }) },
          { scenario: slot({ nil: 1 }), runtime: slot({ number: 1, string: 1 }) },
          { runtime: slot({ nil: 1, 'function@demo.lua:9': 1 }) },
        ],
      },
    ],
  };
  assert.deepEqual(conflicts([fn]), [
    {
      id: fn.id,
      name: 'OnHit',
      slot: 'damage',
      declared: 'number',
      misfits: { scenario: ['nil'], runtime: ['string'] },
    },
  ]);
});
