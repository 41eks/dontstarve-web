import assert from 'node:assert/strict';
import test from 'node:test';

import { emitGraphFunctionScaffold, emitStateScaffold } from './state-scaffold.mjs';

const source = [
  'local function PlayFootstep(inst) end',
  'local states =',
  '{',
  '    State{',
  '        name = "premoving",',
  '        tags = { "moving", "canrotate" },',
  '        onenter = function(inst, data)',
  '            inst.components.locomotor:WalkForward()',
  '            if inst.sg:HasStateTag("busy") then',
  '                inst.sg:GoToState("idle")',
  '            end',
  '        end,',
  '        timeline =',
  '        {',
  '            TimeEvent(3*FRAMES, function(inst) inst.SoundEmitter:PlaySound("walk") end),',
  '            FrameEvent(5, PlayFootstep),',
  '            SoundFrameEvent(7, "step"),',
  '        },',
  '        onexit = function(inst) inst.a = 1 end,',
  '        events =',
  '        {',
  '            EventHandler("animover", function(inst, data)',
  '                inst.sg:GoToState("moving")',
  '            end),',
  '            CommonHandlers.OnNoSleepAnimOver("idle"),',
  '        },',
  '        onexit = function(inst) inst.b = 2 end,',
  '        server_states = { "moving" },',
  '    },',
  '}',
].join('\n');

