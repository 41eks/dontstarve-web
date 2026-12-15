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
  assert.match(whole, /function finished\(inst: PrefabInstance, payload: EventData<'timerdone'>\)/);
  const one = emitSourceScaffold(source, 'components/example.lua', 'finished');
  assert.match(one, /import type \{ EventData \} from '.\/entityEvents';/);
  const profile = emitStickHeadScaffold(source, file, 'finished', {
    stateDrafts: true,
    signatures: "export type finished = (inst: Example, payload: EntityEventData['timerdone']) => void;",
  });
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
