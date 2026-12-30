import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import bishopPrefab from './bishop-config.mjs';
import firehoundPrefab from './firehound-config.mjs';
import glommerPrefab from './glommer-config.mjs';
import { recordPrefab } from './record.mjs';
import stagehandPrefab from './stagehand-config.mjs';
import trapPrefab from './trap-config.mjs';
import wilsonPrefab from './wilson-config.mjs';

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
  'runs scheduler tasks, extra sources and moved, removed or tagged targets in the glommer replays',
  { skip: !sourceRoot },
  async () => {
    const { profile } = glommerPrefab;
    const names = new Set([
      'master',
      'master-night-near',
      'replay-sleep',
      'replay-death',
      'replay-bored',
      'replay-goo',
      'replay-face',
      'replay-follow-arrive',
    ]);
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'glommer', {
      ...profile,
      scenarios: profile.scenarios.filter(({ name }) => names.has(name)),
      replayAnimationSeconds: profile.replayAnimationSeconds(),
    });
    const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
    const replayOps = name => recording(name).replay.operations;
    const calls = (operations, target, name) => operations.filter(op => op.target === target && op.name === name);
    assert.deepEqual(snapshot.prefabConstants, { WAKE_TO_FOLLOW_DISTANCE: 14, SLEEP_NEAR_LEADER_DISTANCE: 7 });

    // `tagged:` leaders record HasTag; a query answer on a recorded method keeps its call and arguments.
    const master = recording('master').operations;
    assert.deepEqual(
      calls(master, 'inst', 'HasTag').map(op => op.args[0]),
      ['glommerflower', 'glommerflower'],
    );
    assert.notEqual(calls(master, 'inst', 'HasTag')[0].entity, calls(master, 'inst', 'HasTag')[1].entity);
    assert.deepEqual(
      calls(recording('master-night-near').operations, 'components.follower', 'IsNearLeader').map(op => op.args),
      [[7], [14]],
    );

    // replay.scheduler: StartFlap's DoPeriodicTask runs every 4 frames from scheduler.lua until StopFlap cancels it.
    const sleep = replayOps('replay-sleep');
    const [periodic] = calls(sleep, 'inst', 'DoPeriodicTask');
    assert.equal(periodic.args[0], 4 / 30);
    assert.deepEqual(periodic.source, { file: 'stategraphs/SGglommer.lua', line: 25 });
    const flaps = sleep.filter(op => op.name === 'PlaySound' && op.args[0].endsWith('/flap')).map(op => op.tick);
    assert.deepEqual(flaps.slice(0, 4), [4, 8, 12, 16]);
    const [cancel] = calls(sleep, 'task', 'Cancel');
    assert.deepEqual([cancel.tick, cancel.source.line], [18, 30]);
    assert.ok(!flaps.some(tick => tick > 18 && tick < 53));

    // replay.sources: ocean_util.lua's LandFlyingCreature is covered and its calls from the graph are recorded; its
    // CollisionMaskBatcher starts from the mask RemovePhysicsColliders set earlier in the replay.
    const death = recording('replay-death').replay;
    assert.ok(death.coverage.some(({ file }) => file === 'ocean_util.lua'));
    assert.deepEqual(
      calls(death.operations, 'Physics', 'SetCollisionMask').map(op => op.args),
      [[32], [224]],
    );
    const landed = replayOps('replay-sleep').find(op => op.kind === 'functionCall' && op.name === 'onsleep');
    assert.equal(landed.function.file, 'ocean_util.lua');

    // A random step changes math.random() mid-replay: the idle animover enters bored.
    const bored = replayOps('replay-bored');
    assert.ok(bored.some(op => op.kind === 'transition' && op.name === 'bored'));
    assert.equal(calls(bored, 'SoundEmitter', 'PlaySound').filter(op => op.args[0].endsWith('idle_voice')).length, 2);

    // A run step calls OnSpawnFuel with the item argument, which goo hides and shows.
    const goo = replayOps('replay-goo');
    const fuel = calls(goo, 'inst', 'Hide')[0].entity;
    assert.deepEqual(
      goo.filter(op => op.entity === fuel).map(op => [op.name, op.tick]),
      [
        ['Hide', 0],
        ['Show', 31],
      ],
    );

    // removeTarget clears the follower's leader; moveTarget brings it within FaceEntity's reach while walking.
    const face = calls(replayOps('replay-face'), 'components.follower', 'GetLeader');
    assert.equal(face[0].returns[0].id, 'flower');
    assert.equal(face.at(-1).returns[0].kind, 'nil');
    assert.deepEqual(calls(replayOps('replay-follow-arrive'), 'inst', 'FacePoint')[0].args, [3, 0, 0]);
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
    inst.entity:AddAnimState()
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
require("stategraphs/commonstates")
ACTIONS.TEST.fn = function(action)
    action.doer.committed = true
    return true
