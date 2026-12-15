import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitSourceScaffold, emitStickHeadScaffold } from './stickhead-scaffold.mjs';

const source = `local function finished(inst, payload)
  if not payload then return end
  if payload.name == "forcenightmare" then
    inst:RemoveEventCallback("timerdone", finished)
  end
end
local function setup(inst)
  inst:ListenForEvent("timerdone", finished)
  inst:ListenForEvent("timerdone", finished)
end`;

test('the registered callback gets the event type and both guard conditions as code', () => {
  const file = 'prefabs/example.lua';
  const whole = emitPrefabScaffold(source, file, { stateDrafts: true });
  assert.match(whole, /import type \{ EventData \} from '..\/..\/componets\/src\/entityEvents';/);
  assert.match(whole, /function finished\(this: typeof inst, inst: PrefabInstance, payload: EventData<'timerdone'>\)/);
  const one = emitSourceScaffold(source, 'components/example.lua', 'finished');
  assert.match(one, /import type \{ EventData \} from '.\/entityEvents';/);
  const profile = emitStickHeadScaffold(source, file, 'finished', {
    stateDrafts: true,
    signatures: "export type finished = (inst: Example, payload: EntityEventData['timerdone']) => void;",
  });
  assert.match(profile, /LuaSignature = function \(this: typeof inst, inst, payload\)/);
  for (const output of [whole, one, profile]) {
    assert.match(output, /!\(\s*payload\s*\)/);
    assert.match(output, /payload.name === "forcenightmare"/);
    assert.doesNotMatch(output, /TODO<\w+>\([23]\)|JS draft: payload/);
    assert.match(output, /TODO<void>\(4\)/);
  }
  const override = emitStickHeadScaffold(source, file, 'finished', {
    stateDrafts: true,
    signatures: 'export type finished = (inst: Example, payload: unknown) => void;',
  });
  assert.match(override, /TODO<boolean>\(2\)/);
  const changed = emitStickHeadScaffold(
    source.replace('if not payload', 'payload = other if not payload'),
    file,
    'finished',
    {
      stateDrafts: true,
      signatures: "export type finished = (inst: Example, payload: EventData<'timerdone'>) => void;",
    },
  );
  assert.match(changed, /TODO<boolean>\(2\)/);
});

test('only the shared scalar fields of all registrations are known, and zero is truthy in Lua', () => {
  const output = emitPrefabScaffold(
    `local function update(inst, change)
    if change.newpercent and change.newpercent > 0 then return end
    if change.overtime then return end
  end
  inst:ListenForEvent("healthdelta", update)
  inst:ListenForEvent("acidleveldelta", update)`,
    'prefabs/example.lua',
  );
  assert.match(output, /change: EventData<'healthdelta'> \| EventData<'acidleveldelta'>/);
  assert.match(output, /change.newpercent !== undefined/);
  assert.match(output, /change.newpercent > 0/);
  assert.match(output, /TODO<boolean>\(3\)/);
});

test('optional event data requires a guard and boolean fields keep false', () => {
  const output = emitPrefabScaffold(
    `local function handle(inst, info)
    if info.skeleton then return end
    if info and info.loading then return end
    if not info then return end
    if info.skeleton then return end
  end
  inst:ListenForEvent("makeplayerghost", handle)`,
    'prefabs/example.lua',
  );
  assert.match(output, /TODO<boolean>\(2\)/);
  assert.match(output, /info &&\s*info.loading\s*\)/);
  assert.match(output, /\/\/ Lua 5: info.skeleton\ninfo.skeleton\n\)/);
});

test('shadowed, dynamic, reassigned and unrelated callbacks do not inherit a convenient registration', () => {
  const output = emitPrefabScaffold(
    `local function cb(inst, data) if not data then return end end
  local function setup(inst, cb)
    inst:ListenForEvent("timerdone", cb)
  end
  local function reused(inst, data) if data then return end end
  inst:ListenForEvent("timerdone", reused)
  inst:ListenForEvent(event, reused)
  local function mixed(inst, data) if data then return end end
  inst:ListenForEvent("timerdone", mixed)
  mixed(inst, false)
  local function changed(inst, data) data = other if data then return end end
  inst:ListenForEvent("timerdone", changed)
  local function unknown(inst, data) if not data then return end end
  inst:ListenForEvent("unregistered", unknown)`,
    'prefabs/example.lua',
  );
  assert.doesNotMatch(output, /import type \{ EventData \}/);
  assert.equal(output.match(/TODO<boolean>/g).length, 5);
});

