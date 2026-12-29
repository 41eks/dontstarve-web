import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitSourceScaffold } from './stickhead-scaffold.mjs';

const scaffold = (parameters, body) =>
  emitSourceScaffold(`local function f(${parameters})\n${body}\nend`, 'components/example.lua', 'f');
/** The parameter list of the scaffold of a body. */
const parametersOf = (parameters, body) =>
  /LuaSignature = .*?(<.*>)?\((.*)\) =>/.exec(scaffold(parameters, body)).slice(1);

test('narrows both sides of a sum from its result, and through the fields of the file', () => {
  const output = emitComponentScaffold(
    `local Projectile = Class(function(self, inst) self.lastpos = nil end)
function Projectile:CheckStuck(pos, dt)
  local travelled = (self.lastpos - pos):LengthSq()
  local next = pos + self.lastpos * dt
  self.time = self.time - dt
  return travelled, next
end
function Projectile:Reset(pos) self.lastpos = pos end
function Projectile:Wait(time) self.time = time end
return Projectile`,
    'components/projectile.lua',
  );
  assert.match(output, /import type \{ Vector3 \} from 'three';/);
  assert.match(output, /CheckStuck\(pos: Vector3, dt: number\)/);
  // Lua's operators return a new vector, so the code works on a copy.
  assert.match(output, /\nlet travelled = TODO<Vector3>\(3\)\.clone\(\)\.sub\(pos\)\.lengthSq\(\);\n/);
  assert.match(output, /\nlet next = pos\.clone\(\)\.add\(TODO<Vector3>\(4\)\.clone\(\)\.multiplyScalar\(dt\)\);\n/);
  // Other methods learn the field's kind.
  assert.match(output, /Reset\(pos: Vector3\)/);
  assert.match(output, /Wait\(time: number\)/);
});

test('a use counts for the results of earlier calls, through a chain of them and from a later loop pass', () => {
  // Only the last line makes p a vector; a, then b, follow from it, though b's call is written before a's value is known.
  const [, parameters] = parametersOf(
    'p, a, b, c, n',
    `  for i = 1, n do
    c = b:Dot(p)
    b = a:Cross(p)
    a = p:Cross(p)
  end
  p:LengthSq()`,
  );
  assert.equal(parameters, 'p: Vector3, a: Vector3, b: Vector3, c: number, n: number');

  // The uses of p disagree, wherever they are written, so its call says nothing.
  const [, disagreeing] = parametersOf('p, a', '  p:LengthSq()\n  a = p:Cross(p)\n  p = p.."s"');
  assert.doesNotMatch(disagreeing, /Vector3/);
});

test('keeps one type parameter for a number or vector, and no type where the uses disagree', () => {
  const output = scaffold('pos, scale', '  local far = self.pos - pos\n  pos = far * scale\n  return far');
  assert.match(output, /<PosTypeUnknown extends number \| Vector3>\(pos: PosTypeUnknown, scale: number\)/);
  assert.match(output, /\nlet far = TODO<PosTypeUnknown>\(2\);\n/);
  assert.match(output, /\npos = TODO<PosTypeUnknown>\(3\);\n/);
  assert.match(output, /\nreturn far;/);

  assert.deepEqual(parametersOf('x', '  x = x + 1\n  x = x.."s"\n  x:HasTag("a")'), [
    '<XTypeUnknown>',
    'x: XTypeUnknown',
  ]);
  // `a or b` may be of either kind; a default is of the kind it replaces.
  assert.deepEqual(
    parametersOf('target, pos, count', '  target:HasTag("a")\n  g(target or pos, count or 1)')[1].split(', ').slice(1),
    ['pos: PosTypeUnknown', 'count: number | undefined'],
  );
});

test('takes only methods that no other class has as proof of an entity or component', () => {
  const root = mkdtempSync(join(tmpdir(), 'solver-'));
  try {
    mkdirSync(join(root, 'components'));
    writeFileSync(
      join(root, 'entityscript.lua'),
      'function EntityScript:IsNear(o, d) end\nfunction EntityScript:Hide() end',
    );
    writeFileSync(
      join(root, 'components/combat.lua'),
      'function Combat:GetAttacked() end\nfunction Combat:Stop() end\nself.value = 1\nfunction Combat:value() end',
    );
    writeFileSync(join(root, 'brain.lua'), 'function Brain:Stop() end\ninst.AnimState:Hide("a")');
    const source = `local function f(action, near, hidden, combat, brain, netvar)
  if action:IsValid() and near:IsNear(action, 2) then hidden:Hide() end
  combat:GetAttacked()
  brain:Stop()
  netvar:value()
end`;
    const output = emitPrefabScaffold(source, 'prefabs/example.lua', { luaRoot: root });
    assert.match(output, /import type \{ PrefabInstance \} from '\.\/prefabInstance';/);
    assert.match(
      output,
      /\(action: ActionTypeUnknown, near: PrefabInstance, hidden: HiddenTypeUnknown, combat: CombatTypeUnknown/,
    );
    assert.match(output, /\/\/ combat: the component in components\/combat\.lua, the only class with GetAttacked\./);
    assert.doesNotMatch(output, /\/\/ (?:brain|netvar): the component/);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('a name that is called is a function, tested for nil and not a boolean', () => {
  const output = scaffold(
    'fn, reader',
    '  local success = true\n  if fn then\n    success = fn(reader)\n  end\n  return success',
  );
  assert.match(output, /fn: \(\(\.\.\.args: never\[\]\) => unknown\) \| undefined/);
  assert.match(output, /if \(\n\s*\/\/ Lua 3: fn\n\s*fn !== undefined\n\s*\) \{/);
  assert.doesNotMatch(output, /FnTypeUnknown|TODO<boolean>\(3\)/);

  // Called without a test, it is never nil.
  assert.equal(parametersOf('fn', '  return fn(1)')[1], 'fn: ((...args: never[]) => unknown)');
});