end
local function mark(inst, value)
    if value > 5 then
        return 0
    end
    inst.marked = value
    return value + 1
end
local states = {
    State{ name = "idle" }, State{ name = "aimed", onenter = function(inst, target) inst:ForceFacePoint(target:GetPosition()) end },
    State{ name = "marked", onenter = function(inst) mark(inst, 1) end },
    State{ name = "work", timeline = {
        TimeEvent(3 * FRAMES, function(inst) inst:PerformBufferedAction() end),
    } },
}
local function stop(inst) inst.stopped = true end
local function later(inst) inst:DoTaskInTime(0, stop) end
CommonStates.AddSimpleState(states, "simple", "idle", nil, nil, nil, { onenter = later })
return StateGraph("fixture", states, {}, "idle", { ActionHandler(ACTIONS.TEST, "work") })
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
        scenarios: [
          { name: 'action', master: true, seed: 1, replay: { steps: [{ advance: 8 }] } },
          {
            name: 'goto',
            master: true,
            seed: 1,
            declarations: true,
            replay: {
              scheduler: true,
              steps: [{ goToState: 'marked' }, { advance: 1 }, { goToState: 'simple' }, { advance: 2 }],
            },
          },
          {
            name: 'aim',
            master: true,
            seed: 1,
            replay: {
              world: true,
              entities: [{ id: 'other', position: [2, 0, 1] }],
              steps: [{ goToState: 'aimed', dataTarget: 'other' }, { advance: 1 }],
            },
          },
        ],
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

      // A goToState step enters the state; its onenter calls the SG-local mark, recorded with its call site, arguments
      // and returns.
      const goto = snapshot.recordings[1].replay.operations;
      assert.ok(goto.some(op => op.kind === 'transition' && op.name === 'marked' && op.source.file === 'replay.lua'));
      const mark = goto.find(op => op.kind === 'functionCall' && op.name === 'mark');
      assert.deepEqual(mark.caller, { file: 'stategraphs/SGreplay_fixture.lua', function: 16, line: 16 });
      assert.deepEqual(mark.args, [{ kind: 'reference', entity: mark.entity, target: 'inst' }, 1]);
      assert.deepEqual(mark.returns, [2]);
      // A goToState step's dataTarget passes the replay entity as the state's data; ForceFacePoint is recorded.
      const aim = snapshot.recordings[2].replay.operations;
      assert.ok(aim.some(op => op.kind === 'transition' && op.name === 'aimed'));
      assert.deepEqual(aim.find(op => op.name === 'ForceFacePoint').args, [{ x: 2, y: 0, z: 1 }]);
      // The graph functions: onenter is a graph root, mark is listed through its call, with its --scaffold selector and
      // signature; the branch no replay ran is listed for the SG file.
      const fixtureFunctions = snapshot.declarations.functions.filter(
        fn => fn.file === 'stategraphs/SGreplay_fixture.lua',
      );
      const declared = fixtureFunctions.find(fn => fn.name === 'mark');
      assert.deepEqual(fixtureFunctions.find(fn => fn.name === 'marked.onenter').referencedBy, [
        'fixture marked.onenter',
      ]);
      assert.deepEqual(declared.calledBy, ['stategraphs/SGreplay_fixture.lua:16 marked.onenter']);
      assert.equal(declared.scaffold, 'stategraphs/SGreplay_fixture.lua#mark');
      assert.equal(declared.signature, 'type LuaSignature = (inst: unknown, value: unknown) => unknown;');
      // A function passed to a CommonStates builder by name is a root, and one it passes to DoTaskInTime by name is
      // listed as called by it; the replay records the task's call.
      assert.deepEqual(fixtureFunctions.find(fn => fn.name === 'later').referencedBy, [
        'fixture argument of CommonStates.AddSimpleState',
      ]);
      assert.deepEqual(fixtureFunctions.find(fn => fn.name === 'stop').calledBy, [
        'stategraphs/SGreplay_fixture.lua:22 later',
      ]);
      assert.ok(goto.some(op => op.kind === 'functionCall' && op.function.name === 'stop'));
      assert.deepEqual(
        snapshot.declarations.unexecuted
          .filter(region => region.file === 'stategraphs/SGreplay_fixture.lua')
          .map(({ kind, within, startLine }) => [kind, within, startLine]),
        [['branch', 'mark', 8]],
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

test('records Chester’s full-moon morph and leader queries in Lua call order', { skip: !sourceRoot }, async () => {
  const {
    default: { profile },
  } = await import('./chester-config.mjs');
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'chester', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
  });
  const operations = name => snapshot.recordings.find(recording => recording.scenario.name === name).replay.operations;
  const snow = operations('replay-snow-morph');
  const transition = snow.findIndex(op => op.kind === 'transition' && op.name === 'transition');
  const qualify = snow.findIndex(op => op.kind === 'functionCall' && op.name === 'CanMorph');
  const frame = snow.findIndex(op => op.kind === 'timeline' && op.name === 'transition' && op.args[0].frame === 60);
  const consume = snow.findIndex(op => op.kind === 'functionCall' && op.name === 'MorphChester');
  assert.ok(qualify < transition && transition < frame && frame < consume);
  assert.deepEqual(snow[qualify].returns, [false, true]);
  assert.deepEqual(snow[consume].args, [{ kind: 'reference', entity: snow[consume].entity, target: 'inst' }]);
  assert.deepEqual(snow[consume].returns, []);
  assert.equal(snow[consume].tick, snow[frame].tick);

  const follow = operations('replay-follow');
  assert.deepEqual(follow.find(op => op.kind === 'functionCall' && op.name === 'GetTarget').returns, [
    { kind: 'entity', id: 'leader' },
  ]);
  const visit = follow.find(op => op.kind === 'visit' && op.name === 'Follow');
  assert.equal(visit.args[0].target, 'leader');
  assert.ok(follow.some(op => op.kind === 'visit' && op.name === 'Follow' && op.args[0].after === 'FAILED'));
});

