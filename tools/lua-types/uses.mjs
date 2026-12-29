// What the code's uses of a value require of it: `a:HasTag(x)` makes `a` an entity, `v:LengthSq()` a vector, `#t` and
// `table.insert(t, x)` a list, `math.floor(x)` a number, and the two sides of `a - b` or `x > 0` the same kind. flow.mjs
// describes the used expressions and visitor.mjs sends each requirement back to the parameters and locals they read,
// as constraints: they type a slot only where no value does.
import { isWorld, walkLua } from '../lua-extractor/lua-source.mjs';
import { initializer } from './contracts.mjs';
import { declaredType, typeStatus, typeText, union, without, tableOf } from './types.mjs';
import { isGlobal } from '../lua-extractor/scaffold-js-syntax.mjs';
import { ENTITY_METHODS } from '../lua-extractor/lua-api-types.mjs';
import {
  childOfGetParent,
  isRandom,
  isVector,
  mathFunction,
  tableInsert,
  tableRemove,
} from '../lua-extractor/scaffold-js-api.mjs';
import { methodOwners } from '../lua-extractor/method-owners.mjs';

const ENTITY = 'EntityScript';
const VECTOR = 'Vector3';
/** A function of any signature: what calling a value requires of it. */
const FUNCTION = 'function';
export const LIST = '(unknown)[]';
/** A number or a vector: what arithmetic takes. */
export const ARITHMETIC = 'number | Vector3';
/** What a use of `type(x)` requires: nothing, and it keeps the other uses from narrowing `x`. */
const DYNAMIC = 'unknown';
/** What `<` and `..` take: a number or a string. */
export const COMPARED = 'number | string';
/** What `#` takes: a string or a list, a list where no other use says string. */
export const COUNTED = 'string | (unknown)[]';
/** A use's type text as a type: its members, of which a list is one. */
export const useType = text => text.split(' | ').map(declaredType).reduce(union);

/** Methods of vector3.lua that no other class or engine object has. */
export const ONLY_VECTOR = new Set(['LengthSq', 'GetNormalized', 'GetNormalizedAndLength', 'IsVector3']);
/** The results of vector3.lua's methods. */
export const VECTOR_RESULTS = new Map([
  ['Dot', 'number'],
  ['DistSq', 'number'],
  ['Dist', 'number'],
  ['LengthSq', 'number'],
  ['Length', 'number'],
  ['Cross', VECTOR],
  ['Normalize', VECTOR],
  ['GetNormalized', VECTOR],
]);
/** EntityScript methods another class has too: BufferedAction:IsValid, Sleeper:IsAsleep, Brain:PushEvent, SourceModifierList:Remove. */
const SHARED_METHODS = new Set(['IsValid', 'IsAsleep', 'PushEvent', 'Remove']);
/** Fields only an entity has. */
const ENTITY_FIELDS = new Set(['components', 'replica', 'AnimState', 'SoundEmitter', 'Transform']);
/**
 * Methods that take a position as three coordinates: `v:Get()` passed last to one is a vector's. `Get` alone does not
 * tell a vector, as Stackable and SourceModifierList have one too.
 */
const TAKES_COORDINATES =
  /^(?:SetPosition|Teleport|AddWall|RemoveWall|WorldToLocalSpace)$|(?:AtPoint|ToPoint|FacePoint)$/;

/**
 * What a constraint types a slot as. A number or a vector, which arithmetic takes, and a number or a string, which a
 * comparison takes, say only what the value is not, and type nothing; a string or a list, which `#` takes, is a list
 * where no other use says string. Any other constraint stays as it is, with the fields of a table.
 */
export function typing(required) {
  const text = required && typeText(required);
  if (text === ARITHMETIC || text === COMPARED) {
    return undefined;
  }
  return text === COUNTED ? declaredType(LIST) : required;
}

/** Whether a constraint says what a value is: there is one, its uses agree, and the code does not test its type. */
export const requires = required =>
  Boolean(required) && !required.atoms.includes('conflict') && !required.atoms.includes('unknown');

/**
 * The one rule by which uses type a value: `evidence` is what the code gives it, `required` the constraint of its
 * uses. The uses type a value without evidence or of no known type; they stand beside nil where nil is all the code
 * gives (`self:SetRod(nil)`); they make an empty table a list or a table of fields, also beside other values
 * (`ret or {}`); and they add to a table of fields (withFields). Any other evidence stays. `loose` keeps the constraint as it is instead of what `typing` makes of it, for a reader that
 * tells `number | Vector3` from no type at all, and a field that may be a string from a list.
 */
