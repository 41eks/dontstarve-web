import assert from 'node:assert/strict';
import test from 'node:test';

import { commentOutFunctions } from './comment-out.mjs';

const scaffold = [
  '/** Lua 1-3. */',
  'function OnRespawn(inst: unknown): void {',
  '  void [inst];',
  '  TODO<void>(2);',
  '}',
  '',
  'export class Beard {',
  '  constructor(inst: unknown) {',
  '    void [inst];',
  '  }',
  '',
  '  /**',
  '   * Lua 5-9.',
  '   */',
  '  GetInsulation(): unknown {',
  '    if (',
  '      TODO<boolean>(6)',
  '    ) {',
  '      TODO<void>(7);',
  '    }',
  '    return TODO<unknown>(8);',
  '  }',
  '',
  '  /** Lua 11. */',
  '  Reset(): void {',
  '    TODO<void>(11);',
  '  }',
  '}',
].join('\n');

test('comments out whole functions and methods from their doc comment, keeping the code indentation', () => {
  const output = commentOutFunctions(scaffold, ['OnRespawn', 'GetInsulation']);

  assert.match(
    output,
    /^\/\/ \/\*\* Lua 1-3\. \*\/\n\/\/ function OnRespawn\(inst: unknown\): void \{\n\/\/   void \[inst\];\n\/\/   TODO<void>\(2\);\n\/\/ \}\n\nexport class Beard \{/,
  );
  assert.match(
    output,
    /\n {2}\/\/ \/\*\*\n {2}\/\/ {2}\* Lua 5-9\.\n {2}\/\/ {2}\*\/\n {2}\/\/ GetInsulation\(\): unknown \{\n {2}\/\/ {3}if \(\n {2}\/\/ {5}TODO<boolean>\(6\)\n[\s\S]*\n {2}\/\/ {3}return TODO<unknown>\(8\);\n {2}\/\/ \}\n\n {2}\/\*\* Lua 11\. \*\/\n {2}Reset\(\): void \{/,
  );
  assert.equal(commentOutFunctions(scaffold, []), scaffold);
});

test('comments out a source-function scaffold and rejects a name the scaffold does not define', () => {
  const source = [
    'export const Sleeper_GoToSleep: LuaSignature = (self, sleeptime) => {',
    '  void [self, sleeptime];',
    '};',
    '',
  ].join('\n');

  assert.equal(
    commentOutFunctions(source, ['Sleeper_GoToSleep']),
    [
      '// export const Sleeper_GoToSleep: LuaSignature = (self, sleeptime) => {',
      '//   void [self, sleeptime];',
      '// };',
      '',
    ].join('\n'),
  );
  assert.throws(() => commentOutFunctions(scaffold, ['Missing']), /Available: OnRespawn, constructor, GetInsulation/);
});
