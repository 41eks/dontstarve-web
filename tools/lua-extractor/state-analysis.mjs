import { basename } from 'node:path';
import { childNodes, parseLua, stringValue } from './lua-eval.mjs';
import { luaFunctionName, luaFunctionNames, luaText, walkLua } from './lua-source.mjs';
import {
  componentName,
  derivedRead,
  isEngineField,
  luaModule,
  luaModuleFunction,
  networkReceiver,
  receiverAPI,
  recordField,
  stateField,
} from './state-api.mjs';

const entity = { receiver: 'EntityScript' };
const unknown = { kind: 'unknown' };
const nil = { kind: 'temporary' };
const temporary = { kind: 'temporary' };
/** A function value: a local function, or a function expression. */
const luaFunction = { kind: 'temporary', valueType: 'function' };
const component = owner => ({ receiver: 'component', owner });
function inputs(values) {
  const names = [...new Set(values.flatMap(value => value.inputs ?? (value.owner ? [value.owner] : [])))];
  return names.length ? { inputs: names } : {};
}
const snapshot = owner => ({ kind: 'snapshot', owner });
function typeOf(value) {
  const { valueType, unit } = value ?? {};
  return { ...(valueType ? { valueType } : {}), ...(unit ? { unit } : {}) };
}
const numeric = { valueType: 'number' };
const boolean = { valueType: 'boolean' };
function operatorType(op, left, right) {
  if (['==', '~=', '<', '>', '<=', '>=', 'not'].includes(op)) {
    return boolean;
  }
  if (op === '..') {
    return { valueType: 'string' };
  }
  if (left.valueType !== 'number' || (right && right.valueType !== 'number')) {
    return {};
  }
  const a = left.unit,
    b = right?.unit;
  if (!right) {
    return typeOf(left);
  }
  if (!a && !b) {
    return numeric;
  }
  if (op === '*' && a === b && ['dst', 'world'].includes(a)) {
    return { ...numeric, unit: a + '²' };
  }
  if (['+', '-'].includes(op) && a === b) {
    return typeOf(left);
  }
  if (op === '*' && (!a || !b)) {
    return { ...numeric, unit: a ?? b };
  }
  if (op === '/' && !b) {
    return typeOf(left);
  }
  if (op === '/' && a === b) {
    return numeric;
  }
  return numeric;
}
const entityNames = new Set([
  'inst',
  'deployer',
  'smotherer',
  'target',
  'doer',
  'source',
  'owner',
  'player',
  'attacker',
  'fx',
]);

