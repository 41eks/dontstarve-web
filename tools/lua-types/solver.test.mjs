import assert from 'node:assert/strict';
import { test } from 'node:test';

import { walkLua } from '../lua-extractor/lua-source.mjs';

import { indexDeclarations } from './declarations.mjs';
import { fileTypes } from './file-types.mjs';
import { typeText } from './types.mjs';
import { solverStats } from './solver.mjs';
import { mergeTables, slotType } from './table.mjs';

/** The static table of a source, by function name. */
function solve(source, file = 'components/example.lua') {
  const table = mergeTables(indexDeclarations(file, source).functions, []);
  return Object.fromEntries(table.map(fn => [fn.name, fn]));
}

test('evaluating an expression does not change the type of a slot it reads', () => {
  // `x and self.penalty` once merged its false into the field it read.
  const fns = solve(`local Health = Class(function(self, inst) self.inst = inst self.penalty = 0 end)
function Health:Save() return { penalty = self.penalty > 0 and self.penalty or nil } end
function Health:GetPenaltyPercent() return self.penalty end`);
  assert.deepEqual(fns['Health:GetPenaltyPercent'].returns, ['number']);
  assert.deepEqual(fns['Health:Save'].returns, ['{ penalty: number | undefined }']);
});

/** The table of a source as the worklist (or `mode`) solves it, with the solver's walks. */
function solveWith(source, solver = {}) {
  const before = { ...solverStats };
  const table = mergeTables(indexDeclarations('prefabs/example.lua', source).functions, [], { solver });
  const fns = Object.fromEntries(table.map(fn => [fn.name, fn]));
  return { fns, walks: solverStats.walks - before.walks };
}

/** f1 … fn: each passes its parameter to the next and returns what the next returns; the last doubles it. */
function chain(n, value) {
  const lines = [`local function f${n}(x) return x * 2 end`];
  for (let i = n - 1; i >= 1; i--) {
    lines.push(`local function f${i}(x) return f${i + 1}(x) end`);
  }
  lines.push(`local function run(inst) return f1(${value}) end`);
  return lines.join('\n');
}

test('a value flows down a chain of 100 calls and the result back up, in any order', () => {
  const vector = solveWith(chain(100, 'inst:GetPosition()'));
  assert.deepEqual(vector.fns.f100.params[0].type, 'Vector3');
  assert.deepEqual(vector.fns.run.returns, ['Vector3']);
  const text = fns =>
    JSON.stringify(Object.values(fns).map(({ params, returns, locals }) => [params, returns, locals]));
  const number = solveWith(chain(100, '1'));
  assert.deepEqual(number.fns.run.returns, ['number']);
  for (const order of [1, 2, 3]) {
    assert.equal(text(solveWith(chain(100, '1'), { order }).fns), text(number.fns));
  }
});

test('a narrower constraint reaches the returned local even when the constraint union stays the same', () => {
  // Concatenation accepts a number or string. Once the field is known, the comparison requires a number.
  const source = `local Thing = Class(function(self) self.value = 1 end)
function Thing:get()
  local depth = 0
  if flag then depth = values[key] end
  return depth
end
function Thing:describe() local depth = self:get() return "depth: " .. depth end
function Thing:update() local depth = self:get() return self.value >= depth end`;
  for (const order of [undefined, 8153]) {
    const { fns } = solveWith(source, { order });
    assert.deepEqual(fns['Thing:get'].returns, ['number']);
    assert.equal(fns['Thing:get'].locals.depth, 'number');
    assert.equal(fns['Thing:describe'].locals.depth, 'number');
    assert.equal(fns['Thing:update'].sources.locals.depth, 'static');
  }
});

