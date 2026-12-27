import assert from 'node:assert/strict';
import test from 'node:test';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const scaffold = (body, options) =>
  emitPrefabScaffold(`local function f(inst, n, names, data)\n${body}\nend`, 'prefabs/newthing.lua', options);

for (const options of [{}, { stateDrafts: true }]) {
  test(`math.random is Math.random, with the integers of its other forms${options.stateDrafts ? ' (state drafts)' : ''}`, () => {
    const output = scaffold(
      `local a = math.random()
      local b = math.random(3)
      local c = math.random(2, 5)
      local d = math.random(-1, 1)
      local zero = math.random(0, n)
      local e = 5 + math.random() * 3
      local g = math.random(n, n + 2)
      if math.random() < 0.5 then inst:AddTag("x") end
      inst.Transform:SetRotation(math.random() * 360)`,
      options,
    );
    assert.match(output, /\nlet a = Math\.random\(\);/);
    assert.match(output, /\nlet b = Math\.floor\(Math\.random\(\) \* 3\) \+ 1;/);
    assert.match(output, /\nlet c = Math\.floor\(Math\.random\(\) \* 4\) \+ 2;/);
    assert.match(output, /\nlet d = Math\.floor\(Math\.random\(\) \* 3\) - 1;/);
    assert.match(output, /\nlet zero = Math\.floor\(Math\.random\(\) \* \(n \+ 1\)\);/);
    assert.match(output, /\nlet e = 5 \+ \(?Math\.random\(\) \* 3\)?;/);
    assert.match(output, /\nlet g = Math\.floor\(Math\.random\(\) \* \(\(n \+ 2\) - n \+ 1\)\) \+ n;/);
    assert.match(output, /\nMath\.random\(\) < 0\.5\n/);
    assert.match(output, /\ninst\.setRotation\(Math\.random\(\) \* 360\);/);
  });
}

test('a random element counts from 0, and a shadowed math is another', () => {
  const output = scaffold(`data.name = names[math.random(#names)]
    data.other = names[math.random(1, #names)]
    data.clip = "idle"..math.random(3)
    data.low = math.random(data.roll(), 5)
    local math = data.math
    data.mine = math.random(3)`);
  assert.match(output, /JS draft: data\.name = names\[Math\.floor\(Math\.random\(\) \* names\.length\)\];/);
  assert.match(output, /JS draft: data\.other = names\[Math\.floor\(Math\.random\(\) \* names\.length\)\];/);
  assert.match(output, /JS draft: data\.clip = `idle\$\{\(Math\.floor\(Math\.random\(\) \* 3\) \+ 1\)\}`;/);
  assert.doesNotMatch(output, /JS draft: data\.low/);
  assert.match(output, /JS draft: data\.mine = math\.random\(3\);/);
});