test('replays Hutch storage decisions and records resolved battery references', { skip: !sourceRoot }, async () => {
  const { default: hutch } = await import('./hutch-config.mjs');
  const { profile } = hutch;
  const names = new Set(['master', 'load-fugu', 'replay-fugu', 'replay-music']);
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'hutch', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => names.has(name)),
    replayAnimationSeconds: profile.replayAnimationSeconds(),
  });
  const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const operations = name => recording(name).replay.operations;
  const fugu = operations('replay-fugu');
  const frame = fugu.findIndex(op => op.kind === 'timeline' && op.name === 'morph' && op.args[0].frame === 40);
  const build = fugu.findIndex(op => op.name === 'SetBuild' && op.args[0] === 'hutch_pufferfish_build');
  const damage = fugu.findIndex(op => op.name === 'SetDefaultDamage');
  assert.ok(frame >= 0 && frame < build && build < damage);
  const findSpear = fugu.find(op => op.name === 'FindBattery' && op.args[1].name === 'DamageReflectBattery');
  assert.deepEqual(findSpear.returns, [{ kind: 'entity', id: 'spear' }]);
  assert.equal(findSpear.caller.line, 195);
  assert.equal(findSpear.tick, fugu[frame].tick);
  assert.deepEqual(fugu[damage].returns, []);
  assert.deepEqual(fugu.find(op => op.name === 'Use').args, [1]);
  assert.deepEqual(recording('load-fugu').operations.find(op => op.name === 'OnSave').args, [{ form: 'FUGU' }]);

  const music = operations('replay-music');
  assert.equal(music.filter(op => op.name === 'FollowSymbol' && op.args[1] === 'base_point').length, 3);
  assert.deepEqual(
    music.filter(op => op.name === 'SetParameter').map(op => op.args),
    [
      ['hutchMusic', 'intensity', 0],
      ['hutchMusic', 'intensity', 1],
      ['hutchMusic', 'intensity', 0],
    ],
  );
  assert.ok(music.findIndex(op => op.name === 'StartConsuming') < music.findIndex(op => op.name === 'StopConsuming'));
});

test('records the magician chest callbacks and deferred pocket attachment', { skip: !sourceRoot }, async () => {
  const { default: magicianChest } = await import('./magician-chest-config.mjs');
  const { profile } = magicianChest;
  const snapshot = await recordPrefab(sourceRoot, profile.file, magicianChest.prefab, profile);
  const [, master, loaded, burning] = snapshot.recordings;
  const methods = (recording, name) => recording.operations.filter(op => op.kind === 'call' && op.name === name);
  assert.ok(snapshot.recordings.every(recording => !methods(recording, 'SetStateGraph').length));
  assert.deepEqual(
    methods(master, 'PushAnimation').map(op => op.args),
    [['closed', false], ['loop'], ['closed', false], ['loop'], ['closed', false]],
  );
  const burnt = methods(loaded, 'PlayAnimation').at(-1);
  assert.deepEqual(burnt.args, ['burnt', true]);
  assert.ok(loaded.operations.indexOf(burnt) < loaded.operations.indexOf(methods(loaded, 'SetMaster')[0]));
  assert.deepEqual(methods(loaded, 'SetMaster')[0].args, ['shadow_container']);
  assert.deepEqual(methods(burning, 'Extinguish')[0].args, []);
  assert.deepEqual(
    master.skins.map(skin => skin.operations[0].args),
    [
      ['magician_chest_shadow', 'magician_chest'],
      ['magician_chest_shadow', 'magician_chest'],
    ],
  );
});

