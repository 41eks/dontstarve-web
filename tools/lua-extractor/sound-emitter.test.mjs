import assert from 'node:assert/strict';
import test from 'node:test';

import { soundEmitterSchema } from './sound-emitter.mjs';

test('extracts emitter calls in a shared prefab file and stategraph, including arguments and timeline', () => {
  const sources = {
    'prefabs/test.lua': `
local build = require "prefabs/test_common"
local sounds = { walk = "test/creature/walk" }
local function fn()
    local inst = build()
    inst.sounds = sounds
    inst:SetStateGraph("SGtest")
end`,
    'prefabs/test_common.lua': `
local function build()
    local inst = CreateEntity()
    inst.entity:AddSoundEmitter()
    return inst
end
return build`,
    'stategraphs/SGtest.lua': `
local function StartTalk(inst)
    local name = inst.soundsname or inst.prefab
    inst.SoundEmitter:PlaySound("test/characters/"..name.."/talk_LP", "talk")
end
local state = State{
    name = "walk",
    onenter = function(inst)
        inst.SoundEmitter:PlaySound(inst.sounds.walk, nil, .5, true)
    end,
    timeline = {
        TimeEvent(15*FRAMES, function(inst)
            inst.child.SoundEmitter:PlaySoundWithParams("test/creature/hit", { intensity = -0.5 })
        end),
    },
    onexit = function(inst)
        if inst.SoundEmitter:PlayingSound("talk") then
            inst.SoundEmitter:SetParameter("talk", "intensity", inst.intensity)
            inst.SoundEmitter:KillSound("talk")
        end
    end,
}`,
    'prefabs/extra.lua': `
TheFocalPoint.SoundEmitter:KillAllSounds()
local path = "DEFAULT_FALLBACK"
path = PICKUPSOUNDS[path]
TheFocalPoint.SoundEmitter:PlaySound(path)`,
  };
  const schema = soundEmitterSchema(
    'test',
    'prefabs/test.lua',
    file => {
      assert.ok(Object.hasOwn(sources, file), `unexpected Lua source ${file}`);
      return sources[file];
    },
    ['prefabs/extra.lua', 'prefabs/test_common.lua'],
  );
  assert.deepEqual(schema.sources, Object.keys(sources));
  assert.deepEqual(schema.emitters, [{ target: 'inst', file: 'prefabs/test_common.lua', line: 4, within: 'build' }]);
  assert.deepEqual(schema.events, ['test/characters/test/talk_LP', 'test/creature/hit', 'test/creature/walk']);
  assert.deepEqual(schema.calls[0], {
    target: 'inst',
    method: 'PlaySound',
    args: [
      { expression: '"test/characters/"..name.."/talk_LP"', candidates: ['test/characters/test/talk_LP'] },
      'talk',
    ],
    file: 'stategraphs/SGtest.lua',
    line: 4,
    within: 'StartTalk',
  });
  assert.equal(schema.calls[1].within, 'walk.onenter');
  assert.deepEqual(schema.calls[1].args, [
    { expression: 'inst.sounds.walk', candidates: ['test/creature/walk'] },
    null,
    0.5,
    true,
  ]);
  assert.equal(schema.calls[2].target, 'inst.child');
  assert.equal(schema.calls[2].time, '15*FRAMES');
  assert.deepEqual(schema.calls[2].args, ['test/creature/hit', { intensity: -0.5 }]);
  assert.deepEqual(
    schema.calls.slice(3).map(({ method, args }) => [method, args]),
    [
      ['PlayingSound', ['talk']],
      ['SetParameter', ['talk', 'intensity', { expression: 'inst.intensity' }]],
      ['KillSound', ['talk']],
      ['KillAllSounds', []],
      ['PlaySound', [{ expression: 'path' }]],
    ],
  );
});
