import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { worldStateType } from './lua-api-types.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { WORLD_STATE_SIGNALS } from './scaffold-js-api.mjs';

const scaffold = body =>
  emitPrefabScaffold(
    `local function ShouldWake(inst)
${body}
end
local function fn()
  local inst = CreateEntity()
  inst:AddComponent("sleeper")
  inst.components.sleeper:SetWakeTest(ShouldWake)
  return inst
end
return Prefab("sample", fn)`,
    'prefabs/sample.lua',
    { stateDrafts: true },
  );

test('the states the scaffolds read are the signals of TheWorld.state', () => {
  const source = readFileSync(new URL('../../packages/prefab/src/TheWorld.ts', import.meta.url), 'utf8');
  const declared = [...source.matchAll(/^ {2}get (\w+)\(\): WorldStates\[/gm)].map(([, name]) => name);
  assert.deepEqual([...WORLD_STATE_SIGNALS].sort(), declared.sort());
  assert.deepEqual(
    declared.filter(name => !worldStateType(name)),
    [],
  );
});

test('a read of TheWorld.state drafts as its signal value', () => {
  const output = scaffold('  return not TheWorld.state.isnight or inst.components.combat.target ~= nil');
  assert.match(output, /State: world-state read TheWorld\.state\.isnight: boolean → TheWorld\.state\.isnight\.value\n/);
  assert.match(
    output,
    /JS draft: return \(?!TheWorld\.state\.isnight\.value \|\| \(?inst\.components\.combat!\.target !== undefined/,
  );
  assert.doesNotMatch(output, /EntityScript\.state/);
});

test('the day count is a number that a draft compares', () => {
  const output = scaffold('  return TheWorld.state.cycles > 3 and inst:HasTag("awake")');
  assert.match(output, /TheWorld\.state\.cycles\.value > 3/);
});

test('a state without a signal, or of a local TheWorld, has no draft', () => {
  const missing = scaffold('  return TheWorld.state.remainingdaysinseason > 3 and inst.awake');
  assert.match(missing, /TheWorld\.state\.remainingdaysinseason: number \(TheWorld\.state has no signal of it yet\)/);
  assert.doesNotMatch(missing, /JS draft: return|remainingdaysinseason\.value/);
  assert.doesNotMatch(scaffold('  local TheWorld = inst.w\n  return TheWorld.state.isnight'), /isnight\.value/);
});
