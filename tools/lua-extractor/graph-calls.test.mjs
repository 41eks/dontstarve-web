import assert from 'node:assert/strict';
import test from 'node:test';

import { emitStateScaffold } from './state-scaffold.mjs';

const state = (fields, options) =>
  emitStateScaffold(
    `local s = State{\nname = "idle",\n${fields}\n}`,
    'stategraphs/SGexample.lua',
    'State:idle',
    [],
    options,
  );
const enter = (...lines) => state(`onenter = function(inst, data)\n${lines.join('\n')}\nend,`);

test('writes what a callback does with its own graph as code', () => {
  const output = enter(
    'inst.sg:GoToState("walk")',
    'inst.sg:GoToState("walk", inst)',
    'inst.sg:AddStateTag("busy")',
    'inst.sg:RemoveStateTag("busy")',
    'inst.sg:SetTimeout(5 * FRAMES)',
    'inst.sg.statemem.target = inst',
    'inst.sg.mem.sleeping = nil',
    'if inst.sg:HasAnyStateTag("busy", "idle") then return end',
  );
  for (const code of [
    'inst.sg.goToState("walk");',
    'inst.sg.goToState("walk", inst);',
    'inst.sg.addStateTag("busy");',
    'inst.sg.removeStateTag("busy");',
    'inst.sg.setTimeout(5 * FRAMES);',
    'inst.sg.statemem.target = inst;',
    'inst.sg.mem.sleeping = undefined;',
    'inst.sg.hasAnyStateTag("busy", "idle")',
  ]) {
    assert.ok(output.includes(`\n${code}\n`), code);
  }
  assert.match(output, /import \{ FRAMES, State \} from '\.\/stategraph';/);
  assert.match(output, /import type \{ PrefabInstance \} from '\.\.\/\.\.\/prefab\/src\/prefabInstance';/);
  assert.match(output, /type Inst = PrefabInstance;/);
  assert.doesNotMatch(output, /TODO/);
});

test('keeps a hole for a state, a value or a truth that the source does not settle', () => {
  const output = enter(
    'inst.sg:GoToState(data.next)',
    'inst.sg.statemem.next = data.next',
    'if inst.sg.statemem.next then return end',
  );
  assert.match(output, /\ninst\.sg\.goToState\(TODO<StateName>\(4\)\);/);
  assert.match(output, /\ninst\.sg\.statemem\.next = TODO<unknown>\(5\);/);
  // Its type is unknown, and Lua takes 0 and "" as true.
  assert.match(output, /\/\/ JS draft: inst.sg\.statemem\.next\nTODO<boolean>\(6\)/);
});

test('keeps the graph of another entity optional, also under the name of the callback entity', () => {
  const output = enter(
    'inst:DoTaskInTime(1, function(inst) inst.sg:GoToState("walk") end)',
    'inst:DoTaskInTime(1, function() inst.sg:GoToState("idle") end)',
  );
  const code = output.replace(/^\/\/.*$/gm, '');
  assert.doesNotMatch(code, /inst.sg\.goToState\("walk"\)/);
  assert.match(code, /\ninst\.sg\.goToState\("idle"\);/);
});

test('counts a state that onexit compares as a name of the graph', () => {
  const output = state('onexit = function(inst, new_state)\nif new_state ~= "walk" then inst:RemoveTag("x") end\nend,');
  assert.match(output, /type StateName = "idle" \| "walk";/);
  assert.match(output, /\nnew_state !== "walk"\n/);
});

test('writes a sound entry whose event the project has as a TimeEvent', () => {
  const output = state('timeline = { SoundFrameEvent(7, "dontstarve/pig/attack") },');
  assert.match(
    output,
    /\nTimeEvent\(7 \* FRAMES, inst => inst\.SoundEmitter!\.PlaySound\("dontstarve\/pig\/attack"\)\),/,
  );
});
