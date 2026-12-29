import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const prefab = (body, options) =>
  emitPrefabScaffold(`local function f(inst)\n${body}\nend`, 'prefabs/newthing.lua', options);

for (const stateDrafts of [false, true]) {
  test(`the queries of TheWorld.Map are code with their import${stateDrafts ? ' with state drafts' : ''}`, () => {
    const output = prefab(
      `local x, y, z = inst.Transform:GetWorldPosition()
      local tile = TheWorld.Map:GetTileAtPoint(x, y, z)
      if TheWorld.Map:IsOceanAtPoint(x, 0, z, true) and not TheWorld.Map:IsVisualGroundAtPoint(x, y, z) then
        return false
      end
      local pt = inst:GetPosition()
      return tile == 4 or TheWorld.Map:IsPassableAtPoint(pt:Get())`,
      { stateDrafts },
    );
    assert.match(output, /\nimport \{ TheWorld \} from '\.\/TheWorld';\n/);
    assert.match(output, /\nlet tile = TheWorld\.Map\.GetTileAtPoint\(x, y, z\);/);
    assert.match(output, /\nTheWorld\.Map\.IsOceanAtPoint\(x, 0, z, true\) &&/);
    assert.match(output, /!\(?[^]*?TheWorld\.Map\.IsVisualGroundAtPoint\(x, y, z\)/);
    assert.match(output, /TheWorld\.Map\.IsPassableAtPoint\(pt\.x, pt\.y, pt\.z\)/);
  });
}

test('a component imports TheWorld from the prefab package', () => {
  const output = emitComponentScaffold(
    `local Aware = Class(function(self, inst) self.inst = inst end)
    function Aware:IsOnLand()
      local x, y, z = self.inst.Transform:GetWorldPosition()
      return TheWorld.Map:IsAboveGroundAtPoint(x, y, z)
    end
    return Aware`,
    'components/aware.lua',
  );
  assert.match(output, /\nimport \{ TheWorld \} from '\.\.\/\.\.\/prefab\/src\/TheWorld';\n/);
  assert.match(output, /return TheWorld\.Map\.IsAboveGroundAtPoint\(x, y, z\);/);
});

test('another map, an unported query and a position of unknown units keep their hole', () => {
  const at = 'local x, y, z = inst.Transform:GetWorldPosition()\n';
  for (const call of ['inst.Map:GetTileAtPoint(x, y, z)', 'TheWorld.Map:IsInLunacyArea(x, y, z)']) {
    const output = prefab(`${at}local value = ${call}`, { stateDrafts: true });
    assert.match(output, /\nlet value = TODO</);
    assert.doesNotMatch(output, /import \{ TheWorld \}/);
  }
  const offset = prefab(`${at}local tile = TheWorld.Map:GetTileAtPoint(x + 4, 0, z)`, { stateDrafts: true });
  assert.match(offset, /\nlet tile = TODO<number>/);
  assert.doesNotMatch(offset, /JS draft: .*GetTileAtPoint/);
});
