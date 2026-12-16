import assert from 'node:assert/strict';
import test from 'node:test';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

for (const stateDrafts of [false, true]) {
  test(`Transform:GetRotation() of a known entity is code${stateDrafts ? ' with state drafts' : ''}`, () => {
    const output = emitPrefabScaffold(
      `local function f(inst, other, data)
        local rot = inst.Transform:GetRotation()
        local back = other.Transform:GetRotation() + 180
        rot = rot - inst.Transform:GetRotation()
        inst.Transform:SetRotation(other.Transform:GetRotation())
        inst.Transform:SetRotation((inst.entity:GetParent() or inst).Transform:GetRotation() - 90)
        if inst.Transform:GetRotation() > 90 then
          inst:Remove()
        end
        local theta = inst.Transform:GetRotation() * DEGREES
        local unknown = data.fx.Transform:GetRotation()
        other.Transform:SetRotation(rot + back + theta + unknown)
      end
      local function g(inst)
        return inst.Transform:GetRotation()
      end`,
      'prefabs/newthing.lua',
      { stateDrafts },
    );
    assert.match(output, /\nlet rot = inst\.rotation;/);
    assert.match(output, /\nlet back = other\.rotation \+ 180;/);
    assert.match(output, /\nrot = rot - inst\.rotation;/);
    assert.match(output, /\ninst\.setRotation\(other\.rotation\);/);
    assert.match(output, /\ninst\.setRotation\(\(inst\.entityParent \?\? inst\)\.rotation - 90\);/);
    assert.match(output, /\ninst\.rotation > 90\n/);
    assert.match(output, /theta = \(inst\.rotation \* DEGREES\);\nlet theta = inst\.rotation \* TODO<number>\(10\);/);
    assert.match(output, /\nlet unknown = TODO<number>\(11\);/);
    assert.match(output, /function g\(inst: PrefabInstance\): number \{\n(?:void.*\n|\/\/.*\n)*return inst\.rotation;/);
  });
}
