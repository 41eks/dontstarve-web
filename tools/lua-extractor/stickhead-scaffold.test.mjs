import assert from 'node:assert/strict';
import test from 'node:test';

import ts from 'typescript';
import { LuaFactory } from 'wasmoon';

import { unexecutedRegions } from './lua-source.mjs';
import { emitSourceScaffold, emitStickHeadScaffold, parseSourceScaffold } from './stickhead-scaffold.mjs';

test('selects nested widget sources and crafting helpers without allowing traversal', () => {
  const file = 'widgets/redux/craftingmenu_widget.lua';
  const selector = 'CraftingMenuWidget:MakeFrame';
  assert.deepEqual(parseSourceScaffold(file + '#' + selector), { file, selector });
  assert.equal(parseSourceScaffold('crafting_sorting.lua#DefaultSort:Refresh').file, 'crafting_sorting.lua');
  assert.equal(
    parseSourceScaffold('craftingmenuprofile.lua#CraftingMenuProfile:Save').selector,
    'CraftingMenuProfile:Save',
  );
  assert.equal(
    parseSourceScaffold('screens/redux/wardrobepopupgridloadout.lua#GridWardrobePopupScreen:Close').file,
    'screens/redux/wardrobepopupgridloadout.lua',
  );
  assert.equal(parseSourceScaffold('screens/playerhud.lua#PlayerHud:OnControl').file, 'screens/playerhud.lua');
  assert.equal(parseSourceScaffold('input.lua#Input:ResolveVirtualControls').selector, 'Input:ResolveVirtualControls');
  assert.equal(parseSourceScaffold('prefabutil.lua#deployablekititem_ondeploy').file, 'prefabutil.lua');
  assert.throws(() => parseSourceScaffold('widgets/../private.lua#load'), /Expected --scaffold/);
});

