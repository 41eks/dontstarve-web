import assert from 'node:assert/strict';
import test from 'node:test';

import { emitBrainScaffold } from './brain-scaffold.mjs';
import { fileScaffold, selectorScaffold, unsupportedFileScaffold } from './scaffolds.mjs';

test('scaffolds a whole brain as a Brain subclass with its local functions and hooks', () => {
  const source = [
    'require "behaviours/wander"', // 1
    'require "behaviours/notported"', // 2
    'local BrainCommon = require("brains/braincommon")', // 3
    'local function GoHome(inst)', // 4
    '    inst:PushEvent("gohome")',
    'end',
    'local ToyBrain = Class(Brain, function(self, inst)', // 7
    '    Brain._ctor(self, inst)',
    'end)',
    'function ToyBrain:OnStart()', // 10
    '    self.bt = BT(self.inst, Wander(self.inst))',
    'end',
    'function ToyBrain:Report()', // 13
    '    return self.inst',
    'end',
    'return ToyBrain',
  ].join('\n');
  const output = emitBrainScaffold(source, 'brains/toybrain.lua');

  assert.match(output, /import \{ Brain \} from '\.\/brain';/);
  assert.match(output, /export type ToyBrainInst = BrainInst;/);
  assert.match(output, /export class ToyBrain extends Brain<ToyBrainInst> \{/);
  assert.match(
    output,
    /constructor\(inst: ToyBrainInst\) \{\nsuper\(inst\);\n\/\/ Lua 8: Brain\._ctor\(self, inst\) is the super call above\./,
  );
  // brain.ts's hooks are overrides; the brain's own methods are not.
  assert.match(output, /\/\*\* Lua 10-12\. \*\/\nprotected override OnStart\(\): void \{/);
  assert.match(output, /\/\*\* Lua 13-15\. \*\/\nReport\(\)/);
  assert.match(output, /export function GoHome/);
  assert.match(output, /Lua 1: require "behaviours\/wander" → import from '\.\.\/\.\.\/behaviours\/src\/wander'/);
  assert.match(
    output,
    /Lua 2: require "behaviours\/notported" → packages\/behaviours\/src\/notported\.ts is not ported yet/,
  );
  assert.match(output, /Lua 3: local BrainCommon = require\("brains\/braincommon"\) → import from '\.\/braincommon'/);
});

test('picks the scaffold of each kind of file and selector', () => {
  assert.deepEqual(
    ['prefabs/pighouse.lua', 'components/burnable.lua', 'stategraphs/SGpig.lua', 'brains/pigbrain.lua'].map(
      file => fileScaffold(file)?.kind,
    ),
    ['prefab', 'component', 'stategraph', 'brain'],
  );
  // A Lua file no whole-file scaffold covers is an error, not the name of a pighead function.
  assert.equal(unsupportedFileScaffold('widgets/text.lua'), true);
  assert.equal(unsupportedFileScaffold('OnFullMoon'), false);
  assert.equal(selectorScaffold('stategraphs/SGpig.lua#State:idle').emit.name, 'emitStateScaffold');
  assert.equal(selectorScaffold('stategraphs/SGpig.lua#onattacked').emit.name, 'emitGraphFunctionScaffold');
  assert.equal(selectorScaffold('brains/pigbrain.lua#PigBrain:OnStart').emit.name, 'emitSourceScaffold');
});