test('a recursive function and a recursive table settle', () => {
  const { fns } = solveWith(`local function loop(x) return loop(x) end
local function grow(t) return { next = grow(t), value = t } end
local function run() loop(1) return grow(2) end`);
  assert.equal(fns.loop.params[0].type, 'number');
  assert.deepEqual(fns.loop.returns, ['unknown']);
  // Nested no deeper than the limit.
  assert.ok((fns.grow.returns[0].match(/\{/g) ?? []).length <= 3, fns.grow.returns[0]);
});

test('a slot is solved apart, and again only when what it read changed', () => {
  // Each of three locals and the return once, each after the one it reads.
  const local = solveWith('local function f() local a = 123 local b = a local c = b return c end');
  assert.deepEqual(local.fns.f.returns, ['number']);
  assert.equal(local.walks, 4);
  // Two functions that do not read each other: one walk each.
  assert.equal(solveWith('local function f() return 1 end\nlocal function g() return "a" end').walks, 2);
});

test('slots that read each other settle from nothing, through locals, fields and calls, in any order', () => {
  // `inst.pct` holds only nil at first: `nil + ease()` has no type yet, which must not stay in the cycle.
  const throughField = `local function update(inst)
  local shown
  if inst.on then shown = inst.pct + ease(inst.pct) else inst.pct = nil shown = inst.pct end
  inst.pct = shown
  return shown
end
local function make(inst) inst.pct = 0 update(inst) end`;
  // `run` passes nil until its own caller gives a list.
  const recursive = `local function pick(targets, n) if n > 0 then pick(targets, n - 1) end return #targets end
local function run(targets) return pick(targets, 2) end
local function none() run(nil) end
local function find(list) local found = {} table.insert(found, list) return pick(found, 1) end`;
  // A value written, read back through another function and written again.
  const ring = `local Stack = Class(function(self) self.items = {} end)
function Stack:Top() local top = self.items[#self.items] return top and top.fx end
function Stack:Push(fx, priority)
  local old = self:Top()
  local item = { fx = fx, priority = priority or 0 }
  table.insert(self.items, item)
  if old ~= fx then self:Changed(self:Top(), item.priority) end
end
function Stack:Changed(fx, priority) self:Push(fx, priority) end`;
  for (const source of [throughField, recursive, ring]) {
    const { fns } = solveWith(source);
    for (const order of [1, 2, 3, 4, 5]) {
      assert.deepEqual(solveWith(source, { order }).fns, fns);
    }
  }
  assert.deepEqual(solveWith(throughField).fns.update.returns, ['number | undefined']);
});

test('what reads a slot given only nil reads its usage type later', () => {
  // The write of the field reads nothing else that would have it solved again.
  const { fns } = solveWith(`local Fish = Class(function(self, inst) self.rod = nil end)
function Fish:Set(rod) self.rod = rod if rod ~= nil then rod:AddTag("x") end end
function Fish:Clear() self:Set(nil) end
function Fish:Get() return self.rod end`);
  assert.deepEqual(fns['Fish:Get'].returns, ['EntityScript | undefined']);
});

test('one slot is solved alone, with only what it reads, as the solve of the file types it', () => {
  const source = `local Timer = Class(function(self, inst) self.inst = inst self.left = nil end)
function Timer:Start(time, target) self.left = time self.target = target target:AddTag("timed") end
function Timer:GetLeft(unit) return self.left, unit * 2 end
function Timer:IsDone(label) return true end
function Timer:Loop(n) local left = self.left self.left = left and left - n return left end
local function call(fn, value) return fn(value) end
local function double(x) return x * 2 end
local function run(timer) timer.components.timer:Start(3, timer) return call(double, 4) end`;
  const { functions } = indexDeclarations('components/timer.lua', source);
  const walksOf = slot => {
    const before = solverStats.walks;
    slotType(functions, slot);
    return solverStats.walks - before;
  };
  for (const fn of mergeTables(functions, [])) {
    fn.params.forEach(({ type }, key) => assert.equal(slotType(functions, { kind: 'param', id: fn.id, key }), type));
    (fn.returns ?? []).forEach((type, key) =>
      assert.equal(slotType(functions, { kind: 'result', id: fn.id, key }), type),
    );
    Object.entries(fn.locals).forEach(([key, type]) =>
      assert.equal(slotType(functions, { kind: 'local', id: fn.id, key }), type),
    );
  }
  const { id } = functions.find(({ name }) => name === 'Timer:IsDone');
  // The literal it returns; its parameter is not solved.
  assert.equal(walksOf({ kind: 'result', id, key: 0 }), 1);
  assert.equal(slotType(functions, { kind: 'result', id, key: 1 }), undefined);
});

test('a solve that does not settle names the function and the slot it changed', () => {
  assert.throws(
    () => solveWith(chain(5, '1'), { maxWalks: 1 }),
    /The types of .* did not settle after 1 walks; it last changed/,
  );
});

test('what a use requires flows back up through calls, locals and returns', () => {
  const { fns } = solveWith(`local function calculate(pos) return pos:HasTag("x") end
local function process(value) local p = value return calculate(p) end
local function run(data) return process(data) end
local function make() return nil end
local function use() local made = make() calculate(made) end`);
  assert.equal(fns.process.params[0].type, 'EntityScript');
  assert.equal(fns.process.locals.p, 'EntityScript');
  assert.equal(fns.run.params[0].type, 'EntityScript');
  // A requirement does not remove the values a slot is given: make returns nil.
  assert.deepEqual(fns.make.returns, ['undefined']);
});

test('requirements that disagree narrow nothing, and a requirement reaches only the version it reads', () => {
  const { fns } = solveWith(`local function entity(e) return e:HasTag("x") end
local function text(s) table.insert(s, 1) end
local function both(v) entity(v) text(v) end
local function reassigns(v) v = v or {} entity(v) end
local function twice(v) local a = v a = nil entity(a) end`);
  assert.equal(fns.both.params[0].type, 'unknown');
  assert.equal(fns.reassigns.params[0].type, 'unknown');
  assert.equal(fns.twice.params[0].type, 'unknown');
});

test('a read takes the assignments that reach it', () => {
  const { fns } = solveWith(`local function later() local a = 123 local b = a a = "later" return b end
local function select(out) out = out or {} table.insert(out, 1) return out end
local function count() local i = 0 while i < 3 do i = i + 1 end return i end`);
  assert.deepEqual(fns.later.returns, ['number']);
  assert.equal(fns.later.locals.a, 'number | string');
  // A parameter assigned in the function: its later reads take the assignment.
  assert.deepEqual(fns.select.returns, ['(unknown)[]']);
  // A loop's reads take the assignments of its body.
  assert.deepEqual(fns.count.returns, ['number']);
});

test('a condition narrows the reads it guards, and only those', () => {
  const { fns } = solveWith(`local function guard(x) if x ~= nil then return x end return 1 end
local function early(x) if not x then return end local y = x return y end
local function text(v) if type(v) == "string" then return v end end
local function both(x) local a = x and x .. "" return x end
local function run() guard(nil) guard("s") early(nil) early(1) both(nil) both("s") end`);
  assert.equal(fns.guard.params[0].type, 'string | undefined');
  assert.deepEqual(fns.guard.returns, ['number | string']);
  assert.equal(fns.early.locals.y, 'number');
  assert.deepEqual(fns.text.returns, ['string | undefined']);
  // Outside the branch the nil a caller passes stays.
  assert.deepEqual(fns.both.returns, ['string | undefined']);
});

test('fields of a table, and functions held in fields, parameters and locals', () => {
  const { fns } = solveWith(`local function calculate(pos) return pos:HasTag("x") end
local function run(data) calculate(data.position) return data.target:HasTag("y") end
local function make() return { position = 1, name = "a" } end
local function reads() local t = make() return t.name end
local function apply(fn) return fn(1) end
local function double(x) return x * 2 end
local function useapply() return apply(double) end
local Thing = Class(function(self, inst) self.fn = double end)
function Thing:Run() return self.fn(3) end
local function swap(child) child = child.entity calculate(child) end`);
  // What the uses of its fields require of a table.
  assert.equal(fns.run.params[0].type, '{ position: EntityScript; target: EntityScript }');
  assert.deepEqual(fns.reads.returns, ['string']);
  // A callback's result, and the arguments it is called with.
  assert.deepEqual(fns.useapply.returns, ['number']);
  assert.equal(fns.double.params[0].type, 'number');
  assert.deepEqual(fns['Thing:Run'].returns, ['number']);
  // Versions of a local can need different things: a table with an entity field, then an entity.
  assert.equal(fns.swap.params[0].type, '{ entity: EntityScript }');
});

test('the code uses a value as a kind: methods, operators, defaults and the fields of its class', () => {
  const source = `local Thing = Class(function(self, inst) self.inst = inst self.damage = 0 end)
function Thing:SetDamage(damage) self.damage = damage end
function Thing:Tag() self.inst:AddTag("x") end
local function far(a, b) return (a - b):LengthSq() end
local function scaled(v, n) local x, y, z = v:Get() return n * 2, x end
local function count(t, s) return #t, #s, s .. "x" end
local function tested(x) if type(x) == "table" then return #x end end
local function default(r) if r == nil then r = 4 end return r end
local function first(list) local best = 0 for _, v in ipairs(list) do if v > best then best = v end end return best end
local function holder(inst) inst.x = inst.x or make() inst:ListenForEvent("e", function(src) src:Remove() end) end
local function other(inst) inst.x = inst.x or inst end
function make() return CreateEntity() end`;
  const fns = solveWith(source).fns;
  // `self.inst` of an entity method makes the constructor's `inst` one, and `self.damage = 0` the value written.
  assert.equal(fns['function@1'].params[1].type, 'EntityScript');
  assert.equal(fns['Thing:SetDamage'].params[1].type, 'number');
  // A difference a vector's method is called on: both sides are vectors.
  assert.deepEqual(
    fns.far.params.map(param => param.type),
    ['Vector3', 'Vector3'],
  );
  // Three coordinates of `v:Get()`; a number or a vector, which `n * 2` takes, types nothing.
  assert.equal(fns.scaled.params[0].type, 'Vector3');
  assert.equal(fns.scaled.params[1].type, 'unknown');
  // `#t` alone a list; with `..` a string; tested with `type()` neither.
  assert.deepEqual(
    fns.count.params.map(param => param.type),
    ['(unknown)[]', 'string'],
  );
  assert.equal(fns.tested.params[0].type, 'unknown');
  // `if r == nil then r = 4 end`: of the kind of its default.
  assert.equal(fns.default.params[0].type, 'number');
  // `v > best` of `best = 0`: the loop value is a number.
  assert.deepEqual(fns.first.returns, ['number']);
  // A listener's first parameter is the entity that pushed the event, as the TS registration declares it.
  assert.equal(fns['function@10'].params[0].type, 'PrefabInstance');
  // Writes that read their own field (`inst.x = inst.x or ...`) settle on the same types in any order.
  const types = table => JSON.stringify(Object.values(table).map(fn => [fn.params, fn.returns, fn.locals]));
  for (const order of [1, 2, 3]) {
    assert.equal(types(solveWith(source, { order }).fns), types(fns));
  }
});

test('a value the code calls is a function, also a field set elsewhere that the file reads through its component', () => {
  const source = `local Thing = Class(function(self, inst) self.inst = inst self.onhit = nil end)
function Thing:SetOnHit(fn) self.onhit = fn end
function Thing:Hit(attacker) if attacker.components.thing.onhit ~= nil then attacker.components.thing.onhit(attacker) end end
local function apply(cb, x) return cb(x) end
return Thing`;
  const fns = solve(source, 'components/thing.lua');
  assert.equal(fns['Thing:SetOnHit'].params[1].type, 'function');
  assert.equal(fns.apply.params[0].type, 'function');
  // `attacker.components.thing` in components/thing.lua is the file's class: its field, given only nil here, holds
  // what the call requires otherwise.
  const types = fileTypes('components/thing.lua', source);
  const reads = [];
  walkLua(indexDeclarations('components/thing.lua', source).chunk, node => {
    if (node.type === 'MemberExpression' && node.identifier.name === 'onhit') {
      reads.push(node);
    }
  });
  assert.deepEqual([...new Set(reads.map(node => typeText(types.typeOf(node))))], ['function | undefined']);
});

test('a function kept by an entity slot or a ported component gets the parameters the TS callback type declares', () => {
  const fns = solve(
    `local function onsleep(inst) end
local function onequip(inst, owner) end
local function keeptarget(inst, target) end
local function fn()
  local inst = CreateEntity()
  inst.OnEntitySleep = onsleep
  inst:AddComponent("equippable")
  inst.components.equippable:SetOnEquip(onequip)
  local combat = inst:AddComponent("combat")
  combat:SetKeepTargetFunction(keeptarget)
  return inst
end`,
    'prefabs/example.lua',
  );
  assert.deepEqual(
    fns.onsleep.params.map(p => p.type),
    ['PrefabInstance'],
  );
  assert.deepEqual(
    fns.onequip.params.map(p => p.type),
    ['PrefabInstance', 'PrefabInstance'],
  );
  assert.deepEqual(
    fns.keeptarget.params.map(p => p.type),
    ['PrefabInstance', 'PrefabInstance'],
  );
});

test('an engine global returns what TS declares: TheSim:FindEntities an entity list, TheSim:GetTickTime a number', () => {
  const fns = solve(`local function near(inst)
  local x, y, z = inst.Transform:GetWorldPosition()
  local found = TheSim:FindEntities(x, y, z, 4)
  for _, each in ipairs(found) do each:Remove() end
  for key in pairs(found) do print(key) end
  return TheSim:GetTickTime(), GetTick()
end`);
  assert.equal(fns.near.locals.found, 'PrefabInstance[]');
  assert.deepEqual(fns.near.returns, ['number', 'number']);
  assert.equal(fns.near.sources.locals.found, 'declaration');
  // ipairs gives the declared element type. pairs gives no key type: Lua may key the same table by its elements.
  assert.equal(fns.near.locals.each, 'PrefabInstance');
  assert.equal(fns.near.locals.key, 'unknown');
});

test('what TheWorld.ts and TurfMap declare types the fields of TheWorld and the methods of its map', () => {
  const { locals } = solve(`local _world = TheWorld
local function f(pt)
  local map = TheWorld.Map
  local aliased = _world.Map
  local pathfinder = TheWorld.Pathfinder
  local col, row = map:GetTileCoordsAtPoint(pt:Get())
  local tile = _world.Map:GetTileAtPoint(pt:Get())
  local missing = map:NoSuchMethod()
  local lower = TheWorld.map
end`).f;
  assert.equal(locals.map, 'TurfMap');
  assert.equal(locals.aliased, 'TurfMap');
  assert.equal(locals.pathfinder, 'Pathfinder');
  assert.deepEqual([locals.col, locals.row, locals.tile], ['number', 'number', 'number']);
  // One the port lacks, and a private field of the TS class.
  assert.deepEqual([locals.missing, locals.lower], ['unknown', 'unknown']);
});

test('a field of a generic component reads as what bounds its type parameter', () => {
  const { locals } = solve(`local function f(inst)
  local home = inst.components.homeseeker.home
  local method = inst.components.homeseeker:GetHome()
  local leader = inst.components.follower.leader
end`).f;
  // HomeSeeker<T extends Home>, of which PrefabInstance declares HomeSeeker<PrefabInstance>.
  assert.equal(locals.home, 'PrefabInstance | undefined');
  assert.equal(locals.method, 'PrefabInstance | undefined');
  // Follower<Target> bounds it by nothing: an entity, as scaffolds write its argument.
  assert.equal(locals.leader, 'PrefabInstance | undefined');
});

test('a call of an overloaded function returns what the overload its string picks does', () => {
  const { functions } = indexDeclarations(
    'prefabs/x.lua',
    `local BIG = "collapse_big"
local function f(name, small)
  local big = SpawnPrefab(BIG)
  local shatter = SpawnPrefab("shatter")
  local spider = SpawnPrefab("spider")
  local any = SpawnPrefab(name)
  local either = SpawnPrefab(small and "collapse_small" or "spider")
end`,
  );
  const { locals } = mergeTables(functions, []).find(({ name }) => name === 'f');
  assert.equal(locals.big, 'CollapseFxInstance | undefined');
  assert.equal(locals.shatter, 'ShatterFxInstance | undefined');
  // Another prefab, and one that is not known, which may be any.
  for (const name of ['spider', 'any', 'either']) {
    assert.equal(locals[name], 'PrefabInstance | undefined', name);
  }
});

test('a global or component call returns what TS declares: same exports, SpawnPrefab and a re-exported component', () => {
  const fns = solve(`local function f(inst)
  local fx = SpawnPrefab("collapse_small")
  local dead = IsEntityDead(inst)
  local hat = inst.components.inventory:GetEquippedItem(EQUIPSLOTS.HEAD)
  return fx, dead, hat
end`);
  // SpawnPrefab is overloaded by the prefab's name; IsEntityDead a PUBLIC_FUNCTIONS `same` export of componentutil.ts.
  assert.equal(fns.f.locals.fx, 'CollapseFxInstance | undefined');
  assert.equal(fns.f.locals.dead, 'boolean');
  // inventory.ts re-exports CreatureInventory as Inventory.
  assert.equal(fns.f.locals.hat, 'ItemEntity | null');
  assert.deepEqual(Object.values(fns.f.sources.locals), ['declaration', 'declaration', 'declaration']);
});

test('the table and typeOf type a value by its uses alike, but typeOf keeps what they say loosely', () => {
  const source = `local function negate(a) return -a end
local function count(a) return #a end
local function tag(a) return a:HasTag("x") end
local function clear(a) return a:HasTag("x") end
local function reset() clear(nil) end
local function find(inst)
  local target = nil
  if inst.near then target = "near" end
  return target
end`;
  const file = 'prefabs/usage.lua';
  const index = indexDeclarations(file, source);
  let evaluateDesc;
  const table = mergeTables(index.functions, [], { solver: { onSolved: fn => (evaluateDesc = fn) } });
  const fns = Object.fromEntries(table.map(fn => [fn.name, fn]));
  const loose = {};
  walkLua(index.chunk, node => {
    if (node.type === 'FunctionDeclaration') {
      loose[node.identifier.name] = typeText(evaluateDesc(index.describe(node.parameters[0])));
    }
  });
  assert.equal(fns.negate.params[0].type, 'unknown');
  assert.equal(loose.negate, 'number | Vector3');
  assert.equal(fns.count.params[0].type, '(unknown)[]');
  assert.equal(fns.tag.params[0].type, 'EntityScript');
  assert.equal(loose.tag, 'EntityScript');
  // Only nil is given: the uses tell the rest, in both.
  assert.equal(fns.clear.params[0].type, 'EntityScript | undefined');
  assert.equal(loose.clear, 'EntityScript | undefined');
  // Nil in one version adds no usage type to the value of another.
  assert.equal(fns.find.locals.target, 'string | undefined');
});

test('a read under a computed key is what the table holds, or nil', () => {
  const fns = solve(`local NAMES = { ["a"] = "x", ["b-c"] = "y" }
local LIST = {}
for i = 1, 3 do table.insert(LIST, "s") end
local SIZES = { small = { r = 1 }, big = { r = 2 } }
local OFFSETS = { { 1, 2, false } }
local function name(key) return NAMES[key] end
local function radius(key) return SIZES[key].r end
local function each() for i = 1, #LIST do local v = LIST[i] end end
local function first() local offset = OFFSETS[1] local x = offset[1] return x end
local function foreign(t, key) return t[key] end`);
  assert.deepEqual(fns.name.returns, ['string | undefined']);
  assert.deepEqual(fns.radius.returns, ['number']);
  // The index comes from the list itself, so it has an item there.
  assert.equal(fns.each.locals.v, 'string');
  // Its position says which kind it is, and the type of the list does not tell.
  assert.deepEqual(fns.first.returns, ['unknown']);
  assert.deepEqual(fns.foreign.returns, ['unknown']);
});

test('what functions put in a table under computed keys comes back from its reads and loops', () => {
  const source = `local Sources = Class(function(self, inst) self.inst = inst self.sources = {} self.list = {} end)
function Sources:Add(key) self.sources[key] = { amount = 1 } table.insert(self.list, { x = 1, z = 2 }) end
function Sources:Get(key) return self.sources[key] end
function Sources:Sum() for key, source in pairs(self.sources) do local amount = source.amount end end
function Sources:Swap(a, b) local held = self.list[a] self.list[a] = self.list[b] self.list[b] = held end
function Sources:Remove(key) self.sources[key] = nil end`;
  const { fns } = solveWith(source);
  assert.deepEqual(fns['Sources:Get'].returns, ['{ amount: number } | undefined']);
  assert.equal(fns['Sources:Sum'].locals.source, '{ amount: number }');
  assert.equal(fns['Sources:Sum'].locals.amount, 'number');
  assert.equal(fns['Sources:Swap'].locals.held, '{ x: number; z: number } | undefined');
  // An item taken out and put back keeps no type that a field had only for want of evidence.
  for (const order of [1, 7, 99]) {
    assert.deepEqual(solveWith(source, { order }).fns, fns);
  }
});

test('the uses of a table made with some fields, or none, add those it gets later', () => {
  const fns = solve(`local function record(list)
  local entry = {}
  entry.time = GetTime() + 1
  local counter = { count = 0 }
  if counter.late > 1 then return end
  local n = entry.time - 1
end`);
  assert.equal(fns.record.locals.entry, '{ time: number }');
  assert.match(fns.record.locals.counter, /^\{ count: number; late\?: /);
});