test(
  'records the Wilson chair action, occupancy, and standing up through the original Lua graph',
  { skip: !sourceRoot },
  async () => {
    const { profile } = wilsonPrefab;
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'wilson', {
      ...profile,
      scenarios: profile.scenarios.filter(({ replay }) => replay?.animationBanks),
      replayAnimationSeconds: profile.replayAnimationSeconds(),
    });
    const replay = name => snapshot.recordings.find(({ scenario }) => scenario.name === name).replay;
    const named = (operations, kind, name) => operations.find(op => op.kind === kind && op.name === name);
    const states = operations => operations.filter(op => op.kind === 'transition').map(op => [op.tick, op.name]);
    const queue = operations => operations.filter(op => op.name === 'PushAnimation').map(op => op.args);
    const action = operations => operations.find(op => op.function?.file === 'actions.lua');
    const occupancyEvents = operations =>
      operations
        .filter(op => op.target === 'target' && ['becomesittable', 'becomeunsittable'].includes(op.name))
        .map(op => [op.tick, op.name, ...op.args]);

    const { operations } = replay('replay-chair');
    assert.deepEqual(states(operations), [
      [0, 'init'],
      [0, 'idle'],
      [1, 'start_sitting'],
      [11, 'sit_jumpon'],
      [25, 'sitting'],
      [26, 'stop_sitting'],
      [36, 'sit_jumpoff'],
      [50, 'stop_sitting_pst'],
      [54, 'idle'],
    ]);
    const intent = named(operations, 'actionIntent', 'ACTIONS.SITON');
    const start = named(operations, 'transition', 'start_sitting');
    const commit = named(operations, 'actionCommit', 'ACTIONS.SITON');
    const run = action(operations);
    assert.deepEqual(
      [intent.args, commit.args, run.function.startLine, run.returns],
      [[{ target: 'chair' }], ['chair'], 6017, [true]],
    );
    const occupy = named(operations, 'functionCall', 'SetOccupier');
    assert.equal(occupy.source.file, 'actions.lua');
    assert.equal(occupy.function.file, 'components/sittable.lua');
    assert.deepEqual(occupy.args[1], { entity: 1, kind: 'reference', target: 'inst' });
    const order = [intent, start, commit, run, occupy].map(op => operations.indexOf(op));
    assert.ok(order.every((index, i) => index >= 0 && (!i || index > order[i - 1])));
    assert.deepEqual(occupancyEvents(operations), [
      [0, 'becomesittable', 'chair'],
      [1, 'becomeunsittable', 'chair'],
      [50, 'becomesittable', 'chair'],
    ]);
    assert.deepEqual(queue(operations), [['sit2_loop'], ['idle_loop']]);
    assert.deepEqual(
      operations.filter(op => op.name === 'SetBankAndPlayAnimation').map(op => op.args),
      [
        ['wilson_sit', 'sit_jump'],
        ['wilson_sit', 'sit_loop_pre'],
        ['wilson_sit', 'sit_off'],
        ['wilson', 'sit_jump_off'],
        ['wilson', 'sit_off_pst'],
      ],
    );
    assert.deepEqual(named(operations, 'call', 'Teleport').args, [1, 0, 0]);
    assert.deepEqual(
      operations.filter(op => op.name === 'SetMotorVel').map(op => op.args[0]),
      [30 / 13, ((0.5 + 0.875) * 30) / 13],
    );
    assert.deepEqual(
      operations.filter(op => op.kind === 'timeline').map(op => [op.tick, op.name, op.args[0].frame]),
      [
        [23, 'sit_jumpon', 11],
        [48, 'sit_jumpoff', 11],
        [54, 'stop_sitting_pst', 3],
      ],
    );

    const { operations: occupied } = replay('replay-chair-occupied');
    assert.deepEqual(action(occupied).returns, []);
    assert.ok(named(occupied, 'event', 'actionfailed'));
    assert.deepEqual(named(occupied, 'call', 'Say').args, ['ACTIONFAIL.SITON']);
    assert.deepEqual(states(occupied).slice(2), [
      [1, 'start_sitting'],
      [11, 'sit_jumpon'],
      [11, 'idle'],
    ]);
    assert.deepEqual(occupancyEvents(occupied), [
      [0, 'becomesittable', 'chair'],
      [0, 'becomeunsittable', 'chair'],
    ]);

    const ejected = replay('replay-chair-ejected');
    assert.ok(
      ejected.coverage.some(
        ({ file, enteredFunctions }) => file === 'components/sittable.lua' && enteredFunctions.includes(54),
      ),
    );
    assert.deepEqual(states(ejected.operations).slice(4), [
      [25, 'sitting'],
      [25, 'sit_jumpoff'],
      [39, 'stop_sitting_pst'],
      [43, 'idle'],
    ]);
    assert.deepEqual(occupancyEvents(ejected.operations).slice(2), [
      [25, 'becomeunsittable', 'chair'],
      [39, 'becomesittable', 'chair'],
    ]);

    const { operations: rocking } = replay('replay-rocking-chair');
    assert.deepEqual(named(rocking, 'functionCall', 'GetRockingChairStateAnim').returns, ['rocking']);
    assert.deepEqual(queue(rocking), [['rocking_pre'], ['rocking_loop'], ['idle_loop']]);
    assert.equal(named(rocking, 'event', 'ms_sync_chair_rocking').tick, 25);
    assert.ok(rocking.some(op => op.name === 'PlayAnimation' && op.args[0] === 'sit_pre_nofaced'));
    assert.deepEqual(named(rocking, 'call', 'SetBankAndPlayAnimation').args, ['wilson_sit_nofaced', 'sit_jump']);
  },
);

