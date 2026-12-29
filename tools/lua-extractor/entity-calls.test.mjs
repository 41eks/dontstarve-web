import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';

/** The code of a listener of an unported prefab, without comments. */
const code = (body, id = 'newthing') =>
  emitPrefabScaffold(
    `local function Equip(inst, owner, name)
      ${body}
    end
    local function fn()
      local inst = CreateEntity()
      inst:AddComponent("health")
      inst:ListenForEvent("onremove", function() Equip(inst, inst, "x") end)
      return inst
    end
    return Prefab("${id}", fn)`,
    'prefabs/newthing.lua',
  ).replace(/^\s*\/\/.*\n/gm, '');

test('calls of an entity and its engine parts are code, with their TS names and types', () => {
  const output = code(`inst:AddTag("a") inst:RemoveTag("b") inst.entity:AddTransform()
    inst.entity:AddAnimState() inst.entity:AddSoundEmitter()
    inst.AnimState:SetBank("bank") inst.AnimState:PlayAnimation("idle", true)
    inst.AnimState:SetMultColour(0, .5, -1, 1) inst.Transform:SetScale(2, 2, 2)
    inst.MiniMapEntity:SetIcon("icon.png") inst.SoundEmitter:KillSound("loop") inst.Physics:SetMass(0)
    inst.sg:GoToState("idle") inst:Remove()`);
  for (const line of [
    'inst.addTag("a");',
    'inst.removeTag("b");',
    'inst.AddTransform();',
    'inst.AddAnimState();',
    'inst.AddSoundEmitter();',
    'inst.AnimState.SetBank("bank");',
    'inst.AnimState.PlayAnimation("idle", true);',
    'inst.AnimState.SetMultColour(0, 0.5, -1, 1);',
    'inst.setScale(2, 2, 2);',
    'inst.minimap.SetIcon("icon.png");',
    'inst.SoundEmitter!.KillSound("loop");',
    'inst.physics.SetMass(0);',
    'inst.sg!.goToState("idle");',
    'inst.remove();',
  ]) {
    assert.ok(output.includes(`\n${line}\n`), `${line}\n${output}`);
  }
});

test('an argument that is not known is a hole of its type, and a tested name is written', () => {
  const output = code(`inst.AnimState:PlayAnimation(Pick(), true)
    local build = inst:GetSkinName()
    inst.AnimState:SetDeltaTimeMultiplier(1 + Rate())
    if inst.prefab ~= nil then inst:AddTag(inst.prefab) end`);
  assert.match(output, /inst\.AnimState\.PlayAnimation\(TODO<string>\(2\), true\);/);
  assert.match(output, /inst\.AnimState\.SetDeltaTimeMultiplier\((?:1 \+ )?TODO<number>\(4\)\);/);
  assert.match(output, /inst\.addTag\(inst\.prefab\);/);
});

test('what a port has to decide stays a hole', () => {
  // The scripts do not say whether a clip pushed without `loop` loops.
  assert.match(code('inst.AnimState:PushAnimation("idle")'), /PushAnimation\("idle", TODO<boolean>\(2\)\);/);
  // Only a sound of sound.ts has the type.
  const sound = code('inst.SoundEmitter:PlaySound("dontstarve/pig/attack") inst.SoundEmitter:PlaySound("no/such")');
  assert.match(sound, /import type \{ SoundEventPath \} from '\.\/sound';/);
  assert.match(sound, /PlaySound\("dontstarve\/pig\/attack"\);/);
  assert.match(sound, /PlaySound\(TODO<SoundEventPath>\(2\)\);/);
  // Equipment writes its owner's art through a slot of the owner's sprite.
  assert.doesNotMatch(code('owner:HasTag("x") owner.AnimState:PlayAnimation("idle")'), /owner\.AnimState/);
  // An unmapped method.
  assert.doesNotMatch(code('inst.AnimState:SetLayer(1)'), /SetLayer/);
  // A collider keeps DST units, and the unit of a name is not known.
  const shape = code('inst.Physics:SetCapsule(.5, 2) inst.Physics:SetSphere(name)');
  assert.match(shape, /inst\.physics\.SetCapsule\(0\.5, 2\);\ninst\.physics\.SetSphere\(TODO<number>\(2\)\);/);
  // A ported class may name its states.
  assert.doesNotMatch(code('inst.sg:GoToState("idle")', 'pigman'), /goToState/);
});