export function typeByUses(evidence, required, { loose = false } = {}) {
  const usage = requires(required) ? (loose ? required : typing(required)) : undefined;
  if (!usage) {
    return evidence;
  }
  if (typeStatus(evidence) !== 'known') {
    return usage;
  }
  if (evidence.atoms.every(atom => atom === 'nil')) {
    return union(evidence, usage);
  }
  const { shape } = evidence;
  const emptyTable =
    evidence.atoms.includes('{}') &&
    (!shape || (!Object.keys(shape.fields).length && !shape.items && !shape.keys && !shape.wide));
  // `entry = {}`, `entry.time = x`: the uses say what a table made empty is.
  const isRecord = usage.atoms.length === 1 && usage.shape && Object.keys(usage.shape.fields).length;
  if (emptyTable && (isRecord || typeText(usage) === LIST)) {
    return union(without(evidence, '{}'), usage);
  }
  return withFields(evidence, usage);
}

/**
 * A table of known fields with what the uses of it say besides: the type of a field whose value has none, and the fields
 * the code adds later (`local record = { count = 0 }`, `record.time = x`), optional as the table is made without them.
 */
function withFields(evidence, usage) {
  const { shape } = evidence;
  const isRecord =
    shape &&
    evidence.atoms.every(atom => atom === '{}' || atom === 'nil') &&
    Object.keys(shape.fields).length &&
    !(shape.items || shape.keys || shape.wide);
  if (!isRecord || usage.atoms.length !== 1 || !usage.shape) {
    return evidence;
  }
  const fields = { ...shape.fields };
  const optional = [...shape.optional];
  for (const [name, used] of Object.entries(usage.shape.fields)) {
    if (!fields[name]) {
      fields[name] = used;
      optional.push(name);
    } else if (typeStatus(fields[name]) === 'unknown') {
      fields[name] = typeByUses(fields[name], used);
    }
  }
  return { atoms: evidence.atoms, shape: { ...tableOf(fields).shape, optional: optional.sort() } };
}

/** Whether only entityscript.lua defines a method of this name among the scripts in `root`. */
function onlyEntityMethod(method, root) {
  const owners = methodOwners(root)?.get(method);
  return owners?.size === 1 && [...owners][0].startsWith('entityscript.lua ');
}

/** The function a listener argument is: written there, or a local function or local that holds one. */
function listenerOf(node, bindings) {
  const fn = node && bindings ? initializer(node, bindings) : node;
  return fn?.type === 'FunctionDeclaration' && fn.parameters[0]?.type === 'Identifier' ? fn : undefined;
}

/** The name a chain of `.` fields starts at: `self` of `self.fns.onfinish`. */
function rootOf(node) {
  return node.type === 'Identifier'
    ? node
    : node.type === 'MemberExpression' && node.indexer === '.'
      ? rootOf(node.base)
      : undefined;
}

/** `v` of `v:Get()`, the last argument of a call that takes coordinates. */
function coordinatesOf(node) {
  const last = node?.arguments?.at(-1);
  return last?.type === 'CallExpression' &&
    !last.arguments.length &&
    last.base.type === 'MemberExpression' &&
    last.base.indexer === ':' &&
    last.base.identifier.name === 'Get'
    ? last.base.base
    : undefined;
}

/**
 * What one node requires of the expressions it uses: `{ node, type }` for an expression that must be of a type, and
 * `{ same: [a, b] }` for two that must be of one kind. `root` is the DST scripts, which tell methods only an entity has.
 */