/** Static use sites, in source order. Keep the node index separate from the serializable report. */
export function analyzeState(source, file, chunk = parseLua(source)) {
  const names = luaFunctionNames(source, chunk);
  let className = file.startsWith('components/')
    ? basename(file, '.lua').replace(/(^|_)(\w)/g, (_, prefix, letter) => letter.toUpperCase())
    : undefined;
  const constructors = new Map();
  for (const statement of chunk.body) {
    const call = statement.init?.[0] ?? statement.arguments?.[0];
    if (call?.type === 'CallExpression' && call.base.name === 'Class') {
      const ctor = call.arguments.find(arg => arg.type === 'FunctionDeclaration');
      if (ctor) {
        const declared = statement.variables?.[0]?.name;
        // Keep helper parameters and inst.components.<id> on the same owner as AOECharging etc.
        if (declared && className && declared.replaceAll('_', '').toLowerCase() === className.toLowerCase()) {
          className = declared;
        }
        constructors.set(ctor, declared ?? className);
      }
    }
  }

  // Resolve component-held handles across callbacks only when the non-nil assignments agree.
  const handles = new Map();
  let collecting = true;
  const sites = [];
  const index = new WeakMap();
  const facts = new WeakMap();
  const bindings = new WeakMap();
  function record(node, scope, info) {
    if (collecting) {
      return;
    }
    const { line, column } = node.loc.start;
    const site = { line, column: column + 1, within: scope.within, expression: luaText(source, node), ...info };
    sites.push(site);
    index.set(node, site);
    return site;
  }

  // A nested block shares outer bindings, but declarations only shadow in its own map.
  // An outer reassignment on a possible branch invalidates the alias after the branch.
  function nested(scope, fn) {
    return {
      bindings: new Map(scope.bindings),
      fn: fn ?? scope.fn,
      within: fn ? luaFunctionName(source, fn, names) : scope.within,
    };
  }
  function bind(scope, name, value, site) {
    scope.bindings.set(name, { scope, value, site });
  }
  function lookup(node, scope) {
    const binding = scope.bindings.get(node.name);
    if (binding) {
      if (binding.scope.fn !== scope.fn && binding.site) {
        binding.site.captured = true;
      }
      if (!collecting && binding.site) {
        bindings.set(node, binding.site);
      }
      return binding.value;
    }
    if (node.name === 'TheWorld') {
      return entity;
    }
    if (node.name === 'TheSim' || node.name === 'TheNet') {
      return { receiver: node.name };
    }
    return unknown;
  }

  function visitFunction(fn, outer) {
    const scope = nested(outer, fn);
    const id = fn.identifier;
    const owner = constructors.get(fn) ?? id?.base?.name ?? className;
    if (id?.indexer === ':') {
      bind(scope, 'self', owner === 'EntityScript' ? entity : component(owner ?? 'self'));
    }
    for (const { name } of fn.parameters) {
      if (name === 'self' && owner) {
        bind(scope, name, component(owner));
      } else if (name) {
        bind(scope, name, entityNames.has(name) ? entity : unknown);
      }
    }
    block(fn.body, scope);
  }

  function field(node, scope, access, value) {
    const base = expression(node.base, scope);
    const name = node.identifier?.name ?? stringValue(node.index);
    if (name === undefined) {
      expression(node.index, scope);
      return base.receiver === 'entities' ? entity : unknown;
    }
    if (base.receiver === 'module') {
      const fn = luaModuleFunction(base.module, name);
      return fn ? { receiver: 'module-function', module: base.module, name, fn } : unknown;
    }
    if (base.receiver === 'record') {
      const valueType = node.type === 'MemberExpression' ? recordField(base.record, name) : undefined;
      // A field of a record that may be nil reads through `?.`.
      return valueType ? { ...temporary, valueType, recordField: true, optionalBase: base.optional } : unknown;
    }
    if (base.receiver === 'components') {
      return component(name === basename(file, '.lua') && className ? className : componentName(name));
    }
    // A named DST handle also identifies the receiver on loop variables such as v.AnimState.
    if (base.receiver === 'EntityScript' || base === unknown || base.kind === 'snapshot') {
      if (isEngineField(name) || name === 'Network' || name === 'sg') {
        return { receiver: name };
      }
      if (name === 'components') {
        return { receiver: 'components' };
      }
    }
    if (base.receiver !== 'component' && base.receiver !== 'EntityScript') {
      return unknown;
    }
    const owner = (base.owner ?? 'EntityScript') + '.' + name;
    const mapping = stateField(owner);
    record(node, scope, { kind: 'lua-retained', owner, access, ...typeOf(mapping), ...(value ? inputs([value]) : {}) });
    if (name === 'inst' && base.receiver === 'component') {
      return entity;
    }
    if (collecting && access === 'write' && value !== nil) {
      const receiver = value?.receiver;
      handles.set(owner, !handles.has(owner) || handles.get(owner) === receiver ? receiver : undefined);
    }
    const receiver = handles.get(owner);
    // Restrict shared EntityScript field inference to confirmed network constructors.
    if (
      !collecting &&
      receiver &&
      (base.receiver === 'component' || receiver === 'netvar' || receiver === 'net_event')
    ) {
      return { receiver };
    }
    return { ...snapshot(owner), ...typeOf(mapping) };
  }

  function call(node, scope) {
    const method = node.base.indexer === ':' ? node.base.identifier.name : undefined;
    const base = expression(method ? node.base.base : node.base, scope);
    const args = Array.isArray(node.arguments) ? node.arguments : [node.arguments ?? node.argument];
    const values = args.map(arg => expression(arg, scope));
    if (!method) {
      if (base.receiver === 'module-function') {
        const { module, name, fn } = base;
        record(node, scope, {
          kind: 'module',
          access: 'call',
          api: module + '.' + name,
          tsOwner: fn.tsName + ' (' + fn.path + ')',
          ...inputs(values),
        });
        return {
          ...temporary,
          receiver: 'record',
          owner: module + '.' + name,
          record: fn.record,
          optional: fn.optional,
          ...inputs(values),
        };
      }
      if (
        node.base.type === 'Identifier' &&
        node.base.name === 'require' &&
        !scope.bindings.has('require') &&
        luaModule(stringValue(args[0]))
      ) {
        return { receiver: 'module', module: stringValue(args[0]) };
      }
      if (
        node.base.type === 'MemberExpression' &&
        node.base.base.name === 'math' &&
        !scope.bindings.has('math') &&
        ['min', 'max', 'abs', 'ceil', 'floor', 'sqrt'].includes(node.base.identifier.name)
      ) {
        const unit =
          node.base.identifier.name !== 'sqrt' && values.length && values.every(v => v.unit === values[0].unit)
            ? values[0].unit
            : undefined;
        return { ...temporary, ...numeric, unit, ...inputs(values) };
      }
      if (node.base.type === 'Identifier' && !scope.bindings.has(node.base.name)) {
        const receiver = networkReceiver(node.base.name);
        if (receiver) {
          return { receiver };
        }
        if (['SpawnPrefab', 'CreateEntity'].includes(node.base.name)) {
          return entity;
        }
        if (['ipairs', 'pairs'].includes(node.base.name) && values[0]?.receiver === 'entities') {
          return { receiver: 'iterator' };
        }
      }
      return unknown;
    }
    if (base.receiver === 'TheSim' && method === 'FindEntities') {
      return { receiver: 'entities' };
    }
    const info = receiverAPI(base, method);
    const api =
      (base.receiver === 'component' ? base.owner : (base.receiver ?? luaText(source, node.base.base))) + ':' + method;

    const { result, kind, owner, access, tsOwner, note } = info ?? unknown;
    record(node, scope, {
      kind,
      owner,
      tsOwner,
      ...(note ? { note } : {}),
      ...typeOf(result),
      access: access ?? 'call',
      api,
      ...inputs(values),
    });
    if (info?.access === 'read' || result?.valueType) {
      return { ...snapshot(info.owner), ...result };
    }
    return result ?? unknown;
  }

  function expression(node, scope) {
    const value = evaluate(node, scope);
    if (!collecting && node) {
      facts.set(node, value);
    }
    return value;
  }
  function evaluate(node, scope) {
    if (!node) {
      return unknown;
    }
    switch (node.type) {
      case 'Identifier':
        return lookup(node, scope);
      case 'NumericLiteral':
        return { ...temporary, ...numeric };
      case 'BooleanLiteral':
        return { ...temporary, ...boolean };
      case 'StringLiteral':
        return { ...temporary, valueType: 'string' };
      case 'NilLiteral':
        return nil;
      case 'BinaryExpression':
      case 'UnaryExpression': {
        const values = childNodes(node).map(child => expression(child, scope));
        return { ...temporary, ...inputs(values), ...operatorType(node.operator, ...values) };
      }
      case 'LogicalExpression': {
        const left = expression(node.left, scope);
        const right = expression(node.right, scope);
        const read = derivedRead(node, right.owner);
        if (read) {
          return { ...temporary, ...typeOf(right), ...inputs([left, right]), read };
        }
        // `record and record.field or default`: the field unless the record or the field is nil, as `?.` and `??` read
        // it. A boolean field could be false, which `??` would keep, so only other value types qualify.
        const guarded = node.left.type === 'LogicalExpression' && left.guardedField;
        if (
          node.operator === 'or' &&
          guarded &&
          right.valueType &&
          guarded.replace(' | undefined', '') === right.valueType
        ) {
          return { ...temporary, valueType: right.valueType, ...inputs([left, right]), nilDefault: true };
        }
        if (
          node.operator === 'and' &&
          left.receiver === 'record' &&
          right.recordField &&
          !right.valueType.includes('boolean') &&
          node.left.type === 'Identifier' &&
          node.right.type === 'MemberExpression' &&
          node.right.base.type === 'Identifier' &&
          node.right.base.name === node.left.name
        ) {
          return { ...temporary, ...inputs([left, right]), guardedField: right.valueType };
        }
        // Lua's guarded value: predicate and value or nil.
        if (node.operator === 'and') {
          // A guard can return false or nil, so its value need not have the RHS type.
          if (right.receiver || (right.valueType === 'boolean' && left.valueType === 'boolean')) {
            return right;
          }
          return { ...temporary, ...inputs([left, right]) };
        }
        if (left.valueType === 'boolean' && right.valueType === 'boolean') {
          return { ...temporary, ...boolean, ...inputs([left, right]) };
        }
        if (
          (right === nil && left.receiver) ||
          (left.receiver && left.receiver === right.receiver && left.owner === right.owner)
        ) {
          return left;
        }
        return { ...temporary, ...inputs([left, right]) };
      }
      case 'MemberExpression':
      case 'IndexExpression':
        return field(node, scope, 'read');
      case 'CallExpression':
      case 'StringCallExpression':
      case 'TableCallExpression':
        return call(node, scope);
      case 'FunctionDeclaration':
        visitFunction(node, scope);
        return luaFunction;
      case 'TableKeyString':
        return expression(node.value, scope);
      default:
        for (const child of childNodes(node)) {
          expression(child, scope);
        }
        return temporary;
    }
  }

  function assign(node, scope) {
    // Evaluate the complete RHS before introducing locals (local inst = inst, parallel swaps).
    const values = node.init.map(value => expression(value, scope));
    node.variables.forEach((variable, i) => {
      let value = values[i] ?? unknown;
      const last = node.init.at(-1);
      // A single Lua binding takes the first result. Only the final RHS expands.
      if (
        value.arity ||
        (i >= values.length && last?.type === 'CallExpression' && i - values.length + 1 < values.at(-1)?.arity)
      ) {
        value = { ...(i >= values.length ? values.at(-1) : value), valueType: 'number', arity: undefined };
      }
      if (variable.type !== 'Identifier') {
        field(variable, scope, 'write', value);
        return;
      }
      const local = node.type === 'LocalStatement';
      const previous = scope.bindings.get(variable.name);
      if (!local && !previous) {
        return;
      }
      const site = record(variable, scope, {
        kind: value.kind ?? 'alias',
        ...typeOf(value),
        owner: value.owner ?? value.receiver,
        ...(value.inputs ? { inputs: value.inputs } : {}),
        access: local ? 'bind' : 'assign',
      });
      if (!local && previous.site) {
        previous.site.reassigned = true;
        bindings.set(variable, previous.site);
      }
      if (!local && previous.scope.fn !== scope.fn && previous.site) {
        previous.site.captured = true;
      }
      if (!local && previous.scope !== scope) {
        previous.value = unknown;
      }
      bind(scope, variable.name, value, local ? site : previous.site);
    });
  }

  function block(body, scope) {
    for (const node of body) {
      switch (node.type) {
        case 'LocalStatement':
        case 'AssignmentStatement':
          assign(node, scope);
          break;
        case 'FunctionDeclaration':
          if (node.isLocal) {
            bind(scope, node.identifier.name, luaFunction);
          }
          visitFunction(node, scope);
          break;
        case 'IfStatement':
          for (const clause of node.clauses) {
            expression(clause.condition, scope);
            block(clause.body, nested(scope));
          }
          break;
        case 'ForGenericStatement':
        case 'ForNumericStatement':
        case 'WhileStatement':
        case 'RepeatStatement':
        case 'DoStatement': {
          const inner = nested(scope);
          if (node.type === 'ForGenericStatement') {
            const [iterator] = node.iterators.map(item => expression(item, scope));
            node.variables.forEach((v, i) =>
              bind(inner, v.name, i === 1 && iterator.receiver === 'iterator' ? entity : unknown),
            );
          } else if (node.type === 'ForNumericStatement') {
            for (const bound of [node.start, node.end, node.step]) {
              expression(bound, scope);
            }
            bind(inner, node.variable.name, temporary);
          } else if (node.type === 'WhileStatement') {
            expression(node.condition, scope);
          }
          block(node.body, inner);
          if (node.type === 'RepeatStatement') {
            expression(node.condition, inner);
          }
          break;
        }
        default:
          expression(node, scope);
      }
    }
  }
  const scan = () => block(chunk.body, { bindings: new Map(), within: 'main chunk' });
  scan();
  collecting = false;
  scan();
  sites.sort((a, b) => a.line - b.line || a.column - b.column);
  function hints(node) {
    const lines = new Set();
    walkLua(node, child => {
      const site = index.get(child);
      if (!site || (site.kind === 'temporary' && !site.inputs && !site.captured)) {
        return;
      }
      const { kind, access, owner, api, tsOwner } = site;
      const local = access === 'bind' || access === 'assign';
      const name = local ? site.expression : (owner ?? api);
      const details = local && owner ? ' ← ' + owner : site.inputs ? ' ← ' + site.inputs.join(', ') : '';
      const ts = tsOwner ? ' → ' + tsOwner : '';
      const note = site.note ? ' (' + site.note + ')' : '';
      const capture = site.captured ? ' (captured)' : '';
      lines.add(`// State: ${kind} ${access} ${name}${details}${ts}${capture}${note}`.replace(/\s+/g, ' '));
    });
    return [...lines];
  }
  return {
    file,
    sites,
    hints,
    site: node => index.get(node),
    fact: node => facts.get(node),
    binding: node => bindings.get(node),
  };
}

/** The same AST nodes must be used for the scan and the per-hole lookups. */
export function scaffoldState(source, file, chunk, { stateHints, stateDrafts }) {
  if (!stateHints && !stateDrafts) {
    return undefined;
  }
  return { ...analyzeState(source, file, chunk), strict: stateDrafts };
}
