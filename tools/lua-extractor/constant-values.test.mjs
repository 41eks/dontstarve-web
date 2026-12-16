import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { loadLuaConstants } from './lua-signatures.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const luaRoot = mkdtempSync(join(tmpdir(), 'lua-constants-'));
['components', 'stategraphs', 'brains', 'behaviours', 'widgets', 'screens'].forEach(name =>
  mkdirSync(join(luaRoot, name)),
);
writeFileSync(
  join(luaRoot, 'constants.lua'),
  `FOODTYPE = { MEAT = "MEAT" }
  EQUIPSLOTS = { HANDS = "hands", BODY = "body", BEARD = "beard" }
  LAYERS = { BACK = 3 }`,
);
writeFileSync(
  join(luaRoot, 'tuning.lua'),
  `local day = 480
  TUNING = { NEW_HEALTH = day / 2, NEW_MAX = 4, NEW_COLD = -5, NEW_RANGE = 8, NEW_MAXDIST = 6, NESTED = { RANGE = 3 }, NEW_OPEN = true }`,
);
writeFileSync(
  join(luaRoot, 'actions.lua'),
  `Action = Class(function(self) end)
  ACTIONS = { CHOP = Action() }`,
);
writeFileSync(
  join(luaRoot, 'class.lua'),
  `function Class(ctor)
    local c = {}
    c.__index = c
    return setmetatable(c, { __call = function(_, ...) local o = setmetatable({}, c) ctor(o, ...) return o end })
  end`,
);
writeFileSync(join(luaRoot, 'worldsettings_overrides.lua'), 'local t = {\n    NEW_MAX = 8,\n}');
await loadLuaConstants(luaRoot);

const scaffold = body =>
  emitPrefabScaffold(
    `local function fn()
      local inst = CreateEntity()
      ${['health', 'edible', 'workable', 'activatable', 'combat', 'timer'].map(name => `inst:AddComponent("${name}")`).join('\n')}
      ${body}
      return inst
    end
    return Prefab("newthing", fn)`,
    'prefabs/newthing.lua',
    { luaRoot },
  );

test('a constant is written as its value, alone or in arithmetic', () => {
  const output = scaffold(
    `inst.components.health:SetMaxHealth(TUNING.NEW_HEALTH)
    inst.components.edible.hungervalue = TUNING.NEW_HEALTH * 2 - TUNING.NEW_COLD
    inst.components.edible.foodtype = FOODTYPE.MEAT
    inst.components.activatable.inactive = TUNING.NEW_OPEN
    inst.components.timer:StartTimer("grow", 10 * FRAMES)`,
  );
  assert.match(output, /NEW_HEALTH\)\n\s*inst\.components\.health\.SetMaxHealth\(240\);/);
  assert.match(output, /hungervalue = \(240 \* 2\) - \(-5\);/);
  assert.match(output, /foodtype = "MEAT";/);
  assert.match(output, /inactive = true;/);
  assert.match(output, /StartTimer\("grow", 10 \* \(1 \/ 30\)\);/);
});

test('an action is its name where TS takes that name', () => {
  assert.match(scaffold('inst.components.workable:SetWorkAction(ACTIONS.CHOP)'), /SetWorkAction\("CHOP"\);/);
});

test('a value that the project writes in another way keeps its hole', () => {
  const output = scaffold(
    `inst.components.health:SetMaxHealth(LAYERS.BACK)
    inst.components.edible.foodtype = EQUIPSLOTS.BEARD
    inst.components.health:SetMinHealth(TUNING.NOT_THERE)`,
  );
  assert.match(output, /SetMaxHealth\(TODO<number>\(\d+\)\);/);
  assert.match(output, /foodtype = TODO<string>\(\d+\);/);
  assert.match(output, /SetMinHealth\(TODO<number>\(\d+\)\);/);
});

test('an equip slot is the one of the project, which the constructor starts at the hands', () => {
  const output = scaffold(`inst:AddComponent("inventoryitem") inst:AddComponent("equippable")
    inst.components.equippable.equipslot = EQUIPSLOTS.BODY
    if inst.components.equippable.equipslot == EQUIPSLOTS.HANDS then inst:AddTag("held") end`);
  assert.match(output, /addComponent\(inst, "equippable", Equippable, "hand"\);/);
  assert.match(output, /inst\.components\.equippable!?\.equipslot = "body";/);
  assert.match(output, / === "hand"\n/);
});

test('a speed of locomotor is converted to world units, unless a name in it has an unknown unit', () => {
  const output = scaffold(
    `inst:AddComponent("locomotor")
    inst.components.locomotor.walkspeed = TUNING.NEW_RANGE * 1.5
    inst.components.locomotor.runspeed = 7 / (1 + 1)
    inst.components.locomotor.walkspeed = 0
    inst.components.locomotor.runspeed = inst.landspeed`,
  );
  assert.match(output, /locomotor\.walkspeed = dstUnitsToWorld\(8 \* 1\.5\);/);
  assert.match(output, /locomotor\.runspeed = dstUnitsToWorld\(7 \/ \(1 \+ 1\)\);/);
  assert.match(output, /locomotor\.walkspeed = 0;/);
  assert.match(output, /^import \{ dstUnitsToWorld \} from '@dontstarve-web\/animation\/units';/m);
  // Only the hole still has to be converted.
  assert.equal(output.match(/^\s*\/\/ Units: /gm).length, 1);
  assert.doesNotMatch(output, /^\s*[^/\s].*runspeed = .*landspeed/m);
});

test('a constant that is a length keeps its hole and unit note', () => {
  const output = scaffold(
    `inst.components.combat:SetRange(TUNING.NEW_RANGE)
    local reach = TUNING.NESTED.RANGE
    local dist = TUNING.NEW_MAX
    inst.components.health:SetMaxHealth(TUNING.NEW_MAXDIST)`,
  );
  assert.match(output, /write dstUnitsToWorld\(TUNING\.NESTED\.RANGE\)/);
  assert.match(output, /write dstUnitsToWorld\(TUNING\.NEW_MAX\)/);
  assert.doesNotMatch(output, /SetMaxHealth\(6|SetRange\(8|let (?:reach|dist) = \d/);
});

test('a constant that a world setting changes is noted, and compares with a literal', () => {
  const output = scaffold('if TUNING.NEW_MAX == 0 then inst:AddTag("empty") end');
  assert.match(output, /\/\/ Constant: a world setting can change TUNING\.NEW_MAX; the value is the default\./);
  assert.match(output, /\(4 as number\) === 0/);
});

test('a constant that the file assigns is not replaced', () => {
  const output = scaffold('TUNING.NEW_HEALTH = 5 inst.components.health:SetMaxHealth(TUNING.NEW_HEALTH)');
  assert.match(output, /SetMaxHealth\(TODO<number>\(\d+\)\);/);
});