test('records SGtrap settling the original trap component and its engine returns', { skip: !sourceRoot }, async () => {
  const { profile } = trapPrefab;
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'trap', profile);
  const ops = name => snapshot.recordings.find(record => record.scenario.name === name).replay.operations;
  const named = (rows, kind, name) => rows.find(op => op.kind === kind && op.name === name);
  const states = rows => rows.filter(op => op.kind === 'transition').map(({ tick, name }) => [tick, name]);

  const awake = ops('awake-catch-and-harvest');
  assert.deepEqual(states(awake), [
    [0, 'idle'],
    [1, 'idle'],
    [17, 'sprung'],
    [38, 'full'],
    [105, 'full'],
    [106, 'idle'],
  ]);
  assert.deepEqual(named(awake, 'call', 'IsAwake').returns, [true]);
  const asleep = ops('asleep-catch');
  assert.deepEqual(states(asleep), [
    [0, 'idle'],
    [1, 'idle'],
    [17, 'full'],
  ]);
  assert.deepEqual(named(asleep, 'call', 'IsAwake').returns, [false]);

  const last = ops('last-use-still-delivers-loot');
  assert.deepEqual(states(last), [
    [0, 'idle'],
    [1, 'idle'],
    [17, 'sprung'],
    [38, 'full'],
  ]);
  const spring = named(last, 'functionCall', 'DoSpring');
  assert.equal(spring.function.file, 'components/trap.lua');
  assert.equal(spring.caller.file, 'stategraphs/SGtrap.lua');
  assert.equal(spring.tick, 38);
  assert.deepEqual(spring.returns, []);
  const wear = named(last, 'functionCall', 'Use');
  assert.equal(wear.args[1], 1);
  const indices = [
    named(last, 'event', 'harvesttrap'),
    wear,
    named(last, 'call', 'RemoveFromOwner'),
    named(last, 'call', 'SpawnPrefab'),
  ].map(op => last.indexOf(op));
  assert.ok(indices.every((index, i) => index >= 0 && (!i || index > indices[i - 1])));
  const loot = named(last, 'call', 'SpawnPrefab');
  assert.equal(loot.args[0], 'rabbit');
  assert.deepEqual(loot.returns, [loot.args[1]]);
  assert.ok(snapshot.declarations.functions.some(fn => fn.scaffold === 'stategraphs/SGtrap.lua#sprung.onexit'));
});

test(
  'monkey runs the original frame-25 pickup with a live and an invalidated item',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile },
    } = await import('./monkey-config.mjs');
    const { recordings, declarations } = await recordPrefab(sourceRoot, profile.file, 'monkey', {
      ...profile,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
    });
    for (const file of ['behaviours/faceentity.lua', 'behaviours/follow.lua']) {
      assert.ok(declarations.functions.some(fn => fn.file === file && fn.name.endsWith(':Visit')));
    }
    for (const r of recordings.filter(r => ['cancel', 'action'].includes(r.scenario.name))) {
      const ops = r.replay.operations;
      const frame = ops.findIndex(o => o.kind === 'timeline' && o.args[0].frame === 25);
      const commit = ops.findIndex(o => o.kind === 'actionCommit');
      const result = ops.findIndex(o => o.kind === 'actionResult');
      assert.ok(frame >= 0 && commit > frame && result > commit);
      assert.equal(ops[result].tick, 28);
      assert.deepEqual(ops[result].args, [r.scenario.name === 'action']);
    }
  },
);

test(
  'pigman idle reuses the constructor clip and a werebeast callback changes graphs',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile, config },
    } = await import('./pigman-config.mjs');
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'pigman', {
      ...profile,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
    });
    const data = config(snapshot);
    assert.equal(data.builds.length, 2);
    const [, normal, , were] = snapshot.recordings;
    assert.ok(normal.replay.operations.some(o => o.kind === 'setTimeout' && o.name === 'idle'));
    assert.equal(
      normal.replay.operations.some(o => o.name === 'PlayAnimation'),
      false,
    );
    assert.ok(were.replay.operations.some(o => o.name === 'PlayAnimation' && o.args[0] === 'were_idle_loop'));
  },
);

