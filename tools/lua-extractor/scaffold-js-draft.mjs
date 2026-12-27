/**
 * A scaffold's `// JS draft:` notes: the Lua syntax translation of scaffold-js-syntax.mjs over the DST API mapping of
 * scaffold-js-api.mjs. The scaffolds import their drafts from here.
 */
import { nodeKind } from './node-types.mjs';
import { draftEntityCall, DST_API } from './scaffold-js-api.mjs';
import { walkLua } from './lua-source.mjs';
import { createJsDrafter } from './scaffold-js-syntax.mjs';
import { isBooleanOrNil } from './field-types.mjs';
import { componentAccess } from './scaffold-types.mjs';
import { componentClass, componentRead } from './ts-components.mjs';
import { unitHints } from './unit-hints.mjs';

export { markNonEntityLocals, markVectorLocals } from './scaffold-js-api.mjs';

/**
 * The TS types of a value: what the type solver settles, or what the TS class of another entity's component declares.
 * A signal has none here, as a draft without state analysis does not write its `.value`.
 */
function valueTypes(node) {
  const kind = nodeKind(node);
  if (kind === 'number' || kind === 'string') {
    return [kind, 'undefined'];
  }
  const access = node.type === 'MemberExpression' && node.indexer === '.' ? componentAccess(node.base) : undefined;
  const className = access && componentClass(access.component)?.className;
  const read = className && componentRead(className, node.identifier.name);
  return read && !read.signal ? read.types : undefined;
}

const drafter = createJsDrafter({
  ...DST_API,
  isBooleanOrNil: node => isBooleanOrNil(valueTypes(node)),
  valueTypes,
});
export const { draftExpression, renderDraftCondition, draftLoop, renderDraftStatement } = drafter;

/**
 * Keep constructor assignments in Lua source order. Class declarations only provide their TypeScript types. `self` is
 * how drafts in the class write the constructor's `self`: 'this', or null when the constructor reassigns it.
 */
export function draftComponentConstructor(source, ctor, { plainClass, memberNames, stateDrafts }) {
  const fields = new Set();
  const statements = new Map();
  let selfIsThis = ctor.parameters[0]?.name === 'self';
  walkLua(ctor, node => {
    if (node.variables?.some(variable => variable.type === 'Identifier' && variable.name === 'self')) {
      selfIsThis = false;
    }
  });
  const self = selfIsThis ? 'this' : null;
  // State drafts handle all assignments through the field registry, including literal initializers.
  if (stateDrafts) {
    return { fields, statements, self };
  }
  const useFields = plainClass && selfIsThis;
  const occupied = new Set(['constructor', '__proto__', ...memberNames]);

  for (const statement of ctor.body) {
    // Entity calls with a lua-api-map.md form (ENTITY_METHODS), such as AddTag and ListenForEvent.
    if (statement.type === 'CallStatement' && statement.expression.type === 'CallExpression') {
      const drafted = draftEntityCall(statement.expression, self, drafter);
      if (drafted !== undefined) {
        statements.set(statement, { draft: `// JS draft: ${drafted};\n` });
      }
    }
    if (
      !useFields ||
      statement.type !== 'AssignmentStatement' ||
      statement.variables.length !== 1 ||
      statement.init.length !== 1
    ) {
      continue;
    }
    const [target] = statement.variables;
    const [value] = statement.init;
    if (target.type !== 'MemberExpression' || target.base.type !== 'Identifier' || target.base.name !== 'self') {
      continue;
    }
    const name = target.identifier.name;
    if (occupied.has(name)) {
      continue;
    }
    if (value.type === 'TableConstructorExpression' && value.fields.length === 0) {
      statements.set(statement, { draft: `// JS draft: this.${name} = {};\n` });
    } else if (value.type === 'NilLiteral') {
      fields.add(name);
      // An own field set to undefined keeps the instance's shape; `x ~= nil` reads it as Lua does.
      statements.set(statement, { code: `this.${name} = undefined;` });
    } else if (value.type === 'BooleanLiteral' || value.type === 'NumericLiteral' || value.type === 'StringLiteral') {
      const literal = draftExpression(value, 'this');
      if (literal !== undefined && unitHints(source, statement).length === 0) {
        fields.add(name);
        statements.set(statement, { code: `this.${name} = ${literal};` });
      }
    }
  }
  return { fields, statements, self };
}