test('scaffolds a State table as one TS State with its callbacks taking the entity', () => {
  const output = emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:premoving');

  assert.match(
    output,
    /import \{ EventHandler, FRAMES, State, TimeEvent, type StateEvent, type TimelineEvent \} from '\.\/stategraph';/,
  );
  assert.match(output, /type StateName = "premoving" \| "idle" \| "moving";/);
  assert.match(
    output,
    /export const premoving_state = State<Inst, StateName>\(\{\nname: "premoving",\ntags: \["moving","canrotate"\],/,
  );
  // The entity parameter is inst and its .sg is the graph.
  assert.match(output, /onenter: \(inst, data\) => \{\nvoid \[data\];/);
  assert.match(output, /\ninst\.components\.locomotor!\.WalkForward\(\);\n/);
  assert.match(output, /\/\/ Lua 9: inst\.sg:HasStateTag\("busy"\)\ninst\.sg\.hasStateTag\("busy"\)\n/);
  assert.match(output, /\/\/ Lua 10: inst\.sg:GoToState\("idle"\)\ninst\.sg\.goToState\("idle"\);/);
});

test('keeps the entity and its graph distinct in executable state drafts', () => {
  const result = emitStateScaffold(
    `local states = { State {
      name = "walk_stop",
      onenter = function(inst)
        inst.components.locomotor:StopMoving()
        inst.AnimState:PlayAnimation("walk_pst")
      end,
      events = { EventHandler("animover", function(inst)
        inst.sg:GoToState("idle")
      end) },
    } }`,
    'stategraphs/SGexample.lua',
    'State:walk_stop',
    [],
    { stateDrafts: true },
  );
  assert.match(result, /onenter: inst =>/);
  assert.match(result, /inst\.components\.locomotor!\.StopMoving\(\);/);
  assert.match(result, /inst\.AnimState\.PlayAnimation\("walk_pst"\);/);
  assert.match(result, /inst\.sg\.goToState\("idle"\);/);
  assert.doesNotMatch(result, /sg\.context|void \[inst\]|TODO</);
});

test('a nested callback using its own inst does not mark the outer parameter as used', () => {
  const result = emitStateScaffold(
    `local idle = State { name = "idle", timeline = {
      FrameEvent(80, function(inst)
        inst.components.fader:Fade(1, 0, 1, function(inst)
          inst.AnimState:SetAddColour(0, 0, 0, 0)
        end)
      end)
    } }`,
    'stategraphs/SGexample.lua',
    'State:idle',
    [],
    { stateDrafts: true },
  );
  assert.match(result, /TimeEvent\(80 \* FRAMES, inst => \{\nvoid \[inst\];/);
  assert.match(result, /const callback_L3C\d+ = .*\(inst: /);
});

test('writes timeline times and event names, holing only what the scaffold cannot write', () => {
  const output = emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:@4');

  assert.match(
    output,
    /TimeEvent\(\(3 \* FRAMES\), inst => \{\n\/\/ Lua 15: inst\.SoundEmitter:PlaySound\("walk"\)\n\/\/ JS draft: inst\.SoundEmitter!\.PlaySound\("walk"\);/,
  );
  // A callback passed by name becomes an arrow that calls it with the entity; FrameEvent(n) is n * FRAMES.
  assert.match(
    output,
    /TimeEvent\(5 \* FRAMES, inst => \{\nvoid \[inst\];\n\/\/ Lua 16: PlayFootstep, which its own selector scaffolds\n\/\/ JS draft: PlayFootstep\(inst\);\nTODO<void>\(16\);\n\}\),/,
  );
  assert.match(
    output,
    /\/\/ JS draft: TimeEvent\(7 \* FRAMES, inst => inst\.SoundEmitter!\.PlaySound\("step"\)\)\nTODO<TimelineEvent<Inst, StateName>>\(17\),/,
  );
  assert.match(
    output,
    /EventHandler\("animover", \(inst, data\) => \{\nvoid \[data\];\n\/\/ Lua 23: inst\.sg:GoToState\("moving"\)\ninst\.sg\.goToState\("moving"\);/,
  );
  // A CommonHandlers entry names the selector of its builder and drafts the call.
  assert.match(
    output,
    /\/\/ Lua 25: CommonHandlers\.OnNoSleepAnimOver\("idle"\),?\n\/\/ CommonHandlers\.OnNoSleepAnimOver: scaffold it with 'stategraphs\/commonstates\.lua#CommonHandlers\.OnNoSleepAnimOver'\.\n\/\/ JS draft: CommonHandlers\.OnNoSleepAnimOver\("idle"\)\nTODO<StateEvent<Inst, StateName>>\(25\),/,
  );
});

const commonstates = [
  'local function onfreeze(inst) end',
  'CommonHandlers = {}',
  'CommonHandlers.OnFreeze = function()',
  '    return EventHandler("freeze", onfreeze)',
  'end',
  'CommonHandlers.OnNoSleepAnimOver = function(nextstate)',
  '    return EventHandler("animover", function(inst)',
  '        if inst.sg.mem.sleeping then',
  '            inst.sg:GoToState("sleep")',
  '        else',
  '            nextstate(inst)',
  '        end',
  '    end)',
  'end',
  'CommonHandlers.OnNoSleepTimeEvent = function(t, fn)',
  '    return TimeEvent(t, function(inst) fn(inst) end)',
  'end',
].join('\n');

test('writes a CommonHandlers builder that returns an EventHandler or TimeEvent as the TS call', () => {
  const animover = emitGraphFunctionScaffold(
    commonstates,
    'stategraphs/commonstates.lua',
    'CommonHandlers.OnNoSleepAnimOver',
  );
  assert.match(animover, /import \{ EventHandler \} from '\.\/stategraph';/);
  assert.match(
    animover,
    /\/\/ Lua 7-13: return EventHandler\("animover", function\(inst\)\nreturn EventHandler<Inst, StateName>\("animover", inst => \{/,
  );
  assert.match(animover, /\/\/ JS draft: inst.sg\.mem\.sleeping\nTODO<boolean>\(8\)/);
  assert.match(animover, /\/\/ Lua 9: inst\.sg:GoToState\("sleep"\)\ninst\.sg\.goToState\("sleep"\);/);
  // The builder's own parameter stays a closure.
  assert.match(animover, /\/\/ JS draft: nextstate\(inst\);\nTODO<void>\(11\);\n\}\n\}\);/);

  const freeze = emitGraphFunctionScaffold(commonstates, 'stategraphs/commonstates.lua', 'CommonHandlers.OnFreeze');
  assert.match(
    freeze,
    /return EventHandler<Inst, StateName>\("freeze", \(inst, data\) => \{\nvoid \[inst, data\];\n\/\/ Lua 4: onfreeze, which its own selector scaffolds\n\/\/ JS draft: onfreeze\(inst, data\);\nTODO<void>\(4\);\n\}\);/,
  );

  // A time that is a parameter stays a TODO.
  const time = emitGraphFunctionScaffold(
    commonstates,
    'stategraphs/commonstates.lua',
    'CommonHandlers.OnNoSleepTimeEvent',
  );
  assert.match(time, /import \{ TimeEvent \} from '\.\/stategraph';/);
  assert.match(time, /return TimeEvent<Inst, StateName>\(TODO<number>\(16\), inst => \{/);
});

test('keeps the last of a repeated key and notes fields StateDefinition does not have', () => {
  const output = emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:premoving');

  assert.match(
    output,
    /\/\/ Lua 19: replaced by the onexit at Lua 27\.\n\/\/   onexit = function\(inst\) inst\.a = 1 end/,
  );
  assert.match(output, /onexit: inst => \{\nvoid \[inst\];\n\/\/ Lua 27: inst\.b = 2/);
  assert.match(output, /\/\/ Lua 28: server_states has no StateDefinition field\./);
  assert.throws(
    () => emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:missing'),
    /No State table stategraphs\/SGexample\.lua#State:missing\. States written as tables: premoving\./,
  );
});
