import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitStateScaffold } from './state-scaffold.mjs';

const enter = (...lines) =>
  emitStateScaffold(
    `local s = State{\nname = "idle",\nonenter = function(inst, data)\n${lines.join('\n')}\nend,\n}`,
    'stategraphs/SGexample.lua',
    'State:idle',
  );
const includes = (output, codes) => codes.forEach(code => assert.ok(output.includes(`\n${code}\n`), code));

test('writes the buffered action and the clip of a known entity as code', () => {
  const output = enter(
    'inst:ClearBufferedAction()',
    'inst:PerformBufferedAction()',
    'if not inst:PerformBufferedAction() then inst:Hide() end',
    'if inst.AnimState:AnimDone() then inst:Show() end',
    'if inst.AnimState:IsCurrentAnimation("idle") then inst.persists = false end',
    'local action = inst:GetBufferedAction()',
  );
  includes(output, [
    'inst.ClearBufferedAction();',
    'inst.PerformBufferedAction();',
    '!(\ninst.PerformBufferedAction()\n)',
    'inst.Hide();',
    'inst.AnimState.AnimDone()',
    'inst.Show();',
    'inst.AnimState.IsCurrentAnimation("idle")',
    'inst.persists = false;',
    'let action = (inst.bufferedaction ?? inst.components.locomotor?.bufferedaction);',
  ]);
  assert.doesNotMatch(output, /TODO/);
  assert.equal(output.match(/AnimDone\(\) is false until/g).length, 1);
  assert.ok(output.indexOf('is false until') < output.indexOf('onenter:'));
});

test('pushes an event with the data its type asks for', () => {
  const output = enter(
    'inst:PushEvent("ms_closepopups")',
    'inst:PushEvent("no_such_event", inst)',
    'inst:PushEvent("timerdone", { name = "x" })',
    'inst:PushEvent(data.event)',
  );
  includes(output, [
    'inst.PushEvent("ms_closepopups");',
    'inst.PushEvent("no_such_event", inst);',
    'inst.PushEvent("timerdone", TODO<EventData<"timerdone">>(6));',
    'TODO<void>(7);',
  ]);
  assert.match(output, /import type \{ EventData \} from/);
});

test('converts the speed of a motor and keeps the hole of one with a name in it', () => {
  const output = enter(
    'inst.Physics:SetMotorVel(0, 0, 0)',
    'inst.Physics:SetMotorVel(-4, 0, 0)',
    'inst.Physics:SetMotorVel(0, math.random() * 10 - 20, 0)',
    'inst.Physics:SetMotorVel(inst.sg.statemem.speed, 0, 0)',
    'inst.Physics:ClearMotorVelOverride()',
  );
  includes(output, [
    'inst.physics.SetMotorVel(0, 0, 0);',
    'inst.physics.SetMotorVel(dstUnitsToWorld(-4), 0, 0);',
    'inst.physics.SetMotorVel(0, dstUnitsToWorld((Math.random() * 10) - 20), 0);',
    'TODO<void>(7);',
    'TODO<void>(8);',
  ]);
  assert.match(
    output,
    /API map: Physics:ClearMotorVelOverride is written as inst\.physics\.ClearMotorVelOverride\(\) \(PhysicsState\)/,
  );
});

test('does not read the clip of another entity', () => {
  const output = emitPrefabScaffold(
    'local function f(inst, other)\nif other.AnimState:AnimDone() then inst:AddTag("x") end\nend',
    'prefabs/example.lua',
  );
  assert.match(output, /TODO<boolean>\(2\)/);
});
