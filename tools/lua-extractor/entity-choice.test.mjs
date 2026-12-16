import assert from 'node:assert/strict';
import test from 'node:test';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const scaffold = (body, stateDrafts) =>
  emitPrefabScaffold(`local function f(inst, other, data)\n${body}\nend`, 'prefabs/newthing.lua', { stateDrafts });

for (const stateDrafts of [false, true]) {
  test(`(a or b) of two entities is a receiver${stateDrafts ? ' in state drafts' : ''}`, () => {
    const output = scaffold(
      `local theta = -(inst.entity:GetParent() or inst).Transform:GetRotation() * DEGREES
      inst.angle = (inst.entity:GetParent() or inst).Transform:GetRotation() * DEGREES
      local x, y, z = (other or inst).Transform:GetWorldPosition()
      local pos = (inst.entity:GetParent() or inst):GetPosition();
      (inst.entity:GetParent() or inst):AddTag("x")
      if (inst.entity:GetParent() or inst):HasTag("y") then
        (inst.entity:GetParent() or inst).AnimState:SetFrame(3)
      end
      if (inst.entity:GetParent() or inst).components.health ~= nil then
        inst:Remove()
      end`,
      stateDrafts,
    );
    // `other or inst` says that other may be nil.
    assert.match(output, /other: PrefabInstance \| undefined/);
    assert.match(output, /JS draft: (?:let|const) theta = \(-\(inst\.entityParent \?\? inst\)\.rotation \* DEGREES\);/);
    assert.match(output, /JS draft: inst\.angle = \(\(inst\.entityParent \?\? inst\)\.rotation \* DEGREES\);/);
    assert.match(output, /\nlet \{ x, y, z \} = \(other \?\? inst\)\.getPosition\(\);/);
    assert.match(
      output,
      /JS draft: (?:let|const) pos(?:: Vector3)? = \(inst\.entityParent \?\? inst\)\.getPosition\(\);/,
    );
    assert.match(output, /\n\(inst\.entityParent \?\? inst\)\.addTag\("x"\);/);
    assert.match(output, /\n\(inst\.entityParent \?\? inst\)\.hasTag\("y"\)\n/);
    assert.match(output, /JS draft: \(inst\.entityParent \?\? inst\)\.sprite\.setFrame\(3\);/);
    // The parent's type declares no components.
    assert.doesNotMatch(output, /^\(inst\.entityParent \?\? inst\)\.components/m);
  });
}

test('a choice with an unknown entity is a draft, and one with a literal is none', () => {
  const output = scaffold(
    `(data.target or inst).Transform:SetPosition(1, 0, 2)
    local name = (data.name or ""):gsub("a", "b");
    (data.on and inst.Open or inst.Close)(inst)`,
  );
  assert.match(output, /JS draft: \(data\.target \?\? inst\)\.setPosition\(1, 0, 2\);\nTODO<void>/);
  assert.doesNotMatch(output, /data\.name \?\?|data\.on \?/);
});