test('listener parameters follow the event source independently of the payload', () => {
  const output = emitPrefabScaffold(
    `local function after(host, payload) end
    local function hurt(actor, data) actor:ListenForEvent("timerdone", after) end
    local function awake(who) who:Remove() end
    local function other(sender, data) end
    local function shared(sender) end
    local function fromMonkey(sender) end
    local function fn()
      local inst = CreateEntity()
      local child = CreateEntity()
      inst:ListenForEvent("attacked", hurt)
      inst:ListenForEvent(event, awake)
      inst:ListenForEvent("attacked", other, child)
      inst:ListenForEvent("onremove", shared)
      child:ListenForEvent("onremove", shared)
      child:ListenForEvent("onremove", fromMonkey, inst)
      return inst
    end
    return Prefab("monkey", fn)`,
    'prefabs/monkey.lua',
    { stateDrafts: true },
  );
  assert.ok(output.includes("function hurt(this: typeof actor, actor: MonkeyInstance, data: EventData<'attacked'>)"));
  assert.ok(
    output.includes("function after(this: typeof host, host: MonkeyInstance, payload: EventData<'timerdone'>)"),
  );
  assert.ok(output.includes('function awake(this: typeof who, who: MonkeyInstance)'));
  assert.match(output, /JS draft: who\.remove\(\);/);
  assert.ok(
    output.includes("function other(this: typeof sender, sender: PrefabInstance, data: EventData<'attacked'>)"),
  );
  assert.ok(output.includes('function shared(this: typeof sender, sender: PrefabInstance)'));
  assert.ok(output.includes('function fromMonkey(this: typeof sender, sender: MonkeyInstance)'));
  assert.match(output, /EntityEventListener<this, EventData<E>>/);
  assert.match(output, /EntityEventListener<Source, EventData<E>>/);
  assert.doesNotMatch(output, /EntityEventListener<never>/);
});

test('a profile uses a confirmed first parameter even if there is no event payload', () => {
  const source = `local function awake(actor)
    if actor:HasTag("nightmare") then return end
  end
  local function fn()
    local inst = CreateEntity()
    inst:ListenForEvent("changearea", awake)
    return inst
  end
  return Prefab("monkey", fn)`;
  const emit = type =>
    emitStickHeadScaffold(source, 'prefabs/monkey.lua', 'awake', {
      stateDrafts: true,
      signatures: `export type awake = (actor: ${type}) => void;`,
    });
  assert.match(emit('MonkeyInstance'), /actor\.hasTag\("nightmare"\)/);
  assert.match(emit('unknown'), /TODO<boolean>\(2\)/);
});

test('a lifted listener reads the captured source through its first parameter within the same scope', () => {
  const source = `local function fn()
    local inst = CreateEntity()
    local function hurt(actor, data)
      if inst:HasTag("nightmare") then inst:Remove() end
      if actor:IsValid() then
        local inst = CreateEntity()
        inst:AddTag("child")
      end
    end
    inst:ListenForEvent("attacked", hurt)
    return inst
  end
  return Prefab("monkey", fn)`;
  const emit = source => emitPrefabScaffold(source, 'prefabs/monkey.lua', { stateDrafts: true });
  const output = emit(source);
  assert.match(output, /hurt\.call\(inst, inst, data\) with data: EventData<'attacked'>/);
  assert.match(output, /\nactor\.hasTag\("nightmare"\)\n/);
  assert.match(output, /JS draft: actor\.remove\(\);/);
  assert.match(output, /JS draft: inst\.addTag\("child"\);/);
  for (const change of [
    'inst = CreateEntity()',
    'local child = CreateEntity() child:ListenForEvent("attacked", hurt)',
  ]) {
    const other = emit(source.replace('return inst', change + ' return inst'));
    assert.doesNotMatch(other, /actor\.hasTag|actor\.remove/);
  }
});