test('scaffolds branch conditions, multiline statements and early returns in source order', () => {
  const source = [
    'local function update(enabled)',
    '    if enabled then',
    '        update_value(',
    '            1)',
    '    elseif has_value() then',
    '        return false',
    '    else',
    '        reset_value()',
    '    end',
    'end',
  ].join('\r\n');
  const output = emitStickHeadScaffold(source, 'prefabs/stickheads.lua', 'update');

  assert.match(output, /import type { update as LuaSignature } from '\.\/stickheads\.schema';/);
  assert.match(output, /if \(\n\/\/ Lua 2: enabled\nTODO<boolean>\(2\)/);
  assert.match(output, /\/\/ Lua 3-4: update_value\(\n\/\/   1\)\nTODO<void>\(3\);/);
  assert.match(output, /} else if \(\n\/\/ Lua 5: has_value\(\)\nTODO<boolean>\(5\)/);
  assert.match(output, /\/\/ Lua 6: return false\nreturn TODO<ReturnType<LuaSignature>>\(6\);/);
  assert.match(output, /} else {\n\/\/ Lua 8: reset_value\(\)\nTODO<void>\(8\);/);
  assert.match(output, /\/\/ Lua 10: fill the fallthrough return\.\nreturn TODO<ReturnType<LuaSignature>>\(10\);/);
  assert.throws(() => emitStickHeadScaffold(source, 'prefabs/stickheads.lua', 'missing'), /Available: update/);
});

test('scaffolds boolean control flow and drafts calls while leaving unresolved Lua values as TODOs', () => {
  const source = [
    'local function onenter(inst)',
    '    if not (inst:CanStandUp() or inst.ready and inst:WantsToMoveForward()) then',
    '        inst.sg:GoToState("idle_hiding")',
    '        return true',
    '    end',
    '    inst:Configure({})',
    '    return 0',
    'end',
  ].join('\n');
  const output = emitSourceScaffold(source, 'stategraphs/SGexample.lua', 'onenter');

  assert.match(
    output,
    /!\(\n\/\/ JS draft: inst.CanStandUp\(\)\nTODO<boolean>\(2\) \|\|\n\(\n\/\/ JS draft: inst.ready\nTODO<boolean>\(2\) &&\n\/\/ JS draft: inst.WantsToMoveForward\(\)\nTODO<boolean>\(2\)\n\)\n\)/,
  );
  assert.match(
    output,
    /\/\/ Lua 3: inst.sg:GoToState\("idle_hiding"\)\n\/\/ JS draft: inst.sg.goToState\("idle_hiding"\);\nTODO<void>\(3\);/,
  );
  assert.match(output, /\/\/ Lua 4: return true\nreturn true;/);
  assert.match(output, /\/\/ Lua 6: inst:Configure\(\{\}\)\nTODO<void>\(6\);/);
  assert.match(output, /\/\/ Lua 7: return 0\nreturn 0;/);
});

test('scaffolds nil comparisons and returns while drafting equality between unresolved values', () => {
  const source = [
    'local function update(inst)',
    '    if inst.target ~= nil then',
    '        inst:SetTarget(nil)',
    '    elseif nil == inst.fallback then',
    '        return nil',
    '    elseif inst.target ~= inst.fallback then',
    '        return false',
    '    elseif nil then',
    '        return true',
    '    end',
    '    return inst.target == nil',
    'end',
  ].join('\n');
  const output = emitSourceScaffold(source, 'stategraphs/SGexample.lua', 'update');

  assert.match(
    output,
    /if \(\n\/\/ Lua 2: inst.target ~= nil\n\/\/ JS draft: \(inst.target !== undefined\)\nTODO<unknown>\(2\) !== undefined\n\) \{/,
  );
  assert.match(output, /\/\/ JS draft: inst.SetTarget\(undefined\);\nTODO<void>\(3\);/);
  assert.match(
    output,
    /} else if \(\n\/\/ Lua 4: nil == inst.fallback\n\/\/ JS draft: \(undefined === inst.fallback\)\nundefined === TODO<unknown>\(4\)\n\) \{\n\/\/ Lua 5: return nil\nreturn undefined;/,
  );
  assert.match(output, /\/\/ JS draft: \(inst.target !== inst.fallback\)\nTODO<unknown>\(6\) !== TODO<unknown>\(6\)/);
  assert.match(output, /\/\/ Lua 8: nil\nfalse\n\) \{/);
  assert.match(
    output,
    /\/\/ Lua 11: return inst.target == nil\n\/\/ JS draft: return \(inst.target === undefined\);\nreturn TODO<unknown>\(11\) === undefined;/,
  );
});

test('drafts stategraph calls on an sg field under their StateGraphInstance names', () => {
  const source = [
    'local function onupdate(inst)',
    '    if inst.sg:HasStateTag("busy") and inst.sg:GetTimeInState() > 1 then',
    '        inst.sg:AddStateTag("idle")',
    '    end',
    '    inst.sg:PreviewAction()',
    '    inst.brain:GoToState("idle")',
    'end',
  ].join('\n');
  const output = emitSourceScaffold(source, 'stategraphs/SGexample.lua', 'onupdate');

  assert.match(output, /\/\/ JS draft: inst.sg.hasStateTag\("busy"\)\nTODO<boolean>\(2\)/);
  assert.match(output, /\/\/ JS draft: \(inst.sg.GetTimeInState\(\) > 1\)\nTODO<number>\(2\) > 1/);
  assert.match(output, /\/\/ JS draft: inst.sg.addStateTag\("idle"\);\nTODO<void>\(3\);/);
  // Methods without a TS form, and other receivers, keep the Lua name.
  assert.match(output, /\/\/ JS draft: inst.sg.PreviewAction\(\);\nTODO<void>\(5\);/);
  assert.match(output, /\/\/ JS draft: inst.brain.GoToState\("idle"\);\nTODO<void>\(6\);/);
});

test('drafts entity tasks with the Lua extra arguments in a closure', () => {
  const source = [
    'local function onequip(inst, owner)',
    '    inst.task = inst:DoPeriodicTask(TUNING.PERIOD, healowner, nil, owner)',
    '    inst:DoPeriodicTask(1, tick, 0.5)',
    '    inst:DoPeriodicTask(1, tick, nil)',
    '    owner:DoTaskInTime(0, onhit, inst, 2)',
    '    inst:DoTaskInTime(0, inst.Remove)',
    '    inst:DoTaskInTime(0, inst.ListenForEvent, "ping", onping)',
    '    inst:DoTaskInTime(0, fns.Toggle, true)',
    'end',
    'inst.components.equippable:SetOnEquip(onequip)',
  ].join('\n');
  const output = emitSourceScaffold(source, 'prefabs/example.lua', 'onequip');

  // A nil initialdelay is left out: both default it to the period.
  assert.match(
    output,
    /\/\/ JS draft: inst\.task = inst\.DoPeriodicTask\(TUNING\.PERIOD, inst => healowner\(inst, owner\)\);/,
  );
  assert.match(output, /\/\/ JS draft: inst\.DoPeriodicTask\(1, tick, 0\.5\);/);
  assert.match(output, /\/\/ JS draft: inst\.DoPeriodicTask\(1, tick\);/);
  // The closure's parameter does not shadow an argument it passes on.
  assert.match(output, /\/\/ JS draft: owner\.DoTaskInTime\(0, entity => onhit\(entity, inst, 2\)\);/);
  // An EntityScript method by reference is a method call on the task's inst; a table's function is not.
  assert.match(output, /\/\/ JS draft: inst\.DoTaskInTime\(0, inst => inst\.remove\(\)\);/);
  assert.match(output, /\/\/ JS draft: inst\.DoTaskInTime\(0, inst => inst\.ListenForEvent\("ping", onping\)\);/);
  assert.match(output, /\/\/ JS draft: inst\.DoTaskInTime\(0, inst => fns\.Toggle\(inst, true\)\);/);
});

test('drafts optional entity fields with ! and SpawnPrefab at an entity through its world services', () => {
  const source = [
    'local function OnExplodeFn(inst, owner)',
    '    inst.SoundEmitter:KillSound("hiss")',
    '    SpawnPrefab("explode_small").Transform:SetPosition(inst.Transform:GetWorldPosition())',
    '    SpawnPrefab("ash").Transform:SetPosition(owner.Transform:GetWorldPosition())',
    '    SpawnPrefab("ash").Transform:SetPosition(0, 0, 0)',
    '    inst.components.explosive:OnBurnt()',
    '    inst.components.explosive.explosivedamage = TUNING.GUNPOWDER_DAMAGE',
    '    if inst.components.explosive ~= nil then',
    '        return',
    '    end',
    'end',
    'inst.components.inventoryitem:SetOnPutInInventoryFn(OnExplodeFn)',
  ].join('\n');
  const output = emitSourceScaffold(source, 'prefabs/example.lua', 'OnExplodeFn');

  // What is done with an entity is code, and its type declares the ported components that PrefabInstance does not.
  assert.match(output, /\ninst\.SoundEmitter!\.KillSound\("hiss"\);/);
  assert.match(output, /\nSpawnPrefab\("explode_small", inst\.getPosition\(\)\);/);
  assert.match(output, /\nSpawnPrefab\("ash", owner\.getPosition\(\)\);/);
  assert.match(output, /\ninst\.components\.explosive!\.OnBurnt\(\);/);
  assert.match(output, /\/\/ JS draft: inst\.components\.explosive!\.explosivedamage = TUNING\.GUNPOWDER_DAMAGE;/);
  // Compared with nil, the field keeps its plain form.
  assert.match(output, /\ninst\.components\.explosive !== undefined\n/);
});

test('drafts Vector3 locals as three.js vectors, math functions as Math and Transform:SetPosition', () => {
  const source = [
    'local function PlayThunderSound(lighting, scale)',
    '    if not lighting:IsValid() then',
    '        return',
    '    end',
    '    local pos = Vector3(lighting.Transform:GetWorldPosition())',
    '    local other = SpawnPrefab("wilson")',
    '    local pos0 = other:GetPosition()',
    '    local diff = pos - pos0',
    '    local distsq = diff:LengthSq()',
    '    local normpos = pos',
    '    if distsq > 100 then',
    '        local normdiff = diff * (10 / math.sqrt(distsq))',
    '        normpos = pos0 + normdiff',
    '    end',
    '    local flipped = -normpos',
    '    local unit = flipped:GetNormalized()',
    '    local angle = math.atan(unit.z, unit.x) + math.pi',
    '    local same = pos == pos0',
    '    local mixed = scale * 2',
    '    local twice = Vector3(1, 0, 2) * scale',
    '    local speed = Vector3(lighting.Physics:GetVelocity()):Length()',
    '    unit:Normalize()',
    '    lighting.Transform:SetPosition(normpos:Get())',
    '    lighting.Transform:SetPosition(other.Transform:GetWorldPosition())',
    '    lighting.Transform:SetPosition(1, 0, 2)',
    '    local x = lighting.Transform:GetWorldPosition()',
    '    local r = math.random(3)',
    'end',
    'inst:DoTaskInTime(0, PlayThunderSound)',
  ].join('\n');
  const output = emitSourceScaffold(source, 'prefabs/example.lua', 'PlayThunderSound');
  // A draft, or code once none of it is unknown.
  const draft = text => assert.ok(output.includes(`// JS draft: ${text}\n`) || output.includes(`\n${text}\n`), text);

  assert.match(output, /!\(\nlighting\.isValid\(\)\n\)/);
  draft('let pos = lighting.getPosition();');
  draft('let pos0 = other.getPosition();');
  draft('let diff = pos.clone().sub(pos0);');
  draft('let distsq = diff.lengthSq();');
  // normpos is a vector in both of its assignments.
  draft('let normdiff = diff.clone().multiplyScalar(10 / Math.sqrt(distsq));');
  draft('normpos = pos0.clone().add(normdiff);');
  draft('let flipped = normpos.clone().negate();');
  draft('let unit = flipped.clone().normalize();');
  draft('let angle = (Math.atan2(unit.z, unit.x) + Math.PI);');
  draft('let same = pos.equals(pos0);');
  assert.match(output, /\nlet mixed = scale \* 2;\n/);
  // A new vector needs no copy.
  draft('let twice = new Vector3(1, 0, 2).multiplyScalar(scale);');
  draft('lighting.copyPosition(normpos);');
  draft('lighting.copyPosition(other.getPosition());');
  draft('lighting.setPosition(1, 0, 2);');
  draft('let r = Math.floor(Math.random() * 3) + 1;');
  // Normalize changes the vector in place, and GetWorldPosition returns three values: no draft.
  assert.doesNotMatch(output, /JS draft: unit\./);
  assert.doesNotMatch(output, /JS draft: let x =/);
  assert.doesNotMatch(output, /JS draft: let speed =/);
});

test('keeps Lua method names on names known to hold no entity', () => {
  const source = [
    'local function onworked(inst, worker, workleft)',
    '    local ground = TheWorld',
    '    local count = 0',
    '    local target = worker',
    '    ground:HasTag("cave")',
    '    workleft:Remove()',
    '    count:IsValid()',
    '    target:PushEvent("worked")',
    '    worker:Remove()',
    'end',
    'local function onisday(inst, isday)',
    '    isday:Remove()',
    'end',
    'inst.components.workable:SetOnWorkCallback(onworked)',
    'inst:WatchWorldState("isday", onisday)',
  ].join('\n');
  const worked = emitSourceScaffold(source, 'prefabs/example.lua', 'onworked');
  const draft = (output, text) =>
    assert.ok(output.includes(`// JS draft: ${text}\n`) || output.includes(`\n${text}\n`), text);

  // A local holding TheWorld or a number, and workable's workleft, are no entities.
  draft(worked, 'ground.HasTag("cave");');
  draft(worked, 'workleft.Remove();');
  draft(worked, 'count.IsValid();');
  // Any other name is drafted as an entity.
  draft(worked, 'target.PushEvent("worked");');
  draft(worked, 'worker.remove();');
  // WatchWorldState calls fn(inst, value).
  draft(emitSourceScaffold(source, 'prefabs/example.lua', 'onisday'), 'isday.Remove();');
});

test('drafts or between boolean methods as ||, Lua indices with a note, and names per function scope', () => {
  const source = [
    'local function update(inst, t, inst2, entity, taskInst)',
    '    local either = inst:HasTag("a") or inst:HasTag("b")',
    '    local valid = inst:IsValid() or inst.sg:HasStateTag("busy")',
    '    local mutating = inst.sg and inst.sg:HasStateTag("busy") or nil',
    '    local first = t[1]',
    '    local keyed = t[k]',
    '    local pos = Vector3(1, 0, 0)',
    '    local moved = pos + pos',
    '    inst:DoTaskInTime(0, onhit, inst, entity, taskInst)',
    '    inst:DoTaskInTime(0, function(inst2, pos)',
    '        local shifted = pos + pos',
    '    end)',
    '    local function count()',
    '        local pos = 1',
    '        return pos + pos',
    '    end',
    'end',
  ].join('\n');
  const output = emitSourceScaffold(source, 'prefabs/example.lua', 'update');
  // A draft, or code once none of it is unknown.
  const flat = text => text.replace(/\s+/g, '');
  const code = flat(output.replace(/^\/\/.*$/gm, ''));
  const draft = text => assert.ok(output.includes(`// JS draft: ${text}\n`) || code.includes(flat(text)), text);

  // `false ?? true` is false: between booleans `or` is `||`.
  draft('let either = (inst.hasTag("a") || inst.hasTag("b"));');
  draft('let valid = (inst.isValid() || inst.sg!.hasStateTag("busy"));');
  // `a and b or nil` with a boolean b is nil unless both hold, as `(a && b) || undefined` is.
  draft('let mutating = ((inst.sg && inst.sg.hasStateTag("busy")) || undefined);');
  draft('let first = t[1 /* Lua 1-based */];');
  draft('let keyed = t[k];');
  // The outer vector local stays one though an inner function's own `pos` is a number.
  draft('let moved = pos.clone().add(pos);');
  // A closure parameter that shadows none of the names passed on, even when all three usual ones are.
  draft('inst.DoTaskInTime(0, _taskInst => onhit(_taskInst, inst, entity, taskInst));');
});

test('drafts entity calls in their lua-api-map form and leaves other receivers in Lua names', () => {
  const source = [
    'local function OnHit(self, inst)',
    '    if inst:HasTags("a", "b") or inst:HasAnyTag({ "c" }) then',
    '        inst:AddTag("NOCLICK")',
    '    end',
    '    inst.entity:AddTag("FX")',
    '    self.inst:Remove()',
    'end',
  ].join('\n');
  const output = emitSourceScaffold(source, 'components/example.lua', 'OnHit');

  assert.match(output, /\ninst.HasTags\(\["a", "b"\]\) \|\|\n/);
  assert.match(output, /\ninst.HasOneOfTags\(\["c"\]\)\n/);
  assert.match(output, /\ninst.addTag\("NOCLICK"\);/);
  assert.match(output, /\ninst.addTag\("FX"\);/);
  assert.match(output, /\/\/ JS draft: self.inst.remove\(\);\nTODO<void>\(6\);/);
});

test('drafts concatenation, assert, locals and the and/or value idioms', () => {
  const source = [
    'local function onfoodtype(self, new, eater)',
    '    assert(self.foodtype ~= self.secondaryfoodtype, "types must differ")',
    '    self.inst:AddTag("edible_"..new.."_`${x}`")',
    '    local value = self.getfn ~= nil and self.getfn(self.inst) or self.value',
    '    local ignore = not self.degrades or value < 0 or eater ~= nil and eater.ignores',
    '    local name = self.name or "food"',
    '    return -value',
    'end',
  ].join('\n');
  const output = emitSourceScaffold(source, 'components/example.lua', 'onfoodtype');

  assert.match(
    output,
    /\/\/ JS draft: if \(!\(self\.foodtype !== self\.secondaryfoodtype\)\) \{ throw new Error\("types must differ"\); \}\nTODO<void>\(2\);/,
  );
  assert.match(output, /\/\/ JS draft: self\.inst\.addTag\(`edible_\$\{_new\}_\\`\\\$\{x\}\\``\);/);
  assert.match(
    output,
    /\/\/ JS draft: let value = \(\(self\.getfn !== undefined\) \? self\.getfn\(self\.inst\) : self\.value\);\nlet value = TODO<number>\(4\);/,
  );
  assert.match(
    output,
    /\/\/ JS draft: let ignore = \(\(!self\.degrades \|\| \(value < 0\)\) \|\| \(\(eater !== undefined\) && eater\.ignores\)\);/,
  );
  assert.match(output, /\/\/ JS draft: let name = \(self\.name \?\? "food"\);/);
  assert.match(output, /\nreturn -value;/);
});

test('scaffolds pairs loops with a choice of entry iterator and drafts indexed updates', () => {
  const file = 'components/crittertraits.lua';
  const source = [
    'function CritterTraits:DecayTraits()',
    '    for k,v in pairs(self.traitscore) do',
    '        if v == nil then break end',
    '        self.traitscore[k] = math.max(v - (TUNING.CRITTER_TRAITS[k].decay * DECAY_TICK_RATE), TRAIT_MIN)',
    '    end',
    'end',
  ].join('\n');
  const output = emitSourceScaffold(source, file, 'CritterTraits:DecayTraits', [
    { file, kind: 'loop', startLine: 2, endLine: 4 },
  ]);

  assert.match(
    output,
    /\/\/ Lua 2: pairs\(self.traitscore\)\n\/\/ JS draft: for \(let \[k, v\] of Object.entries\(self.traitscore\)\) \{/,
  );
  assert.match(
    output,
    /for \(let \[k, v\] of TODO<Iterable<\[unknown, number \| undefined\]>>\(2\)\) \{\n\/\/ Lua 2-4 \(loop body\): no recorded scenario/,
  );
  assert.match(output, /\/\/ Lua 3: break\nbreak;/);
  assert.match(
    output,
    /\/\/ JS draft: self.traitscore\[k\] = Math.max\(\(v - \(TUNING.CRITTER_TRAITS\[k\].decay \* DECAY_TICK_RATE\)\), TRAIT_MIN\);\nTODO<void>\(4\);/,
  );
});

test('leaves the iterable of a custom iterator as the TODO and generates valid loop bindings for Lua names', () => {
  const source = [
    'local function update(inst)',
    '    for class,TODO in pairs(inst.scores) do end',
    '    local pairs = inst.iterator',
    '    for k,v in pairs(inst.scores) do inst:Update(k, v) end',
    'end',
  ].join('\n');
  const output = emitSourceScaffold(source, 'components/example.lua', 'update');

  assert.match(output, /for \(let \[_class, _TODO\] of TODO<Iterable<\[unknown, unknown\]>>\(2\)\)/);
  assert.match(
    output,
    /\/\/ Lua 4: pairs\(inst.scores\)\nfor \(let \[k, v\] of TODO<Iterable<\[unknown, unknown\]>>\(4\)\)/,
  );
  assert.match(output, /\/\/ JS draft: inst.Update\(k, v\);\nTODO<void>\(4\);/);
});

test('scaffolds the body of every loop kind statement by statement', () => {
  const body = lua => {
    const source = `local function f(self, item)\n${lua}\nend`;
    const output = emitSourceScaffold(source, 'components/example.lua', 'f');
    assert.deepEqual(ts.transpileModule(output, { reportDiagnostics: true }).diagnostics, [], lua);
    return output;
  };

  // The index is unused: the values alone. The body keeps its own `if`.
  const values = body('for i, v in ipairs(self.tags) do\nif item:HasTag(v) then\nreturn true\nend\nend');
  assert.match(values, /\/\/ JS draft: for \(let v of self.tags\) \{\nfor \(let v of TODO<Iterable<string>>\(2\)\) \{/);
  assert.match(values, /\/\/ Lua 3: item:HasTag\(v\)\nitem.hasTag\(v\)\n\) \{\n\/\/ Lua 4: return true\nreturn true;/);
  // The index is used: it counts from 1.
  assert.match(
    body('for i, v in ipairs(self.tags) do self.order[v] = i end'),
    /i counts from 1, as in Lua\.\n.*\nfor \(let \[i, v\] of TODO<Iterable<\[number, unknown\]>>\(2\)\)/,
  );

  // Literal bounds are code; a computed bound is evaluated once.
  assert.match(body('for i = 10, 1, -1 do item:Use(i) end'), /for \(let i = 10; i >= 1; i--\) \{/);
  assert.match(
    body('for i = 1, self.count do item:Use(i) end'),
    /JS draft: for \(let i = 1; i <= self.count; i\+\+\) \{\nfor \(let i = 1, last = TODO<number>\(2\); i <= last; i\+\+\) \{/,
  );
  assert.match(body('for i = 1, 9, self.step do item:Use(i) end'), /step > 0 \? i <= 9 : i >= 9; i \+= step\)/);
  // Lua iterates on regardless of an assignment to its loop variable.
  assert.match(
    body('for i = 1, 3 do i = i + 1 end'),
    /for \(let counter = 1; counter <= 3; counter\+\+\) \{\nlet i = counter;\nvoid \[i\];\n\/\/ Lua 2: i = i \+ 1/,
  );

  assert.match(
    body('while self.n > 0 do item:Use() end'),
    /while \(\n\/\/ Lua 2: self.n > 0\n\/\/ JS draft: \(self.n > 0\)\nTODO<number>\(2\) > 0\n\) \{\n\/\/ Lua 2: item:Use\(\)/,
  );
  assert.match(
    body('repeat local done = item:IsValid() until done'),
    /`until` reads the body's done: declare it before the loop\.\ndo \{\n[^}]*\} while \(!\(\n\/\/ Lua 2: done\n/,
  );
});

test('lists the functions, branches and loop bodies a run did not reach, and marks them in the scaffold', async () => {
  const source = [
    'local function OnHit(inst)', // 1: never called
    '    inst.hit = true',
    'end',
    'local function fn(master, items)', // 4
    '    local inst = { tasks = {} }',
    '    if master then',
    '        inst.master = true',
    '    elseif items == nil then', // 8: not reached when master
    '        inst.client = true',
    '    else',
    '        inst.other = true',
    '    end',
    '    for _, item in ipairs(items) do', // 13: empty list
    '        inst.item = item',
    '    end',
    '    inst.OnSave = function(data)', // 16: assigned, never called
    '        data.saved = true',
    '    end',
    '    if master then inst.fast = true end', // 19: one line
    '    local handlers = { onremove = function() end }', // 20
    '    return inst',
    'end',
    'return fn(true, {})',
  ].join('\n');
  // The recorder's hooks: executed lines and the linedefined of each entered function of the file.
  const lua = await new LuaFactory().createEngine();
  try {
    lua.global.set('source', source);
    const { lines, entered } = lua.doStringSync(`
      local lines, entered = {}, {}
      debug.sethook(function(event, line)
        local info = debug.getinfo(2, "S")
        if info.source ~= "@test.lua" then return end
        if event == "line" then lines[#lines + 1] = line else entered[#entered + 1] = info.linedefined end
      end, "cl")
      assert(load(source, "@test.lua"))()
      debug.sethook()
      return { lines = table.concat(lines, ","), entered = table.concat(entered, ",") }
    `);
    const numbers = list => new Set(list.split(',').map(Number));
    const regions = unexecutedRegions(source, numbers(lines), numbers(entered));
    assert.deepEqual(
      regions.map(({ kind, clause, name, within, startLine, endLine, indeterminate }) => ({
        kind,
        ...(clause ? { clause } : {}),
        ...(name ? { name } : {}),
        ...(within ? { within } : {}),
        startLine,
        endLine,
        ...(indeterminate ? { indeterminate } : {}),
      })),
      [
        { kind: 'function', name: 'OnHit', startLine: 1, endLine: 3 },
        { kind: 'branch', clause: 'elseif', within: 'fn', startLine: 8, endLine: 9 },
        { kind: 'branch', clause: 'else', within: 'fn', startLine: 10, endLine: 11 },
        { kind: 'loop', within: 'fn', startLine: 13, endLine: 14 },
        { kind: 'function', name: 'inst.OnSave', startLine: 16, endLine: 18 },
        { kind: 'branch', clause: 'if', within: 'fn', startLine: 19, endLine: 19, indeterminate: true },
        { kind: 'function', name: 'onremove', startLine: 20, endLine: 20 },
      ],
    );

    const scaffold = emitStickHeadScaffold(source, 'prefabs/test.lua', 'fn', { schema: 'test', unexecuted: regions });
    assert.match(scaffold, /^\/\/ Scaffold from prefabs\/test\.lua:4\.\n\/\/ Lua 8-9 \(elseif\): no recorded scenario/);
    assert.match(scaffold, /\/\/ Lua 13-14 \(loop body\): no recorded scenario runs it/);
    assert.match(scaffold, /\/\/ Lua 19 \(if\): shares its line with the condition/);
    assert.match(
      scaffold,
      /} else {\n\/\/ Lua 10-11 \(else\): no recorded scenario runs it; port it from the Lua source\.\n/,
    );
    assert.doesNotMatch(scaffold, /Lua 6-7 \(if\)/);
    assert.match(
      emitStickHeadScaffold(source, 'prefabs/test.lua', 'OnHit', { schema: 'test', unexecuted: regions }),
      /No recorded scenario runs this function/,
    );
  } finally {
    lua.global.close();
  }
});

test('notes each DST length a hole writes, so the port converts it with dstUnitsToWorld', () => {
  const source = [
    'local function GetDist(inst)',
    '    return 8',
    'end',
    'local function setup(inst, target)',
    '    inst.components.locomotor.walkspeed = TUNING.GEKKO_WALK_SPEED',
    '    inst.components.playerprox:SetDist(3, 0)',
    '    local x, y, z = inst.Transform:GetWorldPosition()',
    '    local ents = TheSim:FindEntities(x, y, z, 12, { "player" })',
    '    if inst:GetDistanceSqToInst(target) < 16 then',
    '        inst.brain = Wander(inst, nil, GetDist)',
    '    end',
    '    inst.components.health:SetMaxHealth(TUNING.GEKKO_HEALTH)',
    '    inst.components.combat.attackrange = 3',
    '    local attackrangesq = inst.components.combat:CalcAttackRangeSq()',
    '    if attackrangesq > 4 then',
    '        inst.hitrangesq = 9',
    '    end',
    '    inst.attackrange = nil',
    '    inst.lastrange = range',
    'end',
  ].join('\n');
  const output = emitStickHeadScaffold(source, 'prefabs/gekko.lua', 'setup');

  assert.match(
    output,
    /\/\/ Lengths and speeds marked "Units" are in DST units; convert them with import \{ dstUnitsToWorld \}/,
  );
  assert.match(
    output,
    /\/\/ Units: walkspeed TUNING\.GEKKO_WALK_SPEED is in DST units per second; write dstUnitsToWorld\(TUNING\.GEKKO_WALK_SPEED\)\./,
  );
  assert.match(output, /\/\/ Units: 3 \(SetDist argument 1\) is in DST units; write dstUnitsToWorld\(3\)\./);
  assert.match(output, /\/\/ Units: 12 \(FindEntities argument 4\) is in DST units/);
  assert.match(
    output,
    /\/\/ Lua 9: inst:GetDistanceSqToInst\(target\) < 16\n\/\/ Units: 16 is compared with a squared distance; write it from DST lengths as dstUnitsToWorld\(d\) \*\* 2\./,
  );
  assert.match(
    output,
    /\/\/ Units: GetDist \(Wander argument 3\) returns a length in DST units; return dstUnitsToWorld\(\.\.\.\) from it\./,
  );
  // combat.lua's `self.attackrange = 3` and `attackrangesq > 4`: a number written to or compared with a length name.
  assert.match(output, /\/\/ Units: attackrange 3 is a length in DST units; write dstUnitsToWorld\(3\)\./);
  assert.match(
    output,
    /\/\/ Units: 4 is compared with a squared distance; write it from DST lengths as dstUnitsToWorld\(d\) \*\* 2\./,
  );
  assert.match(
    output,
    /\/\/ Units: hitrangesq 9 is a squared length in DST units; write dstUnitsToWorld\(d\) \*\* 2\./,
  );
  // A zero, a non-length TUNING constant, plain coordinates, nil, a value computed elsewhere and a copied length need
  // no note.
  assert.doesNotMatch(
    output,
    /\/\/ Units: .*(?:SetDist argument 2|GEKKO_HEALTH|GetWorldPosition|attackrange nil|CalcAttackRangeSq|lastrange)/,
  );
});

test('writes parameters and loop variables into comparisons until a local hides them', () => {
  const source = `local function f(self, attacker, repair_item, ...)
  if attacker == nil or self.owner == attacker then return attacker ~= repair_item end
  for _, v in ipairs(self.list) do
    if v == "x" then local attacker = v.attacker; if attacker == nil then break end end
  end
  repeat local repair_item = self.next until repair_item == nil
  if attacker == nil then return repair_item == nil end
  local attacker = self.owner
  return attacker == nil
end`;
  const output = emitSourceScaffold(source, 'components/example.lua', 'f');
  assert.deepEqual(ts.transpileModule(output, { reportDiagnostics: true }).diagnostics, []);
  assert.match(
    output,
    /type LuaSignature = <AttackerTypeUnknown, RepairItemTypeUnknown>\(self: unknown, attacker: AttackerTypeUnknown, repair_item: RepairItemTypeUnknown, \.\.\.\w+: unknown\[\]\) => boolean;/,
  );
  // A name needs no hole and no draft; two type parameters compare through unknown.
  assert.match(output, /\nattacker === undefined \|\|\n[^\n]*JS draft[^\n]*\nTODO<unknown>\(2\) === attacker\n/);
  assert.match(output, /return \(attacker as unknown\) !== repair_item;/);
  assert.match(output, /\nv === "x"\n/);
  // A local that hides a name gets another: in the loop body, in `until`, and after the last declaration.
  assert.match(output, /Lua 4: attacker == nil\n_attacker === undefined/);
  assert.match(output, /Lua 6: repair_item == nil\n_repair_item === undefined/);
  assert.match(output, /Lua 7: attacker == nil\nattacker === undefined\n/);
  assert.match(output, /return repair_item === undefined;/);
  assert.match(output, /return _attacker === undefined;/);
});

test('types parameters and loop variables by their entity calls and writes what is done with them as code', () => {
  const source = `local function f(inst, target, tag, other, count)
  if target ~= nil and target:HasTag("player") and target:IsValid() then return target:HasTag(tag) end
  if target:HasTag("x") then return false end
  if not other then return false end
  if other:HasOneOfTags({"a", tag}) or other:HasTag("a"..tag) then inst:AddTag("busy") end
  for k, v in pairs(self.list) do
    if v:HasTag(k) and v.components.health ~= nil then count:Remove() end
  end
  if target == nil then target = find(); if target ~= nil and target:IsValid() then return true end end
end`;
  const output = emitSourceScaffold(source, 'components/example.lua', 'f');
  assert.deepEqual(ts.transpileModule(output, { reportDiagnostics: true }).diagnostics, []);
  assert.match(output, /\(inst: PrefabInstance, target: PrefabInstance \| undefined, /);
  assert.match(output, /, tag: string, /);
  // Remove alone does not make an entity.
  assert.match(output, /<CountTypeUnknown>/);
  assert.match(output, /\ntarget !== undefined &&\ntarget\.hasTag\("player"\)\n\) &&\ntarget\.isValid\(\)\n/);
  assert.match(output, /return target\.hasTag\(tag\);/);
  // Not proven non-nil here, as in Lua, where the call would fail.
  assert.match(output, /\ntarget!\.hasTag\("x"\)\n/);
  // A condition on an entity, and its value after the return.
  assert.match(output, /!\(\nother\n\)/);
  assert.match(output, /\nother\.HasOneOfTags\(\["a", tag\]\) \|\|\n/);
  // A computed argument keeps its hole.
  assert.match(output, /JS draft: other\.hasTag\(`a\$\{tag\}`\)\nTODO<boolean>\(5\)/);
  assert.match(output, /\ninst\.addTag\("busy"\);/);
  assert.match(output, /Iterable<\[string, PrefabInstance\]>/);
  assert.match(output, /\nv\.hasTag\(k\) &&\n/);
  // Assigned inside a hole after TS narrowed it to undefined.
  assert.match(output, /TODO<unknown>\(9\) !== undefined &&\n[^\n]*\nTODO<boolean>\(9\)/);
});

test('types names used in arithmetic as numbers and leaves holes for the unknown operands only', () => {
  const source = `local function f(damage, pos, offset, limit, scale)
  damage = damage * self.mult:Get()
  local total = 0
  local far = self.pos - pos
  for k, v in pairs(self.list) do
    if v > total then total = v end
  end
  if (limit or 0) > 1 then return math.min(damage - 1, self.max) end
  if self.value + scale > 3 then scale = nil end
  local radius = 4
  local damage = 2
  offset = offset + far
  return total
end`;
  const output = emitSourceScaffold(source, 'components/example.lua', 'f');
  assert.deepEqual(ts.transpileModule(output, { reportDiagnostics: true }).diagnostics, []);
  // A sum of two names that may be vectors is a number or a vector; `scale = nil` makes its parameter optional.
  assert.match(output, /<PosTypeUnknown extends number \| Vector3, OffsetTypeUnknown extends number \| Vector3>/);
  assert.match(
    output,
    /\(damage: number, pos: PosTypeUnknown, offset: OffsetTypeUnknown, limit: number \| undefined, scale: number \| undefined\)/,
  );
  assert.match(output, /\ndamage = damage \* TODO<number>\(2\);\n/);
  assert.match(output, /\/\/ Lua 3: local total = 0\nlet total = 0;\n/);
  assert.match(output, /Iterable<\[unknown, number\]>/);
  assert.match(output, /\nv > total\n/);
  assert.match(output, /\ntotal = v;\n/);
  assert.match(output, /\n\(limit \?\? 0\) > 1\n/);
  assert.match(output, /\nreturn Math\.min\(damage - 1, TODO<number>\(8\)\);\n/);
  // The parameter is optional, as the Lua sets it to nil after.
  assert.match(output, /\nTODO<number>\(9\) \+ scale! > 3\n/);
  // A nil keeps the whole hole, a DST length its value, and a second declaration of a name gets another.
  assert.match(output, /Lua 9: scale = nil\n[^\n]*\nTODO<void>\(9\);/);
  assert.match(output, /Units: radius 4 [^\n]*\n[^\n]*\nlet radius = TODO<number>\(10\);/);
  assert.match(output, /Lua 11: local damage = 2\nlet _damage: number = 2;/);
  assert.match(output, /\nreturn total;/);
});

test('a local of a generic type or of one with named fields is declared with that type', () => {
  const output = emitSourceScaffold(
    `local function OnRelease(inst, pt)
  local child = inst.components.childspawner:SpawnChild()
  local map = TheWorld.Map
  local place = inst.components.deployable:GetPlacement(pt, 0)
  return child, map, place
end`,
    'prefabs/x.lua',
    'OnRelease',
    [],
    { stateDrafts: true },
  );
  assert.match(output, /let child = TODO<ChildSpawnerChild<PrefabInstance> \| undefined>\(2\);/);
  assert.match(output, /import type \{ ChildSpawnerChild \} from /);
  assert.match(output, /let map = TODO<TurfMap>\(3\);/);
  assert.match(output, /let place = TODO<\{ point: Vector3; rotation\?: number \}>\(4\);/);
  assert.match(output, /import type \{ TurfMap \} from '\.\/turfMap';/);
});
