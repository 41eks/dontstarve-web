import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const scaffold = (body, before = '') =>
  emitPrefabScaffold(
    `local fns = {}
    function fns.OnHit(inst, data) end
    local function OnAttacked(inst, data) end
    local function TakesMore(inst, data, extra) end
    ${before}
    local function fn()
      local inst = CreateEntity()
      inst:AddComponent("health")
      ${body}
      return inst
    end
    return Prefab("newthing", fn)`,
    'prefabs/newthing.lua',
  );
const code = (...args) => scaffold(...args).replace(/^\s*\/\/.*\n/gm, '');

test('a listener that is a function of the file is registered and removed by its TS name', () => {
  const output = code(`inst:ListenForEvent("attacked", OnAttacked) inst:ListenForEvent("attacked", fns.OnHit)
    local ondeath = function(inst) end
    inst:ListenForEvent("death", ondeath)
    inst:ListenForEvent("timerdone", function(inst, data) end)
    inst:ListenForEvent("onburnt", inst.Remove)
    inst:RemoveEventCallback("attacked", OnAttacked)`);
  for (const line of [
    /\ninst\.ListenForEvent\("attacked", OnAttacked\);/,
    /\ninst\.ListenForEvent\("attacked", fns_OnHit\);/,
    /\ninst\.ListenForEvent\("death", ondeath\);/,
    /\nconst (callback_\w+) = [^]*?\n\};\ninst\.ListenForEvent\("timerdone", \1\);/,
    /\ninst\.ListenForEvent\("onburnt", inst => inst\.remove\(\)\);/,
    /\ninst\.RemoveEventCallback\("attacked", OnAttacked\);/,
  ]) {
    assert.match(output, line);
  }
});

test('the source of an event is an entity, and what is not known is a typed hole', () => {
  const output = code(
    '',
    `local function onequip(inst, owner) inst:ListenForEvent("attacked", inst._onattacked, owner) end
    local function link(inst) inst:ListenForEvent("onremove", OnAttacked, inst._target) end
    local function use(inst) inst:ListenForEvent("attacked", TakesMore) onequip(inst, inst) link(inst) end`,
  );
  assert.match(output, /import type \{ EntityEventListener \} from '\.\/prefabInstance';/);
  assert.match(output, /function onequip\(inst: \w+, owner: PrefabInstance\)/);
  assert.match(output, /inst\.ListenForEvent\("attacked", TODO<EntityEventListener>\(6\), owner\);/);
  assert.match(output, /inst\.ListenForEvent\("onremove", OnAttacked, TODO<PrefabInstance>\(7\)\);/);
  // An event gives its listener two arguments.
  assert.match(output, /inst\.ListenForEvent\("attacked", TODO<EntityEventListener>\(8\)\);/);
});

test('an event that TS reports in another way stays a hole that says how', () => {
  const output = scaffold(`inst:ListenForEvent("animover", inst.Remove)
    inst:ListenForEvent("fadedirty", OnAttacked)
    inst:ListenForEvent("ms_playerjoined", OnAttacked, TheWorld)`);
  assert.match(output, /\/\/ API map: ListenForEvent\("animover", fn\): .*playOnce\(clip, complete\)/);
  assert.match(output, /\/\/ API map: ListenForEvent\("fadedirty", OnAttacked\): .*net variable/);
  assert.doesNotMatch(output.replace(/^\s*\/\/.*\n/gm, ''), /ListenForEvent/);
});

test('a note says when no TS code pushes the event', () => {
  const output = scaffold(`inst:ListenForEvent("attacked", OnAttacked)
    inst:ListenForEvent("no_such_event", OnAttacked)`);
  assert.match(output, /'no_such_event', OnAttacked\) dispatches .* No TS code pushes it yet\./);
  assert.doesNotMatch(output, /'attacked', OnAttacked\) dispatches .* No TS code pushes it yet\./);
});

test('an entity that may be of more classes registers as a PrefabInstance', () => {
  const output = emitPrefabScaffold(
    `local function OnAttacked(inst) end
    local function common()
      local inst = CreateEntity()
      inst:AddComponent("health")
      inst:ListenForEvent("attacked", OnAttacked)
      return inst
    end
    local function a() return common() end
    local function b() return common() end
    return Prefab("newa", a), Prefab("newb", b)`,
    'prefabs/newthing.lua',
  );
  assert.match(output, /\(inst as PrefabInstance\)\.ListenForEvent\("attacked", OnAttacked\);/);
});
