import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';

/** pigman.lua in small: a listener registered by a helper that the factory calls and gives to a component. */
const PIGMAN = `local function Suggest(inst, data) end
local function Attacked(inst) end
local function SetNormalPig(inst)
  inst:ListenForEvent("suggest_tree_target", Suggest)
end
local function common()
  local inst = CreateEntity()
  inst:ListenForEvent("attacked", Attacked)
  return inst
end
local function normal()
  local inst = common()
  if not TheWorld.ismastersim then return inst end
  SetNormalPig(inst)
  --more
  return inst
end
local function guard()
  local inst = common()
  return inst
end
return Prefab("pigman", normal), Prefab("pigguard", guard)`;

function typeOf(name, source, options) {
  const output = emitPrefabScaffold(source, 'prefabs/pigman.lua', options);
  return new RegExp(`function ${name}(?:<[^(]*>)?\\(\\s*\\w+: (\\w+)`).exec(output)?.[1];
}

test('a listener registered by a helper gets the class of the entity the factory passes to it', () => {
  assert.equal(typeOf('SetNormalPig', PIGMAN), 'PigmanInstance');
  assert.equal(typeOf('Suggest', PIGMAN), 'PigmanInstance');
  // `common` builds both prefabs, and only one of them has a TS class.
  assert.equal(typeOf('Attacked', PIGMAN), 'PrefabInstance');
  assert.equal(typeOf('Attacked', PIGMAN.replace('"pigguard"', 'name')), 'PrefabInstance');
  const alone = PIGMAN.replace(/local function guard[\s\S]*?\nend\n/, '').replace(', Prefab("pigguard", guard)', '');
  assert.equal(typeOf('Attacked', alone), 'PigmanInstance');
});

test('tasks and world state watchers pass the entity on, and unregistering does not matter', () => {
  const source = PIGMAN.replace(
    '--more',
    `inst:DoTaskInTime(0, SetNormalPig)
  inst:WatchWorldState("isday", SetNormalPig)
  inst:StopWatchingWorldState("isday", SetNormalPig)`,
  );
  assert.equal(typeOf('Suggest', source), 'PigmanInstance');
});

test('any caller that is not understood keeps the base type', () => {
  for (const line of [
    'SetNormalPig(SpawnPrefab("pigguard"))',
    'SetNormalPig(FindEntity(inst, 10))',
    'for _, pig in ipairs(pigs) do SetNormalPig(pig) end',
    'local child = CreateEntity() SetNormalPig(child)',
    'local alias = SetNormalPig',
    'AddReaction(inst, SetNormalPig)',
    'inst.custom = SetNormalPig',
    'inst = other',
    'inst.components.werebeast:SetOnNormalFn(SetNormalPig)',
  ]) {
    assert.equal(typeOf('Suggest', PIGMAN.replace('--more', line)), 'PrefabInstance', line);
  }
});

test('a component callback counts when the component only calls it with self.inst first', t => {
  const root = mkdtempSync(join(tmpdir(), 'entity-flow-'));
  t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(root, 'components'));
  const write = (name, body) =>
    writeFileSync(
      join(root, 'components', `${name}.lua`),
      `local C = Class(function(self, inst) self.inst = inst self.fn = nil end)
      function C:SetFn(fn) self.fn = fn end
      function C:Run(doer) ${body} end
      return C`,
    );
  write('good', 'if self.fn ~= nil then self.fn(self.inst, doer) end');
  write('other', 'if self.fn ~= nil then self.fn(doer) end');
  write('escapes', 'self.fn(self.inst) doer:Use(self.fn)');
  write('outside', 'self.fn(self.inst)');
  writeFileSync(join(root, 'use.lua'), 'target.components.outside.fn(doer)');
  for (const [component, expected] of [
    ['good', 'PigmanInstance'],
    ['other', 'PrefabInstance'],
    ['escapes', 'PrefabInstance'],
    ['outside', 'PrefabInstance'],
    ['missing', 'PrefabInstance'],
  ]) {
    for (const line of [`:SetFn(SetNormalPig)`, `.fn = SetNormalPig`]) {
      const source = PIGMAN.replace('--more', `inst.components.${component}${line}`);
      assert.equal(typeOf('Suggest', source, { luaRoot: root }), expected, component + line);
    }
  }
});
