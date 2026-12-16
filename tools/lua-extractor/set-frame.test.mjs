import assert from 'node:assert/strict';
import test from 'node:test';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const source = `local function f(inst, other, n, data)
  inst.AnimState:SetFrame(5)
  inst.AnimState:SetFrame(n - 1)
  inst.AnimState:SetFrame(data.frame)
  inst.AnimState:SetFrame(math.random(inst.AnimState:GetCurrentAnimationNumFrames()) - 1)
  data.fx.AnimState:SetFrame(math.random(data.fx.AnimState:GetCurrentAnimationNumFrames()) - 1)
  other.AnimState:SetFrame(math.random(inst.AnimState:GetCurrentAnimationNumFrames()) - 1)
  other.AnimState:SetFrame(2)
  other:AddTag("x")
end`;

test('AnimState:SetFrame is the call of the sprite, with a fraction for a random frame', () => {
  const output = emitPrefabScaffold(source, 'prefabs/newthing.lua');
  assert.match(output, /\ninst\.sprite\.setFrame\(5\);/);
  assert.match(output, /\ninst\.sprite\.setFrame\(n - 1\);/);
  assert.match(
    output,
    /JS draft: inst\.sprite\.setFrame\(data\.frame\);\ninst\.sprite\.setFrame\(TODO<number>\(4\)\);/,
  );
  assert.match(output, /\ninst\.sprite\.setFrameAt\(Math\.random\(\)\);/);
  assert.match(output, /JS draft: data\.fx\.sprite\.setFrameAt\(Math\.random\(\)\);/);
  // The frames of another entity's clip are a count.
  assert.match(
    output,
    /JS draft: other\.sprite\.setFrame\(\(\(Math\.floor\(Math\.random\(\) \* inst\.sprite\.numFrames \/\* 0 until drawn \*\/\) \+ 1\) - 1\)\);/,
  );
  // Another entity's art is written through a slot of its sprite, which the port decides.
  assert.match(output, /JS draft: other\.sprite\.setFrame\(2\);\nTODO<void>\(8\);/);
  assert.doesNotMatch(output, /AnimState\.SetFrame/);
});

test('state drafts write the same calls', () => {
  const output = emitPrefabScaffold(source, 'prefabs/newthing.lua', { stateDrafts: true });
  assert.match(output, /\ninst\.sprite\.setFrame\(5\);/);
  assert.match(output, /\ninst\.sprite\.setFrameAt\(Math\.random\(\)\);/);
  assert.match(output, /JS draft: other\.sprite\.setFrame\(2\);/);
  assert.match(output, /JS draft: inst\.sprite\.setFrame\(data\.frame\);/);
  assert.match(output, /JS draft: data\.fx\.sprite\.setFrameAt\(Math\.random\(\)\);/);
});
