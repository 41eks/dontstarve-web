import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';

import { eventPayload, schemaFields } from './event-types.mjs';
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
  assert.match(whole, /function finished\(inst: PrefabInstance, payload: EventData<'timerdone'>\)/);
  const one = emitSourceScaffold(source, 'components/example.lua', 'finished');
  assert.match(one, /import type \{ EventData \} from '.\/entityEvents';/);
  const profile = emitStickHeadScaffold(source, file, 'finished', {
    stateDrafts: true,
    signatures: "export type finished = (inst: Example, payload: EntityEventData['timerdone']) => void;",
  });
  assert.match(profile, /LuaSignature = \(inst, payload\) =>/);
  for (const output of [whole, one, profile]) {
    assert.match(output, /!\(\s*payload\s*\)/);
    assert.match(output, /payload.name === "forcenightmare"/);
    assert.doesNotMatch(output, /TODO<\w+>\([23]\)|JS draft: payload/);
    assert.match(output, /TODO<(?:void|EntityEventListener)>\(4\)|RemoveEventCallback\("timerdone", finished\)/);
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
  assert.ok(output.includes("function hurt(actor: MonkeyInstance, data: EventData<'attacked'>)"));
  assert.ok(output.includes("function after(host: MonkeyInstance, payload: EventData<'timerdone'>)"));
  assert.ok(output.includes('function awake(who: MonkeyInstance)'));
  assert.match(output, /\nwho\.remove\(\);/);
  assert.ok(output.includes("function other(sender: PrefabInstance, data: EventData<'attacked'>)"));
  assert.ok(output.includes('function shared(sender: PrefabInstance)'));
  assert.ok(output.includes('function fromMonkey(sender: MonkeyInstance)'));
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
  assert.match(output, /hurt\(inst, data\) with data: EventData<'attacked'>/);
  assert.match(output, /\nactor\.hasTag\("nightmare"\)\n/);
  assert.match(output, /\nactor\.remove\(\);/);
  assert.match(output, /\ninst\.addTag\("child"\);/);
  for (const change of [
    'inst = CreateEntity()',
    'local child = CreateEntity() child:ListenForEvent("attacked", hurt)',
  ]) {
    const other = emit(source.replace('return inst', change + ' return inst'));
    assert.doesNotMatch(other, /actor\.hasTag|actor\.remove/);
  }
});

test('listener fields follow nested objects, shared slot aliases and optional imported data', () => {
  const output = emitPrefabScaffold(
    `local function broken(inst, data)
    if data.tool.prefab == "axe" and not data.tool.nobrokentoolfx then return end
  end
  inst:ListenForEvent("toolbroke", broken)
  local function slot(inst, data)
    if data.eslot == "HANDS" or data.eslot == "INVALID" then return end
  end
  inst:ListenForEvent("equip", slot)
  inst:ListenForEvent("unequip", slot)
  local function area(inst, data)
    if data.type then return end
    if data and data.type then return end
  end
  inst:ListenForEvent("changearea", area)`,
    'prefabs/example.lua',
  );
  assert.match(output, /data.tool.prefab === "axe" &&\s*!\(\s*data.tool.nobrokentoolfx/);
  assert.match(output, /data.eslot === "HANDS" \|\|\s*\(data.eslot as unknown\) === "INVALID"/);
  assert.match(output, /TODO<boolean>\(11\)/);
  assert.match(output, /data &&\s*data.type !== undefined/);
});

test('record unions keep only shared fields and require a writable optional flag in every alternative', () => {
  const source = ts.createSourceFile(
    'schema.ts',
    `interface Data {
    choice: { flag?: true; left: number; name: string; valid: boolean }
          | { readonly flag?: true; right: number; name?: string; valid: number };
    optional: (true | undefined);
    off?: false;
    on?: (true | undefined);
    mixed?: boolean | 1;
    child?: Child;
  }
  interface Child { next?: Child; value: number }`,
    ts.ScriptTarget.Latest,
    true,
  );
  const fields = schemaFields(source.statements[0].members);
  const choice = fields.get('choice').fields;
  assert.deepEqual([...choice.keys()], ['flag', 'name']);
  assert.equal(choice.get('name').optional, true);
  assert.equal(choice.get('flag').saveFlag, false);
  assert.equal(fields.get('optional').optional, true);
  assert.equal(fields.get('optional').saveFlag, false);
  assert.equal(fields.get('off').saveFlag, false);
  assert.equal(fields.get('on').saveFlag, true);
  assert.equal(fields.has('mixed'), false);
  assert.deepEqual([...fields.get('child').fields.keys()], ['value']);
});

test('an event field typed as a view of an entity is an entity, which a component call takes as it is', () => {
  const attacked = eventPayload(new Set(['attacked']));
  // CombatInst has a type parameter and optional fields of its own; what it requires, an entity has.
  assert.deepEqual(attacked.fields.get('attacker'), { kind: 'entity', type: 'CombatInst', optional: true });
  const text = emitPrefabScaffold(
    `local function OnAttacked(inst, data)
  inst.components.combat:SetTarget(data.attacker)
end
local function fn()
  local inst = CreateEntity()
  inst:AddComponent("combat")
  inst:ListenForEvent("attacked", OnAttacked)
  return inst
end
return Prefab("zzbrute", fn)`,
    'prefabs/zzbrute.lua',
  );
  assert.match(text, /inst\.components\.combat\.SetTarget\(data\.attacker\);/);
});