test(
  'a burrowing carrat detaches its brain and reattaches the same module when dug up',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile },
    } = await import('./carrat-config.mjs');
    const { recordings, declarations } = await recordPrefab(sourceRoot, profile.file, 'carrat', {
      ...profile,
      scenarios: profile.scenarios.filter(s => ['master', 'burrow', 'eat', 'shock', 'walk'].includes(s.name)),
      replayAnimationSeconds: profile.replayAnimationSeconds(),
    });
    assert.deepEqual(declarations.brainConstants.RACE_WANDER_TIMES, {
      minwalktime: 0.5,
      randwalktime: 0.25,
      minwaittime: 0,
      randwaittime: 0,
    });
    for (const { replay } of recordings.slice(2)) {
      for (const op of replay.operations.filter(o => ['functionCall', 'call'].includes(o.kind))) {
        assert.ok(Array.isArray(op.returns), op.name);
      }
    }
    const fx = recordings.find(r => r.scenario.name === 'shock').replay.operations.find(o => o.name === 'SpawnPrefab');
    assert.deepEqual(fx.returns, [fx.args[1]]);
    const ops = recordings[1].operations;
    assert.deepEqual(
      ops.filter(o => o.name === 'SetBrain').map(o => o.args[0]),
      ['brains/carratbrain.lua', { kind: 'nil' }, 'brains/carratbrain.lua'],
    );
    assert.deepEqual(
      ops.filter(o => o.name === 'OnSave' && o.kind === 'return').map(o => o.args[0].is_burrowed),
      [true, false],
    );
  },
);

test(
  'a spider cowers in light, rejects no ally of a player and eats food older than its eat delay',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile },
    } = await import('./spider-config.mjs');
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'spider', {
      ...profile,
      scenarios: profile.scenarios.filter(s => ['replay-cower', 'replay-attack', 'replay-eat-food'].includes(s.name)),
    });
    const ops = name => recordings.find(r => r.scenario.name === name).replay.operations;
    const light = ops('replay-cower').find(o => o.name === 'IsLightGreaterThan');
    assert.deepEqual(light.args.slice(-2), [1, true]);
    // combat_replica.lua CanBeAlly: a player that is not the spider's leader, follower or fellow follower.
    const ally = ops('replay-attack').find(o => o.kind === 'call' && o.name === 'IsAlly');
    assert.deepEqual(ally.args.slice(-2), ['player', false]);
    assert.ok(ops('replay-attack').some(o => o.name === 'SetTarget'));
    assert.ok(ops('replay-eat-food').some(o => o.kind === 'actionCommit' && o.args[0] === 'meat'));
  },
);

test(
  'a spider warrior leaps beyond its melee range and teaches its leader the warrior mutator',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile },
    } = await import('./spider-warrior-config.mjs');
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'spider_warrior', {
      ...profile,
      scenarios: profile.scenarios.filter(s => ['replay-leap', 'replay-leash'].includes(s.name)),
    });
    const ops = name => recordings.find(r => r.scenario.name === name).replay.operations;
    const physics = ops('replay-leap')
      .filter(o => o.target === 'Physics' && o.name.endsWith('MotorVelOverride'))
      .map(o => [o.tick, o.name, ...o.args]);
    assert.deepEqual(physics.slice(0, 2), [
      [87, 'SetMotorVelOverride', 20, 0, 0],
      [100, 'ClearMotorVelOverride'],
    ]);
    const unlock = ops('replay-leash').find(o => o.name === 'UnlockRecipe');
    assert.deepEqual([unlock.target, ...unlock.args], ['target.webber.builder', 'mutator_warrior']);
  },
);

test(
  'a spider healer heals the spiders around it, itself included, but skips the targets of itself and its leader',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile },
    } = await import('./spider-healer-config.mjs');
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'spider_healer', {
      ...profile,
      scenarios: profile.scenarios.filter(s => ['replay-heal-leader'].includes(s.name)),
    });
    const ops = recordings[0].replay.operations;
    const heals = ops.filter(o => o.kind === 'call' && o.name === 'DoDelta').map(o => [o.tick, o.target, o.args[0]]);
    assert.deepEqual(heals, [
      [32, 'components.health', 150],
      [32, 'target.ally.health', 150],
      [32, 'target.webber.health', 8],
    ]);
    const query = ops.find(o => o.name === 'FindEntities' && o.args[0].radius === 8);
    assert.deepEqual(query.args[0].matches, ['self', 'rival', 'ally', 'webber', 'rival2']);
    const targetIs = ops.filter(o => o.kind === 'functionCall' && o.name === 'TargetIs').map(o => o.returns[0]);
    assert.deepEqual(targetIs, [false, false, false, true]);
  },
);