export function usesOf(node, root, bindings) {
  const uses = [];
  const need = (used, type) => used && uses.push({ node: used, type });
  switch (node.type) {
    case 'CallExpression': {
      const { base, arguments: args } = node;
      const method = base.type === 'MemberExpression' && base.indexer === ':' ? base.identifier.name : undefined;
      if (method) {
        const receiver = base.base;
        need(childOfGetParent(node), ENTITY);
        const entityMethod = ENTITY_METHODS.get(method);
        if ((entityMethod && !SHARED_METHODS.has(method)) || onlyEntityMethod(method, root)) {
          need(receiver, ENTITY);
        } else if (ONLY_VECTOR.has(method)) {
          need(receiver, VECTOR);
        }
        if (entityMethod && /Tags?$/.test(method)) {
          // A lone argument of a tag list method may be the list itself; AddOrRemoveTag's second is its condition.
          (entityMethod.tags ? (args.length > 1 ? args : []) : args.slice(0, 1)).forEach(tag => need(tag, 'string'));
        }
        if (TAKES_COORDINATES.test(method)) {
          need(coordinatesOf(node), VECTOR);
        }
        // Only an entity pushes events, TheWorld too, which a port reaches in another way.
        if (['ListenForEvent', 'RemoveEventCallback'].includes(method) && args.length === 3 && !isWorld(args[2])) {
          need(args[2], ENTITY);
        }
        // EntityScript calls a listener with the entity that pushed the event first: `fn(source or self, data)`.
        if (method === 'ListenForEvent') {
          need(listenerOf(args[1], bindings)?.parameters[0], ENTITY);
        }
        break;
      }
      // A local, or a field of one (`self.onfinish(inst)`), that the code calls holds a function.
      if (rootOf(base)?.isLocal) {
        need(base, FUNCTION);
      }
      // A value whose type the code tests may be of any: no use narrows it (`type(x) == "table"`).
      if (isGlobal(base, 'type') && args.length) {
        need(args[0], DYNAMIC);
      }
      if (mathFunction(node) || isRandom(node)) {
        args.forEach(arg => need(arg, 'number'));
      }
      if (isVector(node)) {
        need(coordinatesOf(node), VECTOR);
      }
      const changed = tableInsert(node) ?? tableRemove(node);
      if (changed) {
        need(changed.list, LIST);
        need(changed.position, 'number');
      }
      if (base.type === 'MemberExpression' && isGlobal(base.base, 'string') && args.length) {
        need(args[0], 'string');
      }
      break;
    }
    case 'MemberExpression':
      if (ENTITY_FIELDS.has(node.identifier.name)) {
        need(node.base, ENTITY);
      }
      break;
    case 'UnaryExpression':
      if (node.operator === '#') {
        need(node.argument, COUNTED);
      } else if (node.operator === '-') {
        need(node.argument, ARITHMETIC);
      }
      break;
    case 'BinaryExpression':
      if (['+', '-'].includes(node.operator)) {
        need(node.left, ARITHMETIC);
        need(node.right, ARITHMETIC);
        uses.push({ same: [node.left, node.right] });
      } else if (['*', '/'].includes(node.operator)) {
        // vector3.lua scales a vector by a number: `v * n`, `v / n`.
        need(node.left, ARITHMETIC);
        need(node.right, 'number');
      } else if (['%', '^'].includes(node.operator)) {
        need(node.left, 'number');
        need(node.right, 'number');
      } else if (['<', '>', '<=', '>='].includes(node.operator)) {
        need(node.left, COMPARED);
        need(node.right, COMPARED);
        uses.push({ same: [node.left, node.right] });
      } else if (node.operator === '..') {
        need(node.left, COMPARED);
        need(node.right, COMPARED);
      }
      break;
    case 'LogicalExpression':
      // `x or 0` is of the kind of its default; `target or pos` may be of either.
      if (
        node.operator === 'or' &&
        node.left.type !== 'LogicalExpression' &&
        ['NumericLiteral', 'StringLiteral', 'BinaryExpression', 'TableConstructorExpression'].includes(node.right.type)
      ) {
        uses.push({ same: [node.left, node.right] });
      }
      break;
    case 'IfStatement': {
      // A default, `if x == nil then x = d end` or `if not x then x = d end`: `x` is of the kind of `d`.
      const [clause] = node.clauses;
      const { condition } = clause;
      const tested =
        condition?.type === 'BinaryExpression' && condition.operator === '==' && condition.right.type === 'NilLiteral'
          ? condition.left
          : condition?.type === 'UnaryExpression' && condition.operator === 'not'
            ? condition.argument
            : undefined;
      const [first] = clause.body;
      if (
        tested?.type === 'Identifier' &&
        first?.type === 'AssignmentStatement' &&
        first.variables.length === 1 &&
        first.init.length === 1 &&
        first.variables[0].type === 'Identifier' &&
        first.variables[0].name === tested.name
      ) {
        uses.push({ same: [tested, first.init[0]] });
      }
      break;
    }
    case 'LocalStatement':
    case 'AssignmentStatement':
      // `local x, y, z = v:Get()`: only a vector's Get gives three values.
      if (node.variables.length > node.init.length) {
        const last = node.init.at(-1);
        need(coordinatesOf({ arguments: last ? [last] : [] }), VECTOR);
      }
      break;
    case 'ForNumericStatement':
      [node.start, node.end, node.step].forEach(bound => need(bound, 'number'));
      break;
    default:
  }
  return uses;
}

/** The declarations of the names whose uses in their file make them entities, and the nodes those uses are of. */
const entityNames = new WeakSet();
const entityNodes = new WeakSet();

/**
 * Mark the parameters and locals of `chunk` (`bindings`: identifier → binding) that a use requires to be an entity,
 * for the contracts that only an entity's methods have (contracts.mjs `entity`).
 */
export function markEntityUses(chunk, bindings, root) {
  const mark = node => {
    entityNodes.add(node);
    if (node.type === 'LogicalExpression' && node.operator === 'or') {
      [node.left, node.right].forEach(mark);
    }
    const binding = node.type === 'Identifier' ? bindings.get(node) : undefined;
    if (binding?.value) {
      entityNames.add(binding.value);
    }
  };
  walkLua(chunk, node => usesOf(node, root, bindings).forEach(use => use.type === ENTITY && mark(use.node)));
}

/** Whether a use makes a node an entity, `data.target` of `data.target.Transform`, or it names such a parameter or local. */
export const usedAsEntity = (node, bindings) =>
  entityNodes.has(node) || (node?.type === 'Identifier' && entityNames.has(bindings.get(node)?.value));
