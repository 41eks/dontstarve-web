/**
 * What a Lua body says about the names it gets from outside, its parameters and loop variables: a name it calls
 * `HasTag` on is an entity with that method, one it passes as a tag is a string and one it calculates with is a number.
 * The scaffold types the name with it and writes the entity queries and arithmetic on it as code.
 */
import { ENTITY_METHODS } from './lua-api-types.mjs';
import { isVector, mathFunction } from './scaffold-js-api.mjs';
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

const ORDERED = new Set(['<', '>', '<=', '>=']);
const ARITHMETIC = new Set(['+', '-', '*', '/']);

/** Whether an expression is a number whatever its names hold; `isNumber(node)` answers for a name. */
function provesNumber(node, isNumber = () => false) {
  const proves = side => provesNumber(side, isNumber);
  switch (node.type) {
    case 'NumericLiteral':
      return true;
    case 'Identifier':
      return isNumber(node);
    case 'UnaryExpression':
      return node.operator === '#' || (node.operator === '-' && proves(node.argument));
    case 'CallExpression':
      return mathFunction(node) !== undefined;
    case 'BinaryExpression':
      // Only a vector adds to a vector, but a number may scale one.
      return node.operator === '+' || node.operator === '-'
        ? proves(node.left) || proves(node.right)
        : node.operator === '*'
          ? proves(node.left) && proves(node.right)
          : ['/', '%', '^'].includes(node.operator) && proves(node.left);
    default:
      return false;
  }
}

/**
 * What one expression says about `name` being a number: true or false, or undefined when it says nothing. Vector3 has
 * `+ - * /` too: a sum with an operand that may be a vector says nothing, unless the sum itself is compared or passed to
 * `math`, while a name that is only scaled is taken for a number.
 */
function usedAsNumber(node, name) {
  const named = side => isNamed(side, name);
  const summed = side =>
    named(side) ||
    (side.type === 'BinaryExpression' && ['+', '-'].includes(side.operator) && [side.left, side.right].some(summed));
  if (['MemberExpression', 'IndexExpression', 'CallExpression'].includes(node.type) && named(node.base)) {
    return false;
  }
  if (node.type === 'CallExpression') {
    return (mathFunction(node) && node.arguments.some(summed)) || undefined;
  }
  if (node.type === 'LogicalExpression') {
    return (node.operator === 'or' && named(node.left) && provesNumber(node.right)) || undefined;
  }
  if (node.type !== 'BinaryExpression') {
    return undefined;
  }
  const sides = [node.left, node.right];
  if (ORDERED.has(node.operator)) {
    return (sides.some(summed) && sides.every(({ type }) => type !== 'StringLiteral')) || undefined;
  }
  if (!sides.some(named)) {
    return undefined;
  }
  switch (node.operator) {
    case '+':
    case '-': {
      const other = named(node.left) ? node.right : node.left;
      return isVector(other) ? false : provesNumber(other) || undefined;
    }
    case '*':
    case '/':
    case '%':
    case '^':
      return true;
    default:
      return undefined;
  }
}

/**
 * The binding of the Lua name `lua` as `name` in TS, over the block `body` it is visible in: `kind` is `entity`,
 * `string` or `number` when the uses settle one, `type` its TS type, `methods` those called on an entity, and `optional` says that the block also tests it for nil.
 */