test(
  'a spider spitter equips its weapon to spit, starting no cooldown, and an acid-infused one keeps its distance',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile },
    } = await import('./spider-spitter-config.mjs');
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'spider_spitter', {
      ...profile,
      scenarios: profile.scenarios.filter(s => ['master', 'replay-spit', 'replay-acid-face'].includes(s.name)),
    });
    const recording = name => recordings.find(r => r.scenario.name === name);
    const weapon = recording('master')
      .operations.filter(o => o.target === 'components.weapon' && o.name === 'SetProjectile')
      .map(o => o.args[0]);
    assert.deepEqual(weapon, ['spider_web_spit', 'spider_web_spit_acidinfused', 'spider_web_spit']);
    const spit = recording('replay-spit')
      .replay.operations.filter(o => o.entity === 1 && /^(Equip|Unequip|DoAttack|StartAttack)$/.test(o.name))
      .map(o => [o.tick, o.name]);
    assert.deepEqual(spit, [
      [107, 'Equip'],
      [128, 'DoAttack'],
      [133, 'Unequip'],
    ]);
    const face = recording('replay-acid-face').replay.operations.filter(
      o => o.kind === 'visit' && o.name === 'FaceEntity' && o.args[0].after !== o.args[0].before,
    );
    assert.ok(face.some(o => o.args[0].after === 'RUNNING' && o.args[0].target === 'player'));
    assert.ok(face.some(o => o.args[0].before === 'RUNNING' && o.args[0].after === 'FAILED' && o.tick === 93));
  },
);

test(
  'runs updatelooper functions and the tasks of spawned entities in update order (replay.looper)',
  { skip: !sourceRoot },
  async () => {
    const { profile } = bishopPrefab;
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'bishop', {
      ...profile,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
      scenarios: profile.scenarios.filter(({ name }) => name === 'replay-chase'),
    });
    const { operations } = snapshot.recordings[0].replay;
    const calls = name => operations.filter(op => op.kind === 'functionCall' && op.function.name === name);
    const fx = operations.find(op => op.name === 'SpawnPrefab' && op.args[0] === 'bishop_charge2_fx');
    // SetupCaster runs OnUpdate at once with dt 0; the component loop runs it from the next tick on.
    assert.deepEqual(
      calls('OnUpdate')
        .map(op => op.tick - fx.tick)
        .slice(0, 3),
      [0, 1, 2],
    );
    assert.equal(calls('OnUpdate')[0].args[1], 0);
    // The PostUpdate draws the beam in the tick that starts it, after the graph.
    const [post] = calls('UpdateShotFx');
    assert.equal(post.tick, fx.tick);
    assert.ok(operations.indexOf(post) > operations.indexOf(calls('StartShotFx')[0]));
    // DisableHits after 18 frames, Remove after 27: the scheduler runs the spawned entity's tasks.
    assert.equal(calls('DisableHits')[0].tick - fx.tick, 18);
    const removed = operations.find(op => op.entity === fx.args[1].entity && op.name === 'Remove');
    assert.equal(removed.tick - fx.tick, 27);
    // Positions and frames are each entity's own.
    const segments = operations.filter(op => op.name === 'SetBank' && op.args[0] === 'bishop_attack');
    assert.equal(segments.length, 6);
    assert.equal(
      calls('GetSavedRnd').every(op => typeof op.returns[0] === 'number'),
      true,
    );
  },
);

test(
  'a moon spider spikes around the position its spike_attack kept, with the bounded draws traced',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile },
    } = await import('./spider-moon-config.mjs');
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'spider_moon', {
      ...profile,
      scenarios: profile.scenarios.filter(s => s.name === 'replay-spike-target-removed'),
    });
    const ops = recordings[0].replay.operations;
    const draws = ops.filter(o => o.name === 'math.random').map(o => [...o.args, o.returns[0]]);
    assert.deepEqual(draws, [
      [1, 5, 4],
      [1, 4, 2],
      [1, 3, 2],
      [1, 2, 2],
      [2, 4, 4],
    ]);
    const call = ops.find(o => o.kind === 'functionCall' && o.function?.name === 'DoSpikeAttack');
    assert.deepEqual([call.tick, call.args[1]], [15, { kind: 'Vector3', x: 5, y: 0, z: 0 }]);
    const spikes = ops.filter(o => o.name === 'SpawnPrefab').map(o => o.args[1].entity);
    assert.equal(spikes.length, 4);
    // spawnStubMethods and spawnStubAnimState: each spike records SetOwner(spider) and its spike symbol.
    assert.deepEqual(
      spikes.map(id => ops.find(o => o.entity === id && o.name === 'SetOwner').args[0].entity),
      [1, 1, 1, 1],
    );
    assert.deepEqual(
      spikes.map(id => ops.find(o => o.entity === id && o.name === 'OverrideSymbol')?.args[2]),
      ['spike03', 'spike05', 'spike02', 'spike04'],
    );
  },
);

