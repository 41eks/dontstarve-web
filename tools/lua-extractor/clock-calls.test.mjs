import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const MODULE = String.raw`'\.\.\/\.\.\/signals\/src\/gameTimeScheduler'`;
const prefab = (body, options) =>
  emitPrefabScaffold(`local function f(inst)\n${body}\nend`, 'prefabs/newthing.lua', options);

for (const stateDrafts of [false, true]) {
  test(`GetTime, GetTick and GetTickTime are code with their import${stateDrafts ? ' with state drafts' : ''}`, () => {
    const output = prefab(
      `local time = GetTime()
      local tick = GetTick()
      local dt = GetTickTime()
      local late = GetTime() - time
      local simtick = TheSim:GetTick()
      local simdt = TheSim:GetTickTime() * 2`,
      { stateDrafts },
    );
    assert.match(output, new RegExp(`\\nimport \\{ GetTime, GetTick, GetTickTime \\} from ${MODULE};\\n`));
    assert.match(output, /\nlet time = GetTime\(\);/);
    assert.match(output, /\nlet tick = GetTick\(\);/);
    assert.match(output, /\nlet dt = GetTickTime\(\);/);
    assert.match(output, /\nlet late = GetTime\(\) - time;/);
    assert.match(output, /\nlet simtick = GetTick\(\);/);
    assert.match(output, /\nlet simdt = GetTickTime\(\) \* 2;/);
    assert.doesNotMatch(output, /= TODO</);
  });

  test(`a component calls the clock as a value import${stateDrafts ? ' with state drafts' : ''}`, () => {
    const output = emitComponentScaffold(
      `local Clock = Class(function(self, inst) self.inst = inst self.last = nil end)
      function Clock:Mark()
        self.last = GetTime()
      end
      function Clock:Late(t)
        local time = GetTime()
        return time > 2
      end
      return Clock`,
      'components/clock.lua',
      { stateDrafts },
    );
    assert.match(output, new RegExp(`\\nimport \\{ GetTime \\} from ${MODULE};\\n`));
    assert.match(output, /\nlet time = GetTime\(\);/);
    assert.match(output, /JS draft: this\.last = GetTime\(\);/);
  });
}

test('a draft alone, a local of that name and another TheSim method import nothing', () => {
  assert.doesNotMatch(prefab('inst.last = GetTime()'), /import [^;]*GetTime/);
  assert.match(prefab('inst.last = GetTime()'), /JS draft: inst\.last = GetTime\(\);/);
  assert.doesNotMatch(
    prefab('local GetTime = inst.clock\nlocal t = GetTime()'),
    /import [^;]*GetTime|\nlet t = GetTime/,
  );
  assert.match(prefab('local t = TheSim:GetRealTime()'), /= TODO</);
});
