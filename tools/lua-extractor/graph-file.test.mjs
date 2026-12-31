import assert from 'node:assert/strict';
import test from 'node:test';

import { emitGraphFileScaffold, isGraphScaffold } from './graph-file.mjs';

const emit = (...lines) => emitGraphFileScaffold(lines.join('\n'), 'stategraphs/SGexample.lua');
const includes = (output, codes) => codes.forEach(code => assert.ok(output.includes(code), `${code}\n---\n${output}`));

test('selects whole SG files only', () => {
  assert.ok(isGraphScaffold('stategraphs/SGpig.lua'));
  assert.ok(!isGraphScaffold('stategraphs/SGpig.lua#State:idle'));
  assert.ok(!isGraphScaffold('prefabs/pigman.lua'));
});

test('writes the tables of a graph and builds it', () => {
  const output = emit(
    'local actionhandlers = {',
    '  ActionHandler(ACTIONS.EAT, "eat"),',
    '  ActionHandler(ACTIONS.CHOP, function(inst) if inst:HasTag("busy") then return "chop" end end),',
    '}',
    'local events = { EventHandler("wake", function(inst) inst.sg:GoToState("idle") end) }',
    'local states = { State{ name = "idle", tags = { "idle" } } }',
    'return StateGraph("my pig", states, events, "idle", actionhandlers)',
  );
  includes(output, [
    'export const actionhandlers: StateActionHandler<Inst, StateName>[] = [',
    'ActionHandler<Inst, StateName>("EAT", "eat")',
    'ActionHandler<Inst, StateName>("CHOP", inst => {',
    'nil.\nreturn undefined;',
    'export const events: StateEvent<Inst, StateName>[] = [',
    'EventHandler<Inst, StateName>("wake", inst => {',
    'State<Inst, StateName>({',
    'export type StateName = "idle" | "eat" | "chop";',
    'export function MyPigStateGraph(inst: Inst): StateGraphInstance<Inst, StateName>',
    'new StateGraphInstance<Inst, StateName>(inst, states, actionhandlers);',
    'sg.listenForEvent(event.name, event.fn);',
    'sg.goToState("idle");',
  ]);
  assert.doesNotMatch(output, /\bTODO<\w/);
  // Game time is the global scheduler: the graph takes no clock.
  assert.doesNotMatch(output, /GameTimeScheduler|scheduler/);
});

test('calls the functions of the file that a graph names as callbacks', () => {
  const output = emit(
    'local function go_to_idle(inst) inst.sg:GoToState("idle") end',
    'local function shared(inst) inst:Hide() end',
    'local function other(inst, target) shared(target) end',
    'local states = { State{ name = "idle",',
    '  onenter = shared,',
    '  events = { EventHandler("animover", go_to_idle) },',
    '  timeline = { TimeEvent(2 * FRAMES, PlayFootstep) },',
    '} }',
    'return StateGraph("a", states, {}, "idle")',
  );
  includes(output, [
    'export function go_to_idle(inst: Inst): void',
    'inst.sg.goToState("idle");',
    'EventHandler<Inst, StateName>("animover", inst => go_to_idle(inst))',
    'inst => PlayFootstep(inst)',
  ]);
  // Another entity is passed to it as well, which need not have this graph.
  assert.doesNotMatch(output, /function shared\(inst: Inst\)/);
  assert.doesNotMatch(output, /for \(const event of/);
});

test('calls the ported CommonStates and CommonHandlers builders and names the others', () => {
  const output = emit(
    'local events = { CommonHandlers.OnSleep(), CommonHandlers.OnAttacked(nil, 3), CommonHandlers.OnIpecacPoop() }',
    'local states = {}',
    'CommonStates.AddFrozenStates(states)',
    'CommonStates.AddSimpleActionState(states, "pickup", "pig_pickup", 10 * FRAMES, { "busy" })',
    'CommonStates.AddWalkStates(states, { walktimeline = { TimeEvent(0, PlayFootstep) } }, nil, true)',
    'CommonStates.AddHopStates(states, true)',
    'return StateGraph("a", states, events, "pickup")',
  );
  includes(output, [
    'CommonHandlers.OnSleep<Inst, StateName, DefaultStateGraphSpec>()',
    'CommonHandlers.OnAttacked<Inst, StateName, DefaultStateGraphSpec>(undefined, 3)',
    "'stategraphs/commonstates.lua#CommonHandlers.OnIpecacPoop'",
    'CommonStates.AddFrozenStates<Inst, StateName, DefaultStateGraphSpec>(states);',
    'CommonStates.AddSimpleActionState<Inst, StateName, DefaultStateGraphSpec>(states, "pickup", "pig_pickup",',
    'walktimeline: [',
    'CommonStates.AddHopStates has no TS port',
    "import { CommonHandlers, CommonStates, type CommonStatesInst } from './commonstates';",
  ]);
});

test('a named handler takes the data of its event', () => {
  const output = emit(
    'local function onattack(inst, data) inst.sg:GoToState("idle") end',
    'local events = { EventHandler("doattack", onattack) }',
    'return StateGraph("pig", {}, events, "idle")',
  );
  includes(output, [
    `export function onattack(inst: Inst, data: EventData<'doattack'>): void {`,
    'EventHandler<Inst, StateName, "doattack">("doattack", (inst, data) => onattack(inst, data))',
  ]);
});
