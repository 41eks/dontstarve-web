import assert from 'node:assert/strict';
import test from 'node:test';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const scaffold = (body, stateDrafts) =>
  emitPrefabScaffold(`local function f(inst, data)\n${body}\nend`, 'prefabs/newthing.lua', { stateDrafts });

for (const stateDrafts of [false, true]) {
  test(`entity:GetParent() is entityParent${stateDrafts ? ' in state drafts' : ''}`, () => {
    const output = scaffold(
      `local parent = inst.entity:GetParent()
      if parent ~= nil then
        parent:AddTag("x")
      end
      if inst.entity:GetParent() == nil then
        inst:Remove()
      end
      inst.entity:GetParent():AddTag("w")
      inst._parent = inst.entity:GetParent()
      local found = data.fx.entity:GetParent()
      local x, y, z = inst.entity:GetParent().Transform:GetWorldPosition()
      inst.AnimState:SetFrame(inst.entity:GetParent().AnimState:GetCurrentAnimationFrame())`,
      stateDrafts,
    );
    assert.match(output, /\nlet parent = inst\.entityParent as PrefabInstance \| undefined;/);
    assert.match(output, /\nparent\.addTag\("x"\);/);
    assert.match(output, /\ninst\.entityParent === undefined\n/);
    assert.match(output, /\ninst\.entityParent!\.addTag\("w"\);/);
    assert.match(output, /JS draft: inst\._parent = inst\.entityParent;/);
    assert.match(output, /JS draft: (?:let|const) found = data\.fx\.entityParent;/);
    assert.match(output, /\nlet \{ x, y, z \} = inst\.entityParent!\.getPosition\(\);/);
    assert.match(
      output,
      /JS draft: inst\.sprite\.setFrame\(inst\.entityParent!\.AnimState\.GetCurrentAnimationFrame\(\)\);/,
    );
  });
}

test('a parent has the components of a PrefabInstance only as a local, and GetParent of another handle is another', () => {
  const direct = scaffold('if inst.entity:GetParent().components.health ~= nil then inst:Remove() end');
  assert.doesNotMatch(direct, /^inst\.entityParent!\.components/m);
  const local = scaffold(
    'local parent = inst.entity:GetParent()\nif parent ~= nil and parent.components.health ~= nil then inst:Remove() end',
  );
  assert.match(local, /\nparent\.components\.health !== undefined\n/);
  assert.doesNotMatch(scaffold('local parent = data.widget:GetParent()'), /entityParent/);
});
