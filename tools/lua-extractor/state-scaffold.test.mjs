import assert from 'node:assert/strict';
import test from 'node:test';

import { emitStateScaffold } from './state-scaffold.mjs';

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

test('scaffolds a State table as one TS State with its callbacks taking the graph', () => {
  const output = emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:premoving');

  assert.match(
    output,
    /import \{ EventHandler, FRAMES, State, TimeEvent, type StateEvent, type TimelineEvent \} from '\.\/stategraph';/,
  );
  assert.match(output, /type StateName = "premoving" \| "idle" \| "moving";/);
  assert.match(
    output,
    /export const premoving_state = State<Context, StateName>\(\{\nname: "premoving",\ntags: \["moving","canrotate"\],/,
  );
  // The entity parameter is sg.context and its .sg is the graph.
  assert.match(output, /onenter: \(sg, data\) => \{\nvoid \[sg, data\];/);
  assert.match(output, /\/\/ JS draft: sg\.context\.components\.locomotor\.WalkForward\(\);\nTODO<void>\(8\);/);
  assert.match(output, /\/\/ JS draft: sg\.hasStateTag\("busy"\)\nTODO<boolean>\(9\)/);
  assert.match(output, /\/\/ JS draft: sg\.goToState\("idle"\);\nTODO<void>\(10\);/);
});

test('writes timeline times and event names, holing only what the scaffold cannot write', () => {
  const output = emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:@4');

  assert.match(
    output,
    /TimeEvent\(\(3 \* FRAMES\), sg => \{\nvoid \[sg\];\n\/\/ Lua 15: inst\.SoundEmitter:PlaySound\("walk"\)\n\/\/ JS draft: sg\.context\.SoundEmitter\.PlaySound\("walk"\);/,
  );
  // A callback passed by name keeps its time; FrameEvent(n) is n * FRAMES.
  assert.match(
    output,
    /\/\/ PlayFootstep: scaffold it with its own selector[^\n]*\nTimeEvent\(5 \* FRAMES, TODO<TimelineEvent<Context, StateName>\['fn'\]>\(16\)\),/,
  );
  assert.match(
    output,
    /\/\/ JS draft: TimeEvent\(7 \* FRAMES, sg => sg\.context\.SoundEmitter\.PlaySound\("step"\)\),\nTODO<TimelineEvent<Context, StateName>>\(17\),/,
  );
  assert.match(
    output,
    /EventHandler\("animover", \(sg, data\) => \{\nvoid \[sg, data\];\n\/\/ Lua 23: inst\.sg:GoToState\("moving"\)\n\/\/ JS draft: sg\.goToState\("moving"\);/,
  );
  assert.match(
    output,
    /\/\/ Lua 25: CommonHandlers\.OnNoSleepAnimOver\("idle"\),?\nTODO<StateEvent<Context, StateName>>\(25\),/,
  );
});

test('keeps the last of a repeated key and notes fields StateDefinition does not have', () => {
  const output = emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:premoving');

  assert.match(
    output,
    /\/\/ Lua 19: replaced by the onexit at Lua 27\.\n\/\/   onexit = function\(inst\) inst\.a = 1 end/,
  );
  assert.match(output, /onexit: sg => \{\nvoid \[sg\];\n\/\/ Lua 27: inst\.b = 2/);
  assert.match(output, /\/\/ Lua 28: server_states has no StateDefinition field\./);
  assert.throws(
    () => emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:missing'),
    /No State table stategraphs\/SGexample\.lua#State:missing\. States written as tables: premoving\./,
  );
});
