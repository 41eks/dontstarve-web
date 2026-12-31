import assert from 'node:assert/strict';
import { test } from 'node:test';

import { unexecutedRegions } from '../lua-extractor/lua-source.mjs';
import { emitComponentScaffold } from '../lua-extractor/component-scaffold.mjs';
import { mergeCoverage, readSceneCoverage } from './scene-coverage.mjs';

test('the coverage of several scenes adds up, without the files that ran no function', () => {
  assert.deepEqual(
    mergeCoverage([
      { 'a.lua': { lines: '1,2,3,9', entered: '0,2' }, 'data.lua': { lines: '1,2', entered: '0' } },
      { 'a.lua': { lines: '4,9', entered: '0,8' } },
    ]),
    { 'a.lua': { lines: '1-4,9', entered: '2,8' } },
  );
});

test('a whole-file scaffold marks what did not run where it stands, and its header does not list it', () => {
  const source = `local Shield = Class(function(self, inst)
    self.inst = inst
end)
function Shield:Hit(damage)
    if damage > 10 then
        self.inst:PushEvent("broke")
    end
end
function Shield:Repair()
    self.inst:PushEvent("repaired")
end
return Shield
`;
  const unexecuted = unexecutedRegions(source, new Set([1, 2, 4, 5, 9, 12]), new Set([1, 4]));
  const scaffold = emitComponentScaffold(source, 'components/shield.lua', { unexecuted });
  assert.equal(scaffold.match(/ecorded scenario/g).length, 2);
  assert.match(scaffold, /if \([^{]*\) \{\s*\/\/ Lua 5-6 \(if\): no recorded scenario runs it/);
  assert.match(scaffold, /Repair\(\): void \{\s*\/\/ No recorded scenario runs this function/);
  assert.doesNotMatch(emitComponentScaffold(source, 'components/shield.lua'), /ecorded scenario/);
});

test('the coverage of a profile without scenes is an error', async () => {
  await assert.rejects(readSceneCoverage('honey_trail'), /No scene recorded for honey_trail/);
  const { files, regions } = await readSceneCoverage('punchingbag');
  assert.ok(files.includes('prefabs/bramblefx.lua'));
  assert.throws(() => regions('components/rider.lua', ''), /No scene of punchingbag runs a function of/);
  assert.throws(() => regions('prefabs/bramblefx.lua', 'changed'), /recorded from another prefabs\/bramblefx\.lua/);
});
