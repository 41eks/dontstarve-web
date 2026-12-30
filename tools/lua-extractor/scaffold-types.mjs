/**
 * The TS types of the names a Lua body uses, from the kinds the type table settles (node-types.mjs), and the entity queries, arithmetic
 * and calls the scaffold can write as code with them.
 */
import { saveDataImports } from './save-data-types.mjs';
import { isBoolean, mayBeNil, nodeKind } from './node-types.mjs';
import { LIST_FIELD, listFieldsOf } from './list-fields.mjs';
import { ENTITY_METHODS, PUBLIC_FUNCTIONS, SG_METHODS } from './lua-api-types.mjs';
import { childNodes, stringValue } from './lua-eval.mjs';
import {
  childOfGetParent,
  entityOfGetRotation,
  isChoice,
  isRandom,
  isVector,
  mathFunction,
  randomNumber,
} from './scaffold-js-api.mjs';
import { stateAPI } from './state-api.mjs';
import { componentMethod, componentModule, componentType, entityComponents, ownerMember } from './ts-components.mjs';
import { walkLua } from './lua-source.mjs';
import { groupOf, payloadOf } from './lua-bindings.mjs';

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

const ARITHMETIC = new Set(['+', '-', '*', '/']);

/** The TS types of the kinds node-types.mjs settles without listing members. */
const KIND_TYPES = new Map([
  ['number', 'number'],
  ['string', 'string'],
  ['vector', 'Vector3'],
  ['list', 'unknown[]'],
  ['boolean', 'boolean'],
  // Any function fits it, and none can be called through it: the port names the real signature.
  ['function', '((...args: never[]) => unknown)'],
]);

/**
 * The binding of a Lua name, declared by `node`, as `name` in TS over the block `body` it is visible in. All of its uses
 * in the file settle its `kind` (see node-types.mjs nodeKind), and `type` is its TS type, if one is known. `methods` are
 * those called on an entity, whose type lists them unless `entityType` names one, and `optional` says that the block
 * also tests it for nil, or that the type table has nil among its values. `group` is shared by names that hold the
 * same kind of value. With `ported` (portedComponents), the type also declares the ported components that the block
 * reads and PrefabInstance does not declare.
 */
export function inferBinding(node, name, body, { entityType, ported } = {}) {
  const payload = payloadOf(node);
  if (payload) {
    return { name, ...payload };
  }
  const lua = node.name;
  const methods = new Map();
  const kind = nodeKind(node) ?? (isBoolean(node) ? 'boolean' : undefined);
  let optional = false;
  visitScope(body, lua, (use, tested) => {
    optional ||=
      // `if x` tests a boolean for false, not for nil.
      (tested && kind !== 'boolean' && isNamed(use, lua)) ||
      (use.type === 'BinaryExpression' &&
        ['==', '~='].includes(use.operator) &&
        [use.left, use.right].some(side => isNamed(side, lua)) &&
        [use.left, use.right].some(side => side.type === 'NilLiteral'));
    const method = entityMethod(use);
    const signature = method && ownerMember(`PrefabInstance.${method.name}`)?.signature;
    if (signature && SIMPLE_SIGNATURE.test(signature) && isNamed(use.base.base, lua)) {
      methods.set(method.name, signature);
    }
  });
  // A caller may pass nil too, or leave the argument out.
  optional ||= mayBeNil(node);
  const group = groupOf(node);
  const nilable = type => (optional ? `${type} | undefined` : type);
  if (kind === 'arithmetic') {
    return { name, group, type: nilable('number | Vector3') };
  }
  const listed = methods.size
    ? `{ ${[...methods].map(([method, signature]) => method + signature).join('; ')} }`
    : undefined;
  const type = kind === 'entity' ? (entityType ?? listed) : KIND_TYPES.get(kind);
  return type
    ? declareComponents(
        declareLists({ name, group, kind, type: nilable(type), optional, methods }, node, body),
        body,
        holder => isNamed(holder, lua),
        ported,
      )
    : { name, group };
}

/**
 * What declareComponents asks for the class of a component that PrefabInstance does not declare: `{ className, path, type }`
 * of its port, whose import goes to `imports`. Undefined for one without a port, for one whose class has a name in
 * `taken`, which the scaffold declares, and for the component `own`, whose class is the scaffold.
 */
