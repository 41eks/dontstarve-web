import assert from 'node:assert/strict';
import test from 'node:test';

import { parseLua } from './lua-eval.mjs';
import { DST_API } from './scaffold-js-api.mjs';
import { createJsDrafter } from './scaffold-js-syntax.mjs';

/** An API mapping that maps nothing: every call, field and operator is left to the syntax drafter. */
const NO_API = {
  isBooleanCall: () => false,
  isOptionalField: () => false,
  draftReference: () => undefined,
  draftCall: () => undefined,
  draftBinary: () => null,
  draftUnary: () => null,
  draftCallStatement: () => undefined,
};

/** The expression of `return <lua>`, parsed with locals resolved. */
const expression = lua => parseLua(`local inst, pos, pos0; return ${lua}`).body[1].arguments[0];

test('drafts Lua syntax without an API mapping, and the DST forms only with DST_API', () => {
  const syntax = createJsDrafter(NO_API);
  const dst = createJsDrafter(DST_API);
  const cases = [
    // [Lua, syntax alone, with DST_API]
    ['"edible_"..x', '`edible_${x}`', '`edible_${x}`'],
    ['a and b or c', '(a ? b : c)', '(a ? b : c)'],
    ['inst:HasTag("x")', 'inst.HasTag("x")', 'inst.hasTag("x")'],
    ['inst:HasTag("x") or y', '(inst.HasTag("x") ?? y)', '(inst.hasTag("x") || y)'],
    [
      'inst.components.health:GetPercent()',
      'inst.components.health.GetPercent()',
      'inst.components.health!.GetPercent()',
    ],
    ['math.sqrt(x) * math.pi', '(math.sqrt(x) * math.pi)', '(Math.sqrt(x) * Math.PI)'],
    ['inst:GetPosition()', 'inst.GetPosition()', 'inst.getPosition()'],
  ];
  for (const [lua, alone, mapped] of cases) {
    assert.equal(syntax.draftExpression(expression(lua), 'self'), alone, lua);
    assert.equal(dst.draftExpression(expression(lua), 'self'), mapped, lua);
  }
});
