import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readBrainDeclarations } from './brain-declarations.mjs';
import { emitSourceScaffold, parseSourceScaffold } from '../lua-extractor/stickhead-scaffold.mjs';

test('keeps BT child order and locates callback arguments through the brain module', () => {
  const entry = 'brains/examplebrain.lua';
  const behaviour = 'behaviours/standstill.lua';
  const sources = {
    [entry]: `
require "behaviours/standstill"
local function target(inst) return inst.target end
function ExampleBrain:OnStart()
    local root = PriorityNode({
        WhileNode(function() return self.inst.ready end, "Ready", Follow(self.inst, target)),
        StandStill(self.inst),
    }, 0.25)
    self.bt = BT(self.inst, root)
end
`,
    [behaviour]: 'function StandStill:Visit() self.status = SUCCESS end',
  };
  const result = readBrainDeclarations([entry], file => sources[file]);
  const [brain, standStill] = result.modules;
  const [tree] = brain.trees;
  assert.deepEqual(brain.dependencies, [behaviour]);
  assert.equal(standStill.callbacks[0].name, 'StandStill:Visit');
  assert.equal(tree.onStart.name, 'ExampleBrain:OnStart');
  assert.equal(tree.root.call, 'PriorityNode');
  const [children, period] = tree.root.arguments;
  assert.deepEqual(
    children.entries.map(({ value }) => value.call),
    ['WhileNode', 'StandStill'],
  );
  const [predicate, , follow] = children.entries[0].value.arguments;
  assert.equal(predicate.callback.startLine, 6);
  assert.equal(follow.arguments[1].callback.name, 'target');
  assert.equal(period.expression, '0.25');
});

test('scaffolds both named callbacks and anonymous callbacks on a crowded line', () => {
  const source = `local state = State{ name = "idle", onenter = function(inst) inst:Show() end }
local events = { TimeEvent(0, function(inst) inst:Hide() end), TimeEvent(1, function(inst) inst:Show() end) }
`;
  const file = 'stategraphs/SGexample.lua';
  assert.match(emitSourceScaffold(source, file, 'idle.onenter'), /export const idle_onenter/);
  assert.throws(() => emitSourceScaffold(source, file, '@2'), /Ambiguous callback/);
  const column = source.split('\n')[1].lastIndexOf('function') + 1;
  const event = emitSourceScaffold(source, file, `@2:${column}`);
  assert.match(event, /inst:Show\(\)/);
  assert.doesNotMatch(event, /inst:Hide\(\)/);
  const method = emitSourceScaffold(
    'function Wander:Visit() return self.status end',
    'behaviours/wander.lua',
    'Wander:Visit',
  );
  assert.match(
    method,
    /type WanderVisitTypeUnknown = unknown;\ntype LuaSignature = \(self: unknown\) => WanderVisitTypeUnknown;/,
  );
});

test('scaffolds a component method by name, and only from the Lua source folders it reads', () => {
  assert.deepEqual(parseSourceScaffold('components/locomotor.lua#LocoMotor:OnUpdate'), {
    file: 'components/locomotor.lua',
    selector: 'LocoMotor:OnUpdate',
  });
  assert.equal(parseSourceScaffold('OnFullMoon'), undefined);
  assert.throws(() => parseSourceScaffold('prefabs/rabbit.lua#fn'), /Expected --scaffold/);
  // EntityScript's methods, as addComponent ports AddComponent and entityreplica.lua's ReplicateComponent.
  assert.deepEqual(parseSourceScaffold('entityscript.lua#EntityScript:AddComponent'), {
    file: 'entityscript.lua',
    selector: 'EntityScript:AddComponent',
  });
  assert.deepEqual(parseSourceScaffold('entityreplica.lua#EntityScript:ReplicateComponent'), {
    file: 'entityreplica.lua',
    selector: 'EntityScript:ReplicateComponent',
  });
  assert.throws(() => parseSourceScaffold('components/locomotor.lua#'), /Expected --scaffold/);
  // A module the prefab's replays trace through replay.sources, and only then.
  assert.deepEqual(parseSourceScaffold('ocean_util.lua#LandFlyingCreature', ['ocean_util.lua']), {
    file: 'ocean_util.lua',
    selector: 'LandFlyingCreature',
  });
  assert.throws(() => parseSourceScaffold('ocean_util.lua#LandFlyingCreature'), /Expected --scaffold/);
  const method = emitSourceScaffold(
    'function LocoMotor:RunInDirection(direction, throttle)\n  self.throttle = throttle or 1\n  self:WalkInDirection(direction, true)\nend',
    'components/locomotor.lua',
    'LocoMotor:RunInDirection',
  );
  assert.match(
    method,
    /type LuaSignature = <DirectionTypeUnknown>\(self: unknown, direction: DirectionTypeUnknown, throttle: number \| undefined\) => void/,
  );
  assert.match(method, /Lua 3: self:WalkInDirection\(direction, true\)/);
});
