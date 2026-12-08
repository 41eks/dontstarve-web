import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import stagehandPrefab from './stagehand-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
const { profile: stagehand } = stagehandPrefab;

test(
  'replays the stagehand brain and graph against the original Lua update managers',
  { skip: !sourceRoot },
  async () => {
    const snapshot = await recordPrefab(sourceRoot, stagehand.file, 'stagehand', {
      ...stagehand,
      replayAnimationSeconds: stagehand.replayAnimationSeconds(),
    });
    const [, day, , night] = snapshot.recordings;
    assert.ok(day.operations.every(op => op.tick === undefined));
    const entry = (replay, kind, name) => replay.operations.find(op => op.kind === kind && op.name === name);
    const transitions = replay => replay.operations.filter(op => op.kind === 'transition').map(op => op.name);
    const frames = (replay, state) =>
      replay.operations.filter(op => op.kind === 'timeline' && op.name === state).map(op => op.args[0].frame);
    assert.equal(entry(day.replay, 'visit', 'StandStill').args[0].after, 'RUNNING');
    assert.equal(entry(day.replay, 'visit', 'FindClosest'), undefined);
    assert.deepEqual(transitions(day.replay), ['initialstate', 'idle_hiding', 'hit', 'idle', 'idle_hiding']);
    assert.deepEqual(frames(day.replay, 'hit'), [0, 3]);

    const closest = entry(night.replay, 'visit', 'FindClosest');
    assert.equal(closest.source.file, 'behaviours/findclosest.lua');
    assert.equal(closest.args[0].target, 'campfire');
    assert.equal(entry(night.replay, 'visit', 'StandStill'), undefined);
    assert.deepEqual(entry(night.replay, 'query', 'FindEntities').args[0].matches, ['campfire']);
    assert.deepEqual(transitions(night.replay), ['initialstate', 'idle_hiding', 'standup', 'walk_start', 'walk']);
    assert.deepEqual(frames(night.replay, 'standup'), [2, 11, 12, 22]);

    const walk = night.replay.operations.find(op => op.name === 'PlayAnimation' && op.args[0] === 'walk_loop');
    assert.equal(walk.source.file, 'stategraphs/commonstates.lua');
    assert.equal(walk.args[1], true);
    assert.ok(day.replay.loadedFiles.includes('stategraphs/commonstates.lua'));
    assert.ok(!day.replay.coverage.some(({ file }) => file === 'stategraphs/commonstates.lua'));
    assert.ok(night.replay.coverage.some(({ file }) => file === 'stategraphs/commonstates.lua'));
  },
);

test(
  'distinguishes DoAction intent from PerformBufferedAction at the stategraph frame',
  { skip: !sourceRoot },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'dst-lua-replay-'));
    try {
      const fixture = {
        'prefabs/replay_fixture.lua': `
local brain = require("brains/replay_fixture")
return Prefab("replay_fixture", function()
    local inst = CreateEntity()
    inst:AddComponent("locomotor")
    inst:SetStateGraph("SGreplay_fixture")
    inst:SetBrain(brain)
    return inst
end)
`,
        'brains/replay_fixture.lua': `
require("behaviours/doaction")
local TestBrain = Class(Brain, function(self, inst) Brain._ctor(self, inst) end)
function TestBrain:OnStart()
    local function choose(inst)
        return not inst.committed and BufferedAction(inst, nil, ACTIONS.TEST) or nil
    end
    self.bt = BT(self.inst, DoAction(self.inst, choose))
end
return TestBrain
`,
        'stategraphs/SGreplay_fixture.lua': `
ACTIONS.TEST.fn = function(action)
    action.doer.committed = true
    return true
end
return StateGraph("fixture", {
    State{ name = "idle" },
    State{ name = "work", timeline = {
        TimeEvent(3 * FRAMES, function(inst) inst:PerformBufferedAction() end),
    } },
}, {}, "idle", { ActionHandler(ACTIONS.TEST, "work") })
`,
      };
      const fixtureDirs = new Set(Object.keys(fixture).map(file => file.split('/')[0]));
      for (const name of await readdir(sourceRoot)) {
        if (fixtureDirs.has(name)) {
          await mkdir(join(root, name));
          for (const file of await readdir(join(sourceRoot, name))) {
            await symlink(join(sourceRoot, name, file), join(root, name, file));
          }
        } else {
          await symlink(join(sourceRoot, name), join(root, name));
        }
      }
      for (const [file, source] of Object.entries(fixture)) {
        await writeFile(join(root, file), source);
      }
      const snapshot = await recordPrefab(root, 'prefabs/replay_fixture.lua', 'replay_fixture', {
        requires: ['class', 'brain', 'behaviourtree'],
        scenarios: [{ name: 'action', master: true, seed: 1, replay: { steps: [{ advance: 8 }] } }],
      });
      const { operations } = snapshot.recordings[0].replay;
      const intent = operations.find(op => op.kind === 'actionIntent');
      const commit = operations.find(op => op.kind === 'actionCommit');
      const frame = operations.find(op => op.kind === 'timeline' && op.name === 'work');
      const applied = operations.find(op => op.kind === 'write' && op.name === 'committed');
      assert.equal(intent.name, 'ACTIONS.TEST');
      assert.equal(intent.source.file, 'behaviours/doaction.lua');
      assert.equal(commit.name, intent.name);
      assert.ok(intent.tick < commit.tick);
      assert.equal(commit.tick, frame.tick);
      assert.equal(frame.args[0].frame, 3);
      assert.equal(applied.tick, commit.tick);
      assert.ok(operations.some(op => op.kind === 'visit' && op.name === 'DoAction' && op.args[0].after === 'SUCCESS'));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