test(
  'a step’s random answers math.random() alone, and a list draw stays a whole index',
  { skip: !sourceRoot },
  async () => {
    const { profile } = firehoundPrefab;
    const scenarios = profile.scenarios.filter(({ name }) => name === 'master');
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'firehound', { ...profile, scenarios });
    const spawned = recordings[0].operations.filter(op => op.name === 'SpawnPrefab').map(op => op.args[0]);
    // hound.lua 593: one haunt fails its chance at .9, and the next at .1 puffs and draws one of the two prefabs.
    assert.equal(spawned.filter(prefab => prefab === 'small_puff').length, 1);
    assert.equal(spawned.filter(prefab => ['hound', 'icehound'].includes(prefab)).length, 1);
  },
);

test(
  'answers a mother’s grouptargeter from its source and reaches her player targets’ death (replay grouptargeter, targetEvent, oldTarget)',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile },
    } = await import('./lavae-config.mjs');
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'lavae', {
      ...profile,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
      scenarios: profile.scenarios.filter(({ name }) => ['replay-target-death', 'replay-collide'].includes(name)),
    });
    const [death, collide] = recordings.map(recording => recording.replay.operations);
    const targets = death.filter(op => op.name === 'SetTarget').map(op => op.args[0]);
    // oldTarget: the listener on the old target goes with it, so only the current player target's death counts.
    assert.deepEqual(targets, ['player', 'player2', 'pig', 'player']);
    // Two equal weights and math.random() .8: the second one, walked in the order of their ids.
    const picks = death.filter(op => op.kind === 'functionCall' && op.name === 'SelectTarget');
    assert.ok(picks.length > 0 && picks.every(op => op.returns[0].id === 'player2' || op.returns[0] === 'player2'));
    // A burnable without fuel is ignited; the fuelled, the unburnable and the removed one are not.
    assert.deepEqual(
      collide.filter(op => op.name === 'Ignite').map(op => op.target),
      ['target.tree.burnable'],
    );
  },
);

test(
  'runs a boss’s encounter: prepared lavae in order, players and a vector argument (replay encounter)',
  { skip: !sourceRoot },
  async () => {
    const {
      default: { profile },
    } = await import('./dragonfly-config.mjs');
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'dragonfly', {
      ...profile,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
      scenarios: profile.scenarios.filter(({ name }) => ['replay-lavae', 'replay-reset'].includes(name)),
    });
    const [lavae, reset] = recordings.map(recording => recording.replay.operations);
    // floor(Lerp(4, 10, 1 / 6)): five lavae, each locked on the one player.
    assert.deepEqual(
      lavae.filter(op => op.name === 'LockTargetFn' && op.kind === 'call').map(op => op.target),
      ['lavae1', 'lavae2', 'lavae3', 'lavae4', 'lavae5'].map(id => `target.${id}`),
    );
    assert.equal(reset.filter(op => op.name === 'GoHome').length, 1);
    // Tables keyed by entity (rampingspawner.spawns, ents_hit) leave no address in the recording.
    assert.doesNotMatch(JSON.stringify(recordings), /table: 0x/);
  },
);

test(
  'werebeast attaches the other graph and brain, and the moonpig keeps the name of what transformed',
  { skip: !sourceRoot },
  async () => {
    const record = async (prefab, name) => {
      const {
        default: { profile },
      } = await import(`./${prefab}-config.mjs`);
      const { recordings } = await recordPrefab(sourceRoot, profile.file, prefab, {
        ...profile,
        scenarios: profile.scenarios.filter(scenario => scenario.name === name),
        replayAnimationSeconds: profile.replayAnimationSeconds(),
      });
      return recordings[0].replay.operations;
    };
    const [cycle, aggressive, transformed] = await Promise.all([
      record('pigman', 'replay-cycle'),
      record('pigman', 'replay-aggressive'),
      record('moonpig', 'replay-moontransformed'),
    ]);
    const calls = (operations, name) => operations.filter(op => op.name === name).map(op => op.args[0]);
    // switchGraph: SetWerePig, then SetNormalPig, each with its own graph traced.
    assert.deepEqual(calls(cycle, 'SetStateGraph'), ['SGwerepig', 'SGpig']);
    assert.deepEqual(calls(cycle, 'SetBrain'), ['brains/werepigbrain.lua', 'brains/pigbrain.lua']);
    assert.deepEqual(
      cycle.filter(op => op.kind === 'transition' && /transform|howl/.test(op.name)).map(op => op.name),
      ['transformWere', 'howl', 'transformNormal'],
    );
    // combat.target 'self': the food search gives up while the player is after the werepig.
    assert.ok(calls(aggressive, 'TargetIsAggressive').length > 0);
    assert.ok(!aggressive.some(op => op.kind === 'actionIntent'));
    // named: OnMoonTransformed reads the name and takes the inventory over.
    assert.equal(calls(transformed, 'SetName')[0], 'Porkchop');
    assert.ok(transformed.some(op => op.target === 'target.old.inventory' && op.name === 'TransferInventory'));
  },
);