export function inferBinding(lua, name, body) {
  const methods = new Map();
  let isTag = false;
  const numeric = new Set();
  let optional = false;
  visitScope(body, lua, (node, tested) => {
    optional ||=
      (tested && isNamed(node, lua)) ||
      (node.type === 'BinaryExpression' &&
        ['==', '~='].includes(node.operator) &&
        [node.left, node.right].some(side => isNamed(side, lua)) &&
        [node.left, node.right].some(side => side.type === 'NilLiteral'));
    numeric.add(usedAsNumber(node, lua));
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
  const isNumber = numeric.has(true) && !numeric.has(false);
  const kinds = [isEntity && 'entity', isTag && 'string', isNumber && 'number'].filter(Boolean);
  if (kinds.length !== 1) {
    return { name };
  }
  const [kind] = kinds;
  const type = isEntity ? `{ ${[...methods].map(([method, signature]) => method + signature).join('; ')} }` : kind;
  return { name, kind, type: optional ? `${type} | undefined` : type, optional, methods };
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

/**
 * A number as code: names, literals, `+ - * /` and `math` calls, with a hole for each other operand, and one hole for an
 * expression without a known name. `open` says that the code has a hole. `%` and `^` keep theirs: JS `%` takes the sign
 * of the dividend. `bindingOf` and `read` are those of queryCall; `hole(line, type)` writes a hole.
 */
export function numberCode(node, bindingOf, read, hole) {
  const write = part => {
    const unknown = () => ({ code: hole(part.loc.start.line, 'number'), open: true });
    const wrap = ({ code, compound }) => (compound ? `(${code})` : code);
    if (isVector(part)) {
      return unknown();
    }
    if (part.type === 'NumericLiteral' && Number.isFinite(part.value)) {
      return { code: String(part.value), literal: true };
    }
    const binding = bindingOf(part);
    if (binding?.kind === 'number') {
      return { code: read(binding), named: true };
    }
    let operands;
    let code;
    if (part.type === 'BinaryExpression' && ARITHMETIC.has(part.operator)) {
      operands = [part.left, part.right].map(write);
      code = `${wrap(operands[0])} ${part.operator} ${wrap(operands[1])}`;
    } else if (part.type === 'UnaryExpression' && part.operator === '-') {
      operands = [write(part.argument)];
      code = `-${wrap(operands[0])}`;
    } else if (part.type === 'CallExpression' && mathFunction(part)) {
      operands = part.arguments.map(write);
      code = `${mathFunction(part)}(${operands.map(operand => operand.code).join(', ')})`;
    } else if (part.type === 'LogicalExpression' && part.operator === 'or' && bindingOf(part.left)?.kind === 'number') {
      const { name } = bindingOf(part.left);
      const fallback = write(part.right);
      return { code: `${name} ?? ${wrap(fallback)}`, named: true, compound: true, open: fallback.open };
    }
    const literal = operands?.every(operand => operand.literal);
    const named = operands?.some(operand => operand.named);
    return literal || named
      ? { code, literal, named, compound: part.type !== 'CallExpression', open: operands.some(({ open }) => open) }
      : unknown();
  };
  return write(node);
}

/** Whether an expression is a number, given the names in scope. */
export function isNumber(node, bindingOf) {
  return (
    !isVector(node) &&
    (provesNumber(node, name => bindingOf(name)?.kind === 'number') ||
      (node.type === 'LogicalExpression' &&
        node.operator === 'or' &&
        bindingOf(node.left)?.kind === 'number' &&
        isNumber(node.right, bindingOf)))
  );
}

/**
 * `self:Method(...)` as a call of the scaffolded class's own method, with a hole for each argument that is not known.
 * `methods` maps its methods to their parameters' bindings. Undefined for another call, and for one with more or fewer
 * arguments than the method has parameters, which TS does not accept.
 */
export function ownCall(call, methods, bindingOf, read, hole) {
  const { base } = call;
  const parameters =
    call.type === 'CallExpression' &&
    base.type === 'MemberExpression' &&
    base.indexer === ':' &&
    isNamed(base.base, 'self')
      ? methods.get(base.identifier.name)
      : undefined;
  const last = call.arguments?.at(-1);
  if (!parameters || parameters.length !== call.arguments.length || last?.type === 'VarargLiteral') {
    return undefined;
  }
  let open = false;
  const args = call.arguments.map((arg, i) => {
    const { kind, type = 'unknown', optional, methods: needed } = parameters[i];
    const binding = bindingOf(arg);
    const unknown = () => {
      open = true;
      return hole(arg.loc.start.line, type);
    };
    if (arg.type === 'NilLiteral') {
      return optional || !kind ? 'undefined' : unknown();
    }
    if (kind === 'number' || (!kind && !binding && isNumber(arg, bindingOf))) {
      const number = numberCode(arg, bindingOf, read, hole);
      open ||= Boolean(number.open);
      return number.code;
    }
    if (arg.type === 'StringLiteral' && kind !== 'entity') {
      const value = stringValue(arg);
      return value === undefined ? unknown() : JSON.stringify(value);
    }
    if (arg.type === 'BooleanLiteral' && !kind) {
      return String(arg.value);
    }
    const fits =
      binding &&
      (!kind || (binding.kind === kind && [...(needed ?? []).keys()].every(method => binding.methods.has(method))));
    return fits ? (optional || !kind ? binding.name : read(binding)) : unknown();
  });
  return { code: `this.${base.identifier.name}(${args.join(', ')})`, open };
}