export const portedComponents = (file, imports, taken, own) => component => {
  const found = component === own ? undefined : componentType(component);
  if (!found || taken.has(found.className) || entityComponents('PrefabInstance').has(component)) {
    return undefined;
  }
  imports.set(found.className, componentModule(found.path, file));
  const args = found.typeArguments.length ? `<${found.typeArguments.join(', ')}>` : '';
  return { className: found.className, path: found.path, type: `${found.className}${args}` };
};

/**
 * Adds to the type of a PrefabInstance the ported components that the code in `nodes` reads of it, all optional, as
 * `PrefabInstance & { readonly components: { hull?: Hull } }`. `isHolder(node)` says whether a node is the entity.
 */
export function declareComponents(binding, nodes, isHolder, ported) {
  if (!ported || binding.members || !/^PrefabInstance\b/.test(binding.type)) {
    return binding;
  }
  const components = new Map();
  nodes.forEach(statement =>
    walkLua(statement, node => {
      const access = componentAccess(node);
      if (access && !components.has(access.component) && isHolder(access.holder)) {
        const found = ported(access.component);
        if (found) {
          components.set(access.component, found);
        }
      }
    }),
  );
  if (!components.size) {
    return binding;
  }
  const declared = [...components].map(([component, { type }]) => `${component}?: ${type}`).join('; ');
  const type = binding.type.replace(
    'PrefabInstance',
    () => `PrefabInstance & { readonly components: { ${declared} } }`,
  );
  return { ...binding, type, ported: components };
}

/** Adds the list fields that `body` uses of a PrefabInstance to the type of its binding, unless its interface has them. */
export function declareLists(binding, node, body) {
  const lists =
    !binding?.members && /^PrefabInstance(?: \| undefined)?$/.test(binding?.type)
      ? [...listFieldsOf(node, node.name, body)]
      : [];
  if (lists.length) {
    const declared = lists.map(field => `${field}?: unknown[]`).join('; ');
    binding.type = binding.type.replace('PrefabInstance', `PrefabInstance & { ${declared} }`);
    binding.fields = new Map([...(binding.fields ?? []), ...lists.map(field => [field, LIST_FIELD])]);
  }
  return binding;
}

/**
 * Whether a name is imported as a value: a public function, an angle factor of simutil.ts, the clock of
 * gameTimeScheduler.ts, TheSim, TheWorld, components.ts's addComponent or a component class that `code` gives to it.
 */
const isValueImport = (name, module, code) =>
  PUBLIC_FUNCTIONS.has(name) ||
  module.endsWith('/simutil') ||
  module.endsWith('/gameTimeScheduler') ||
  module.endsWith('/SpawnPrefab') ||
  module.endsWith('/TheSim') ||
  module.endsWith('/TheWorld') ||
  ['WORLD_SCALE', 'dstUnitsToWorld', 'instLootSpawner', 'FRAMES'].includes(name) ||
  ['addComponent', 'removeComponent'].includes(name) ||
  new RegExp(`\\baddComponent\\([^\\n]*?, ["']\\w+["'], ${name}\\b`).test(code);

/** The modules of packages/prefab that typeImports names, from another package. */
export const PREFAB_MODULES = [
  ['PrefabInstance', '../../prefab/src/prefabInstance'],
  ['CreateEntity', '../../prefab/src/prefabInstance'],
  ['EntityEventListener', '../../prefab/src/prefabInstance'],
  ['SoundEventPath', '../../prefab/src/sound'],
  ['PrefabWorldContext', '../../prefab/src/worldContext'],
  ['EntityPersistData', '../../prefab/src/saveRecord'],
];

