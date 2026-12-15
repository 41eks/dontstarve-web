/**
 * What a Lua body says about the names it gets from outside, its parameters and loop variables: a name it calls
 * `HasTag` on is an entity with that method, and one it passes as a tag is a string. The scaffold constrains the name's
 * type with it and writes the entity queries on it as code.
 */
import { ENTITY_METHODS } from './lua-api-types.mjs';
import { childNodes, stringValue } from './lua-eval.mjs';
import { ownerMember } from './ts-components.mjs';

/** A signature a scaffold can repeat without an import: primitives and tag lists only. */
const SIMPLE_SIGNATURE = /^\((?:\w+: (?:readonly string\[\]|string|number|boolean)(?:, )?)*\): (?:void|boolean)$/;

const isNamed = (node, name) => node?.type === 'Identifier' && node.name === name;

/** The EntityScript method a call names, with its TS form. */
function entityMethod(call) {
  return call.type === 'CallExpression' && call.base.type === 'MemberExpression' && call.base.indexer === ':'
    ? ENTITY_METHODS.get(call.base.identifier.name)
    : undefined;
}

/**
 * Visits the expressions of a block that can see `name`: up to a `local` that hides it, outside loops that bind it and
 * outside nested functions, which run later. `visit(node, tested)` gets `tested` for a value used as a condition.
 * Returns whether the block ends with the name hidden.
 */
function visitScope(statements, name, visit) {
  const expression = (node, tested = false) => {
    if (node.type === 'FunctionDeclaration') {
      return;
    }
    visit(node, tested);
    if (node.type === 'LogicalExpression') {
      expression(node.left, true);
      expression(node.right, tested);
    } else {
      childNodes(node).forEach(child => expression(child, node.type === 'UnaryExpression' && node.operator === 'not'));
    }
  };
  for (const statement of statements) {
    switch (statement.type) {
      case 'IfStatement':
        for (const { condition, body } of statement.clauses) {
          if (condition) {
            expression(condition, true);
          }
          visitScope(body, name, visit);
        }
        break;
      case 'WhileStatement':
        expression(statement.condition, true);
        visitScope(statement.body, name, visit);
        break;
      case 'RepeatStatement':
        if (!visitScope(statement.body, name, visit)) {
          expression(statement.condition, true);
        }
        break;
      case 'DoStatement':
        visitScope(statement.body, name, visit);
        break;
      case 'ForNumericStatement':
      case 'ForGenericStatement': {
        const bound = statement.variables ?? [statement.variable];
        (statement.iterators ?? [statement.start, statement.end, statement.step])
          .filter(Boolean)
          .forEach(node => expression(node));
        if (!bound.some(variable => isNamed(variable, name))) {
          visitScope(statement.body, name, visit);
        }
        break;
      }
      case 'FunctionDeclaration':
        if (statement.isLocal && isNamed(statement.identifier, name)) {
          return true;
        }
        break;
      default:
        childNodes(statement).forEach(node => expression(node));
        if (statement.type === 'LocalStatement' && statement.variables.some(variable => isNamed(variable, name))) {
          return true;
        }
    }
  }
  return false;
}

/**
 * The binding of the Lua name `lua` as `name` in TS, over the block `body` it is visible in: `kind` is `entity` or
 * `string` when the uses settle one, `type` its TS type, and `optional` says that the block also tests it for nil.
 */
export function inferBinding(lua, name, body) {
  const methods = new Map();
  let isTag = false;
  let optional = false;
  visitScope(body, lua, (node, tested) => {
    optional ||=
      (tested && isNamed(node, lua)) ||
      (node.type === 'BinaryExpression' &&
        ['==', '~='].includes(node.operator) &&
        [node.left, node.right].some(side => isNamed(side, lua)) &&
        [node.left, node.right].some(side => side.type === 'NilLiteral'));
    const method = entityMethod(node);
    const signature = method && ownerMember(`PrefabInstance.${method.name}`)?.signature;
    if (!signature || !SIMPLE_SIGNATURE.test(signature)) {
      return;
    }
    if (isNamed(node.base.base, lua)) {
      methods.set(method.name, signature);
    }
    // A lone argument of a tag list method may be the list itself.
    const tags = method.tags ? (node.arguments.length > 1 ? node.arguments : []) : node.arguments.slice(0, 1);
    isTag ||= signature.includes('(tag') && tags.some(tag => isNamed(tag, lua));
  });
  // Other classes have a Remove as well, so it makes no entity by itself.
  const isEntity = [...methods.keys()].some(method => method !== 'remove');
  if (isEntity === isTag) {
    return { name };
  }
  const type = isTag ? 'string' : `{ ${[...methods].map(([method, signature]) => method + signature).join('; ')} }`;
  return { name, kind: isTag ? 'string' : 'entity', type: optional ? `${type} | undefined` : type, optional };
}

/**
 * The bindings a condition proves non-nil, or nil with `present` false, when it is `truth`, as TS narrows them.
 * `bindingOf(node)` finds a name's binding.
 */
export function provenBy(condition, truth, bindingOf, present = true) {
  const name = bindingOf(condition);
  if (name) {
    return truth === present ? [name] : [];
  }
  if (condition.type === 'UnaryExpression' && condition.operator === 'not') {
    return provenBy(condition.argument, !truth, bindingOf, present);
  }
  if (condition.type === 'LogicalExpression') {
    return (condition.operator === 'and') === truth
      ? [condition.left, condition.right].flatMap(side => provenBy(side, truth, bindingOf, present))
      : [];
  }
  if (condition.type === 'BinaryExpression' && ['==', '~='].includes(condition.operator)) {
    const sides = [condition.left, condition.right];
    const compared = sides.map(bindingOf).find(Boolean);
    return compared &&
      sides.some(side => side.type === 'NilLiteral') &&
      (condition.operator === '~=') === (truth === present)
      ? [compared]
      : [];
  }
  return [];
}

/**
 * An entity query whose receiver and arguments are all known, as code: `attacker.hasTag(k)`. `bindingOf(node)` finds a
 * name's binding and `read(binding)` writes it. Undefined for a call that changes something or needs a hole.
 */
export function queryCall(node, bindingOf, read) {
  const method = entityMethod(node);
  const receiver = method?.returnsBoolean ? bindingOf(node.base.base) : undefined;
  if (receiver?.kind !== 'entity') {
    return undefined;
  }
  let { arguments: args } = node;
  const table = method.tags && args.length === 1 && args[0].type === 'TableConstructorExpression';
  if (table) {
    if (args[0].fields.some(field => field.type !== 'TableValue')) {
      return undefined;
    }
    args = args[0].fields.map(field => field.value);
  } else if (method.tags && args.length === 1 && args[0].type !== 'StringLiteral') {
    return undefined;
  }
  const signature = ownerMember(`PrefabInstance.${method.name}`).signature;
  if (!method.tags && args.length !== (signature.startsWith('()') ? 0 : 1)) {
    return undefined;
  }
  const written = args.map(arg => {
    if (arg.type === 'StringLiteral') {
      const value = stringValue(arg);
      return value === undefined ? undefined : JSON.stringify(value);
    }
    const binding = bindingOf(arg);
    return binding?.kind === 'string' ? read(binding) : undefined;
  });
  if (written.includes(undefined)) {
    return undefined;
  }
  return `${read(receiver)}.${method.name}(${method.tags ? `[${written.join(', ')}]` : written.join(', ')})`;
}
