import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';

for (const stateDrafts of [false, true]) {
  const scaffold = source => emitComponentScaffold(source, 'components/bag.lua', { stateDrafts });
  const mode = stateDrafts ? ' with state drafts' : '';

  test(`self.inst is the entity of the component${mode}`, () => {
    const output = scaffold(
      `local function onfull(self, full)
        self.inst:AddTag("full")
      end
      local function OnAttacked(inst, data) end
      local Bag = Class(function(self, inst)
        self.inst = inst
        inst:AddTag("bag")
        self.inst:ListenForEvent("attacked", OnAttacked)
      end, nil, { full = onfull })
      function Bag:Open()
        if self.inst:HasTag("open") or self.inst.components.health == nil then
          return
        end
        self.inst.AnimState:PlayAnimation("open")
        self.inst.SoundEmitter:PlaySound("dontstarve/common/fireOut")
        self.inst.components.health:SetMaxHealth(100)
        local x, y, z = self.inst.Transform:GetWorldPosition()
        local later = function() self.inst:Remove() end
        local inst = self.inst
        inst:RemoveTag("full")
        return x
      end
      return Bag`,
    );
    assert.match(output, /import type \{ PrefabInstance \} from '\.\.\/\.\.\/prefab\/src\/prefabInstance';/);
    assert.match(output, /\ndeclare inst: PrefabInstance;/);
    assert.match(output, /\nconstructor\(inst: PrefabInstance\) \{/);
    assert.match(output, /\nthis\.inst = inst;/);
    assert.match(output, /\ninst\.addTag\("bag"\);/);
    assert.match(output, /\nself\.inst\.addTag\("full"\);/);
    assert.match(output, /\nthis\.inst\.ListenForEvent\("attacked", OnAttacked\);/);
    assert.match(output, /this\.inst\.hasTag\("open"\)/);
    assert.match(output, /this\.inst\.components\.health === undefined/);
    assert.match(output, /\nthis\.inst\.AnimState\.PlayAnimation\("open"\);/);
    assert.match(output, /\nthis\.inst\.components\.health!\.SetMaxHealth\(100\);/);
    assert.match(output, /= this\.inst\.getPosition\(\);/);
    assert.match(output, /\nthis\.inst\.remove\(\);/);
    assert.match(output, /\nlet inst = this\.inst;/);
    assert.match(output, /\ninst\.removeTag\("full"\);/);
    // Types that a prefab imports from its own folder.
    assert.doesNotMatch(output, /from '\.\/(?:prefabInstance|sound|worldContext)'/);
  });

  test(`an inst that the component does not keep is unknown${mode}`, () => {
    for (const code of ['self.inst = inst.owner', 'self.inst = inst self.inst = nil', 'self.owner = inst']) {
      const output = scaffold(`local Bag = Class(function(self, inst)
        ${code}
      end)
      function Bag:Open() self.inst:AddTag("open") end
      return Bag`);
      assert.match(output, /constructor\(inst: unknown\)/);
      assert.doesNotMatch(output, /declare inst: PrefabInstance/);
      assert.match(output, /\nTODO<void>\(4\);/);
    }
  });
}

test('the inst of a component that only a world has is unknown', () => {
  const luaRoot = mkdtempSync(join(tmpdir(), 'owner-entity-'));
  try {
    mkdirSync(join(luaRoot, 'prefabs'));
    writeFileSync(
      join(luaRoot, 'prefabs/forest.lua'),
      'inst:AddComponent("spawner") inst:AddComponent("timer") return MakeWorld("forest")',
    );
    writeFileSync(join(luaRoot, 'prefabs/pig.lua'), 'inst:AddComponent("timer")');
    const inst = name =>
      /constructor\(inst: (\w+)\)/.exec(
        emitComponentScaffold('return Class(function(self, inst) self.inst = inst end)', `components/${name}.lua`, {
          luaRoot,
        }),
      )[1];
    assert.equal(inst('spawner'), 'unknown');
    assert.equal(inst('timer'), 'PrefabInstance');
  } finally {
    rmSync(luaRoot, { recursive: true });
  }
});