/** The imports for the types inferBinding writes, where the code of a scaffold uses them. */
export function typeImports(text, eventModule = './entityEvents', instances = []) {
  const code = text.replace(/^\s*\/\/.*$/gm, '');
  const modules = new Map([
    ['Vector3', 'three'],
    ['EventData', eventModule],
    ['PrefabInstance', './prefabInstance'],
    ['CreateEntity', './prefabInstance'],
    ['PrefabWorldContext', './worldContext'],
    ['SoundEventPath', './sound'],
    ['EntityEventListener', './prefabInstance'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['EntityPersistData', './saveRecord'],
    ...saveDataImports(),
    ...instances,
  ]);
  const used = [...modules].filter(
    ([name]) => new RegExp(`\\b${name}\\b`).test(code) && !new RegExp(`import [^;]*\\b${name}\\b`).test(code),
  );
  const functions = Map.groupBy(
    used.filter(([name, module]) => isValueImport(name, module, code)),
    ([, module]) => module,
  );
  return [
    ...used
      .filter(([name, module]) => !isValueImport(name, module, code))
      .map(([name, module]) => `import ${name === 'CreateEntity' ? '' : 'type '}{ ${name} } from '${module}';`),
    ...[...functions].map(
      ([module, names]) => `import { ${names.map(([name]) => name).join(', ')} } from '${module}';`,
    ),
  ].join('\n');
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
  if (node.type !== 'CallExpression' || node.base.type !== 'MemberExpression' || node.base.indexer !== ':') {
    return undefined;
  }
  const receiver = node.base.base;
  if (receiver.type === 'MemberExpression' && receiver.indexer === '.') {
    return (
      clipQuery(node, bindingOf, read) ??
      graphQuery(node, bindingOf, read) ??
      componentQuery(node, bindingOf, read) ??
      entityQuery(node, bindingOf, read)
    );
  }
  return entityQuery(node, bindingOf, read);
}

/** Whether a binding has all of PrefabInstance's members, not only those that a constraint lists. */
export const isInstance = binding =>
  binding?.kind === 'entity' &&
  (!!binding.members || /^(?:PrefabInstance|ItemEntity|EventEntity|Inst)\b/.test(binding.type));

/** Whether a binding is a PrefabInstance itself, not only an entity with some of its members. */
export const isPrefabInstance = binding =>
  isInstance(binding) && (!!binding.members || /^(?:PrefabInstance|Inst)\b/.test(binding.type));

/**
 * What PrefabInstance.entityParent gives: an entity whose type declares no component. It is another entity than the
 * scaffold's, as a guest is.
 */
const PARENT = Object.freeze({ kind: 'entity', type: 'EventEntity | undefined', optional: true, guest: true });

/** A binding as the value of a local or a return: a parent becomes a PrefabInstance, whose components are known. */
export const asInstance = binding => {
  if (!isParent(binding)) {
    return binding;
  }
  const type = binding.type.replace('EventEntity', 'PrefabInstance');
  return { ...binding, name: `${binding.name} as ${type}`, type };
};
const isParent = binding => /^EventEntity\b/.test(binding?.type);

/** `(target or inst)` of two known entities, as `(target ?? inst)`: what both have is known. */
export function entityChoice(node, bindingOf, read) {
  const [left, right] = isChoice(node) ? [node.left, node.right].map(bindingOf) : [];
  if (!isInstance(left) || !isInstance(right)) {
    return undefined;
  }
  const sides = [left, right];
  return {
    kind: 'entity',
    name: `(${left.name} ?? ${read(right)})`,
    type: sides.some(isParent) ? 'EventEntity' : sides.every(isItem) ? 'ItemEntity' : 'PrefabInstance',
    optional: false,
    guest: sides.some(({ guest }) => guest),
    unbound: sides.some(({ unbound }) => unbound),
  };
}

/** The Lua entity and component of `inst.components.sanity`: `{ holder, component }`, or undefined for another node. */
export function componentAccess(node) {
  const { base } = node;
  return node.type === 'MemberExpression' &&
    node.indexer === '.' &&
    base.type === 'MemberExpression' &&
    base.indexer === '.' &&
    base.identifier.name === 'components'
    ? { holder: base.base, component: node.identifier.name }
    : undefined;
}

/** Whether `components` of every type an entity binding may have declares the component. */
export function declaresComponent(binding, component) {
  if (!isInstance(binding) || isParent(binding)) {
    return false;
  }
  if (binding.ported?.has(component)) {
    return true;
  }
  const [className] = /^\w+/.exec(binding.type);
  // A prefab without a class gets an interface that extends PrefabInstance.
  return binding.members
    ? binding.members.every(({ from, base, item, components, types }) => {
        const inherited = from ? base : item ? 'ItemEntity' : 'PrefabInstance';
        return (
          types?.has(component) ||
          (from && components.has(component)) ||
          (!!inherited && entityComponents(inherited).has(component))
        );
      })
    : // A graph's entity is a PrefabInstance (graph-file.mjs).
      entityComponents(className === 'Inst' ? 'PrefabInstance' : className).has(component);
}

/** Whether every type an entity binding may have is an ItemEntity. */
export const isItem = ({ members, type }) =>
  members ? members.every(({ item }) => item) : /^ItemEntity(?: \| undefined)?$/.test(type);

/**
 * A read of an entity that state-api.mjs maps to a TS getter or method without arguments, as a binding whose name is its
 * code: `inst:GetSkinBuild()` is `{ name: 'inst.GetSkinBuild?.()', kind: 'string', optional: true }`. Undefined for a
 * read with a unit, which the port checks, other than the degrees of `inst.Transform:GetRotation()`, `inst.rotation`, and for a member of ItemEntity when the entity may be another one.
 */
export function entityRead(node, bindingOf, read) {
  if (
    node.type !== 'CallExpression' ||
    node.base.type !== 'MemberExpression' ||
    node.base.indexer !== ':' ||
    node.arguments.length
  ) {
    return undefined;
  }
  const child = childOfGetParent(node);
  if (child) {
    const binding = bindingOf(child);
    return isInstance(binding) ? { ...PARENT, name: `${read(binding)}.entityParent` } : undefined;
  }
  const turned = entityOfGetRotation(node);
  if (turned) {
    const binding = bindingOf(turned);
    return isInstance(binding) ? { name: `${read(binding)}.rotation`, kind: 'number', type: 'number' } : undefined;
  }
  const entity = bindingOf(node.base.base);
  // The components of a ported class may leave locomotor out.
  if (node.base.identifier.name === 'GetBufferedAction' && isPrefabInstance(entity) && !entity.members) {
    const code = read(entity);
    return {
      name: `(${code}.bufferedaction ?? ${code}.components.locomotor?.bufferedaction)`,
      type: 'BufferedAction | undefined',
      optional: true,
    };
  }
  const api = isInstance(entity) ? stateAPI('EntityScript', node.base.identifier.name) : undefined;
  const { template, arity } = api?.draft ?? {};
  if (
    api?.access !== 'read' ||
    !template ||
    arity !== 0 ||
    !api.result?.valueType ||
    api.result.unit ||
    !(api.tsOwner.startsWith('PrefabInstance.') || (api.tsOwner.startsWith('ItemEntity.') && isItem(entity)))
  ) {
    return undefined;
  }
  const [type, nil] = api.result.valueType.split(' | ');
  return {
    name: `${read(entity)}.${template}`,
    ...(['string', 'boolean'].includes(type) ? { kind: type } : {}),
    type: api.result.valueType,
    optional: nil === 'undefined',
  };
}

/** What InstanceAnimState tells about the clip it plays: Lua name → its number of arguments, each a string. */
const CLIP_QUERIES = new Map([
  ['AnimDone', 0],
  ['IsCurrentAnimation', 1],
]);

/** `inst.AnimState.AnimDone()` of the scaffold's own entity: the clip of another one is not read. */
function clipQuery(node, bindingOf, read) {
  const { base: receiver, identifier } = node.base;
  const entity = receiver.identifier.name === 'AnimState' ? bindingOf(receiver.base) : undefined;
  if (!isInstance(entity) || entity.guest || CLIP_QUERIES.get(identifier.name) !== node.arguments.length) {
    return undefined;
  }
  const args = node.arguments.map(arg => literalOrName(arg, 'string', bindingOf, read));
  return args.includes(undefined) ? undefined : `${read(entity)}.AnimState.${identifier.name}(${args.join(', ')})`;
}

/** What PrefabInstance's `sg` offers of SG_METHODS that return a boolean. */
const GRAPH_QUERIES = new Set(['HasStateTag', 'IsListeningForEvent']);
/** What the graph itself has besides, to its own callbacks. */
const OWN_GRAPH_QUERIES = new Set([...GRAPH_QUERIES, 'HasState', 'InNewState', 'HasAnyStateTag']);

/** `inst.sg!.hasStateTag("busy")`: Lua calls it on an sg it knows to be there. */
function graphQuery(node, bindingOf, read) {
  const { base: receiver, identifier } = node.base;
  const entity = receiver.identifier.name === 'sg' ? bindingOf(receiver.base) : undefined;
  if (entity?.graph && OWN_GRAPH_QUERIES.has(identifier.name)) {
    const args = node.arguments.map(arg => literalOrName(arg, 'string', bindingOf, read));
    const isTaken =
      identifier.name === 'HasAnyStateTag' ? args.length > 0 : args.length === +(identifier.name !== 'InNewState');
    return isTaken && !args.includes(undefined)
      ? `${entity.graph}.${SG_METHODS.get(identifier.name).name}(${args.join(', ')})`
      : undefined;
  }
  if (!isInstance(entity) || !GRAPH_QUERIES.has(identifier.name) || node.arguments.length !== 1) {
    return undefined;
  }
  const tag = literalOrName(node.arguments[0], 'string', bindingOf, read);
  return tag && `${read(entity)}.sg!.${SG_METHODS.get(identifier.name).name}(${tag})`;
}

/** `inst.components.health.IsDead()`, when the type of every prefab `inst` may be declares the component. */
function componentQuery(node, bindingOf, read) {
  const { base: receiver, identifier } = node.base;
  const holder = receiver.base;
  if (holder.type !== 'MemberExpression' || holder.identifier.name !== 'components') {
    return undefined;
  }
  const entity = bindingOf(holder.base);
  const component = receiver.identifier.name;
  const types = entity?.kind === 'entity' ? (entity.members ?? []).map(({ types }) => types?.get(component)) : [];
  const method = componentMethod(component, identifier.name);
  if (
    !types.length ||
    types.some(type => !type) ||
    method?.returnType !== 'boolean' ||
    method.private ||
    node.arguments.length < method.required ||
    node.arguments.length > method.accepted
  ) {
    return undefined;
  }
  const args = node.arguments.map((arg, index) => literalOrName(arg, method.types[index], bindingOf, read));
  const present = types.some(({ optional }) => optional) ? '!' : '';
  return args.includes(undefined)
    ? undefined
    : `${read(entity)}.components.${component}${present}.${identifier.name}(${args.join(', ')})`;
}

/** An argument for a parameter of type `type`: a string or boolean literal, or a name of that type. */
function literalOrName(node, type, bindingOf, read) {
  const want = type?.replace(' | nil', '');
  if (node.type === 'StringLiteral' && want === 'string') {
    const value = stringValue(node);
    return value === undefined ? undefined : JSON.stringify(value);
  }
  if (node.type === 'BooleanLiteral' && want === 'boolean') {
    return String(node.value);
  }
  const binding = want === 'string' ? bindingOf(node) : undefined;
  return binding?.kind === 'string' ? read(binding) : undefined;
}

function entityQuery(node, bindingOf, read) {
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

/** Vector3 methods with a number for a result: Lua name → three.js method and argument count. */
const VECTOR_NUMBERS = new Map([
  ['LengthSq', ['lengthSq', 0]],
  ['Length', ['length', 0]],
  ['Dot', ['dot', 1]],
  ['DistSq', ['distanceToSquared', 1]],
  ['Dist', ['distanceTo', 1]],
]);
/** Lua's Vector3 operators return a new vector; these change the one they are called on, so it is a copy. */
const VECTOR_OPERATORS = new Map([
  ['+', 'add'],
  ['-', 'sub'],
  ['*', 'multiplyScalar'],
  ['/', 'divideScalar'],
]);

/**
 * A number, or with `kind` `vector` a Vector3, as code: names, literals, `+ - * /`, `math` calls and the Vector3 methods,
 * with a hole for each other operand, and one hole for an expression without a known name. `open` says that the code has
 * a hole. `%` and `^` keep theirs: JS `%` takes the sign of the dividend. `bindingOf` and `read` are those of queryCall;
 * `hole(line, type)` writes a hole.
 */
export function valueCode(node, bindingOf, read, hole, kind = 'number') {
  const wrap = ({ code, compound }) => (compound ? `(${code})` : code);
  const combine = (code, operands, compound = false) => ({
    code,
    compound,
    literal: operands.every(operand => operand.literal),
    named: operands.some(operand => operand.named),
    open: operands.some(operand => operand.open),
  });
  const known = (part, want) => {
    const binding = bindingOf(part);
    if (binding?.kind === want) {
      return { code: read(binding), named: true };
    }
    if (part.type === 'LogicalExpression' && part.operator === 'or' && bindingOf(part.left)?.kind === want) {
      const fallback = write(part.right, want);
      return { ...combine(`${bindingOf(part.left).name} ?? ${wrap(fallback)}`, [fallback], true), named: true };
    }
    return want === 'vector' ? vector(part) : number(part);
  };
  const vector = part => {
    if (part.type === 'BinaryExpression' && VECTOR_OPERATORS.has(part.operator)) {
      const left = write(part.left, 'vector');
      const right = write(part.right, '+-'.includes(part.operator) ? 'vector' : 'number');
      // The left operand of a chain is a copy already.
      const copy = part.left.type === 'BinaryExpression' && !left.hole ? left.code : `${wrap(left)}.clone()`;
      return combine(`${copy}.${VECTOR_OPERATORS.get(part.operator)}(${right.code})`, [left, right]);
    }
    if (part.type === 'UnaryExpression' && part.operator === '-') {
      const argument = write(part.argument, 'vector');
      return combine(`${wrap(argument)}.clone().negate()`, [argument]);
    }
    if (methodOf(part) === 'GetNormalized' && part.arguments.length === 0) {
      const receiver = write(part.base.base, 'vector');
      return combine(`${wrap(receiver)}.clone().normalize()`, [receiver]);
    }
    return undefined;
  };
  const number = part => {
    if (part.type === 'NumericLiteral' && Number.isFinite(part.value)) {
      return { code: String(part.value), literal: true };
    }
    if (part.type === 'BinaryExpression' && ARITHMETIC.has(part.operator)) {
      const operands = [part.left, part.right].map(side => write(side, 'number'));
      return combine(`${wrap(operands[0])} ${part.operator} ${wrap(operands[1])}`, operands, true);
    }
    if (part.type === 'UnaryExpression' && part.operator === '-') {
      const argument = write(part.argument, 'number');
      return combine(`-${wrap(argument)}`, [argument], true);
    }
    if (part.type !== 'CallExpression') {
      return undefined;
    }
    if (mathFunction(part)) {
      const operands = part.arguments.map(argument => write(argument, 'number'));
      return combine(`${mathFunction(part)}(${operands.map(({ code }) => code).join(', ')})`, operands);
    }
    if (isRandom(part)) {
      const operands = part.arguments.map(argument => write(argument, 'number'));
      const random = randomNumber(part, operands.map(wrap));
      return random && combine(random.code, operands, random.compound);
    }
    const [method, count] = VECTOR_NUMBERS.get(methodOf(part)) ?? [];
    if (part.arguments.length !== count || valueKind(part.base.base, bindingOf) !== 'vector') {
      return undefined;
    }
    const operands = [part.base.base, ...part.arguments].map(side => write(side, 'vector'));
    const [receiver, ...args] = operands;
    return combine(`${wrap(receiver)}.${method}(${args.map(({ code }) => code).join(', ')})`, operands);
  };
  const write = (part, want) => {
    const actual = valueKind(part, bindingOf);
    const written = actual === undefined || actual === want || actual === 'arithmetic' ? known(part, want) : undefined;
    return written?.literal || written?.named
      ? written
      : { code: hole(part.loc.start.line, want === 'vector' ? 'Vector3' : 'number'), open: true, hole: true };
  };
  return write(node, kind);
}

function methodOf(call) {
  return call.type === 'CallExpression' && call.base.type === 'MemberExpression' && call.base.indexer === ':'
    ? call.base.identifier.name
    : undefined;
}

/** The kind of an expression: that of the name in scope it is, or what its uses in the file settle. */
export function valueKind(node, bindingOf) {
  return bindingOf(node)?.kind ?? nodeKind(node) ?? (isVector(node) ? 'vector' : undefined);
}

/**
 * `self:Method(...)` as a call of the scaffolded class's own method, with a hole for each argument that is not known.
 * `self` is the TS name of the instance, and `methods` maps its methods to their parameters' bindings. Undefined for another call, and for one with more or fewer
 * arguments than the method has parameters, which TS does not accept.
 */
export function ownCall(call, self, methods, bindingOf, read, hole) {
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
      return optional || type === 'unknown' ? 'undefined' : unknown();
    }
    // A parameter that takes a number or a vector.
    if (!kind && type !== 'unknown' && !['number', 'vector'].includes(valueKind(arg, bindingOf))) {
      return unknown();
    }
    const wanted = kind ?? (binding ? undefined : valueKind(arg, bindingOf));
    if (wanted === 'number' || wanted === 'vector') {
      const number = valueCode(arg, bindingOf, read, hole, wanted);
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
    // An entity by a declared type, as SpawnPrefab gives, lists no `methods`: it leaves a hole where some are needed.
    const fits =
      binding &&
      (!kind || (binding.kind === kind && [...(needed ?? []).keys()].every(method => binding.methods?.has(method))));
    return fits ? (optional || !kind ? binding.name : read(binding)) : unknown();
  });
  return { code: `${self}.${base.identifier.name}(${args.join(', ')})`, open };
}
