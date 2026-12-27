import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const IMPORT = /\nimport \{ DEGREES \} from '\.\.\/\.\.\/behaviours\/src\/simutil';\n/;

for (const stateDrafts of [false, true]) {
  test(`DEGREES and RADIANS are code with their import${stateDrafts ? ' with state drafts' : ''}`, () => {
    const output = emitPrefabScaffold(
      `local function f(inst, data)
        local theta = -inst.Transform:GetRotation() * DEGREES
        local step = 45 * DEGREES
        local open = data.angle * DEGREES
        inst.Transform:SetRotation(theta * RADIANS)
        inst.Transform:SetRotation(math.cos(theta + step + open) / DEGREES)
      end`,
      'prefabs/newthing.lua',
      { stateDrafts },
    );
    assert.match(output, /\nimport \{ DEGREES, RADIANS \} from '\.\.\/\.\.\/behaviours\/src\/simutil';\n/);
    assert.match(output, /\nlet theta = \(-inst\.rotation\) \* DEGREES;/);
    assert.match(output, /\nlet step = 45 \* DEGREES;/);
    assert.match(output, /\nlet open = TODO<number>\(4\) \* DEGREES;/);
    assert.match(output, /\ninst\.setRotation\(theta \* RADIANS\);/);
    assert.match(output, /\ninst\.setRotation\(Math\.cos\(\(theta \+ step\) \+ open\) \/ DEGREES\);/);
  });
}

for (const stateDrafts of [false, true]) {
  test(`PI, PI2 and TWOPI are code${stateDrafts ? ' with state drafts' : ''}`, () => {
    const scaffold = body =>
      emitPrefabScaffold(`local function f(inst, data)\n${body}\nend`, 'prefabs/newthing.lua', { stateDrafts });
    const half = scaffold('local half = PI / 2\nlocal back = -PI');
    assert.match(half, /\nlet half = Math\.PI \/ 2;/);
    assert.match(half, /\nlet back = -Math\.PI;/);
    assert.doesNotMatch(half, /simutil/);
    const turn = scaffold('local theta = math.random() * TWOPI\nlocal step = PI2 / 8\nlocal a, b = TWOPI, PI');
    assert.match(turn, /\nimport \{ PI2 \} from '\.\.\/\.\.\/behaviours\/src\/simutil';\n/);
    assert.match(turn, /\nlet theta = Math\.random\(\) \* PI2;/);
    assert.match(turn, /\nlet step = PI2 \/ 8;/);
    // A draft gives the same names.
    const draft = emitPrefabScaffold(
      'local function f(inst)\n  inst._t = math.random() * TWOPI + PI\nend',
      'prefabs/newthing.lua',
    );
    assert.match(draft, /JS draft: inst\._t = \(\(Math\.random\(\) \* PI2\) \+ Math\.PI\);/);
  });
}

test('a component imports DEGREES too, while a draft alone and a local of that name import nothing', () => {
  const component = emitComponentScaffold(
    `local Turner = Class(function(self, inst) self.inst = inst end)
    function Turner:Angle(rot)
      return math.abs(rot) * DEGREES
    end
    return Turner`,
    'components/turner.lua',
  );
  assert.match(component, IMPORT);
  assert.match(component, /return Math\.abs\(rot\) \* DEGREES;/);
  const prefab = body => emitPrefabScaffold(`local function f(inst)\n${body}\nend`, 'prefabs/newthing.lua');
  assert.doesNotMatch(prefab('inst.angle = inst.rot * DEGREES'), /import [^;]*DEGREES/);
  assert.doesNotMatch(prefab('local DEGREES = 2\nlocal x = 45 * DEGREES'), /import [^;]*DEGREES/);
});
