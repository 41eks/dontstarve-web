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
  assert.match(output, /\nsg\.context\.components\.locomotor!\.WalkForward\(\);\n/);
  assert.match(output, /\/\/ Lua 9: inst\.sg:HasStateTag\("busy"\)\nsg\.hasStateTag\("busy"\)\n/);
  assert.match(output, /\/\/ Lua 10: inst\.sg:GoToState\("idle"\)\nsg\.goToState\("idle"\);/);
});

test('writes timeline times and event names, holing only what the scaffold cannot write', () => {
  const output = emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:@4');

  assert.match(
    output,
    /TimeEvent\(\(3 \* FRAMES\), sg => \{\nvoid \[sg\];\n\/\/ Lua 15: inst\.SoundEmitter:PlaySound\("walk"\)\n\/\/ JS draft: sg\.context\.SoundEmitter!\.PlaySound\("walk"\);/,
  );
  // A callback passed by name becomes an arrow that calls it with the entity; FrameEvent(n) is n * FRAMES.
  assert.match(
    output,
    /TimeEvent\(5 \* FRAMES, sg => \{\nvoid \[sg\];\n\/\/ Lua 16: PlayFootstep, which its own selector scaffolds\n\/\/ JS draft: PlayFootstep\(sg\.context\);\nTODO<void>\(16\);\n\}\),/,
  );
  assert.match(
    output,
    /\/\/ JS draft: TimeEvent\(7 \* FRAMES, sg => sg\.context\.SoundEmitter!\.PlaySound\("step"\)\)\nTODO<TimelineEvent<Context, StateName>>\(17\),/,
  );
  assert.match(
    output,
    /EventHandler\("animover", \(sg, data\) => \{\nvoid \[sg, data\];\n\/\/ Lua 23: inst\.sg:GoToState\("moving"\)\nsg\.goToState\("moving"\);/,
  );
  // A CommonHandlers entry names the selector of its builder and drafts the call.
  assert.match(
    output,
    /\/\/ Lua 25: CommonHandlers\.OnNoSleepAnimOver\("idle"\),?\n\/\/ CommonHandlers\.OnNoSleepAnimOver: scaffold it with 'stategraphs\/commonstates\.lua#CommonHandlers\.OnNoSleepAnimOver'\.\n\/\/ JS draft: CommonHandlers\.OnNoSleepAnimOver\("idle"\)\nTODO<StateEvent<Context, StateName>>\(25\),/,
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
    /\/\/ Lua 7-13: return EventHandler\("animover", function\(inst\)\nreturn EventHandler<Context, StateName>\("animover", sg => \{\nvoid \[sg\];/,
  );
  assert.match(animover, /\/\/ JS draft: sg\.mem\.sleeping\nTODO<boolean>\(8\)/);
  assert.match(animover, /\/\/ Lua 9: inst\.sg:GoToState\("sleep"\)\nsg\.goToState\("sleep"\);/);
  // The builder's own parameter stays a closure.
  assert.match(animover, /\/\/ JS draft: nextstate\(sg\.context\);\nTODO<void>\(11\);\n\}\n\}\);/);

  const freeze = emitGraphFunctionScaffold(commonstates, 'stategraphs/commonstates.lua', 'CommonHandlers.OnFreeze');
  assert.match(
    freeze,
    /return EventHandler<Context, StateName>\("freeze", \(sg, data\) => \{\nvoid \[sg, data\];\n\/\/ Lua 4: onfreeze, which its own selector scaffolds\n\/\/ JS draft: onfreeze\(sg\.context, data\);\nTODO<void>\(4\);\n\}\);/,
  );

  // A time that is a parameter stays a TODO.
  const time = emitGraphFunctionScaffold(
    commonstates,
    'stategraphs/commonstates.lua',
    'CommonHandlers.OnNoSleepTimeEvent',
  );
  assert.match(time, /import \{ TimeEvent \} from '\.\/stategraph';/);
  assert.match(time, /return TimeEvent<Context, StateName>\(TODO<number>\(16\), sg => \{/);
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
