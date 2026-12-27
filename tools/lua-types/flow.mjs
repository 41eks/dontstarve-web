// Static evidence from the Lua code itself: what each direct call passes, what each local is assigned and what each
// return statement gives. The index compiles each function's AST once into these expression descriptors, which are
// plain data; a walk of the function (visitor.mjs) evaluates them against what the solver (solver.mjs) knows.
//
// A descriptor is one of:
//   { atom, fn? }            a literal type, or a Lua function value (`fn` is its declaration id)
//   { componentResult }      what a method of a component gives at a position ([component, method, position]), by
//                            the component's own Lua file (component-results.mjs)
//   { global }               what calling a global that another file defines returns (globals.mjs)
//   { constant: path }       a field of a table of constants, `TUNING.PIG_HEALTH`: its type when the scripts are loaded
//   { arithmetic: [a, b], operator }  a number, or a vector when an operand is one
//   { netValue: d }          what `d:value()` gives when d holds a net variable (`netvar:<constructor>`)
//   { field: [owner, name] } a field: of a class (`<file>:<Class>`, read and written as `self.name` in its methods),
//                            a list of unknown elements where its uses make it one (table.insert, table.remove, `#`)
//                            and the writes leave it unknown or an empty table
//                            or of the file's entities (`<file>:entity`, `inst.name`), typed by the writes of the file
//   { declared }             a TS type a contract gives an expression
//   { param: [id, i] }       what a parameter holds; { local: [id, key] } a local; { result: [id, i] } a return
//                            value. A read of a parameter or local has `versions`, the assignments that can reach it
//                            (versions.mjs; 0 is a parameter's value on entry, none for every version), and `narrow`,
//                            what the conditions around it narrow it to
//   { member: [d, name] }    the field `name` of the table a parameter or local (d) holds, `data.position`
//   { callResult: callee }   what calling a function a field, parameter or local holds returns (`self.fn(x)`)
//   { table: { fields, items } }  a table constructor
//   { or: [a, b] }, { and: [a, b] }, { items | keys | values: d }  logic and iteration
//   { vectorMethod: [d, type] }  a vector3.lua method's result (`v:Length()`), of that type where d is a vector
//   { entityMethod: [d, type] }  an entity's method's result, or its engine object's, of that type where d is an entity
//   null                     no static type
// A call is { callee, args, multi }: callee is a descriptor or { method: [file, name] } for a component method;
// `multi` marks a final argument that can expand to several values, so missing arguments are not nil. An assignment
// is { key, value, version }: a local's key, or `#<i>` for parameter i that the function assigns.
import { alwaysReturns, walkLua } from '../lua-extractor/lua-source.mjs';
import { angleConstant, childOfGetParent, entityOfGetRotation } from '../lua-extractor/scaffold-js-api.mjs';
import { componentClass, componentMember, entityField } from '../lua-extractor/ts-components.mjs';

import { LIBRARY_RESULTS, NETVAR_VALUES } from './builtins.mjs';
import { classifiedNetvars, isClassified } from './classified.mjs';
import { apiResults, componentFileOf, entity, initializer, receiverResults, worldStateResult } from './contracts.mjs';
import { assignVersions } from './versions.mjs';
import { ONLY_VECTOR, usesOf, VECTOR_RESULTS } from './uses.mjs';

const MAX_DEPTH = 2;
const ARITHMETIC = new Set(['+', '-', '*', '/', '%', '^']);
const COMPARISON = new Set(['==', '~=', '<', '<=', '>', '>=']);

/** The dotted path of a chain of named fields on a global, `TUNING.PIG_HEALTH`; undefined for any other node. */
function globalPath(node) {
  if (node.type === 'Identifier') {
    return node.isLocal ? undefined : node.name;
  }
  const base = node.type === 'MemberExpression' && node.indexer === '.' ? globalPath(node.base) : undefined;
  return base && `${base}.${node.identifier.name}`;
}

/**
 * Record the calls, assignments and returns of each function in `functions` (node → entry) as `entry.flow`, and
 * return what describes any expression node of `chunk` the same way. `source`
 * is the text of `chunk`, which tells a parenthesized call, `(f())`, that gives one value.
 */
/** Literal values, whose type a local that holds one has wherever it is read. */
const LITERALS = new Set(['NumericLiteral', 'StringLiteral', 'BooleanLiteral']);

export function collectFlow(chunk, functions, bindings, source = '', sourceRoot = undefined) {
  // A path the file assigns is no constant there.
  const assigned = new Set();
  walkLua(chunk, node => {
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(variable => assigned.add(globalPath(variable)));
    }
  });
  const assignsConstant = path => assigned.has(path);
  const parameters = new Map();
  const slotOwners = new Map();
  const methods = new Set();
  const byId = new Map();
  for (const [node, entry] of functions) {
    byId.set(entry.id, entry);
    const method = node.identifier?.indexer === ':';
    if (method) {
      methods.add(entry);
    }
    node.parameters
      .filter(param => param.type === 'Identifier')
      .forEach((param, i) => parameters.set(param, [entry.id, i + Number(method)]));
    entry.locals.forEach(slot => slotOwners.set(slot, entry.id));
    entry.flow = { calls: [], assigns: [], returns: [], fields: [], lists: [], keyed: [], uses: [] };
  }
  const ownerOf = binding => parameters.get(binding.value)?.[0] ?? slotOwners.get(binding.slot);
  const { defs, reads } = assignVersions(chunk, functions, bindings, ownerOf);
  /** The versions and narrowing of a read (versions.mjs). */
  function readOf(node) {
    const { versions, narrow } = reads.get(node) ?? {};
    return { ...(versions ? { versions } : {}), ...(narrow ? { narrow } : {}) };
  }
  // Functions a call can name directly: same-file globals by name, and class methods by owner and name.
  const globals = new Map();
  const members = new Map();
  for (const [node, entry] of functions) {
    const { identifier } = node;
    if (identifier?.type === 'Identifier' && !identifier.isLocal) {
      globals.set(identifier.name, globals.has(identifier.name) ? undefined : entry.id);
    }
    if (identifier?.type === 'MemberExpression' && identifier.base.type === 'Identifier') {
      const key = `${identifier.base.name}.${identifier.identifier.name}`;
      members.set(key, members.has(key) ? undefined : entry.id);
    }
  }

  /** The method whose `self` an unbound `self` names: the nearest enclosing colon method. */
  function selfOf(within) {
    let entry = within && functions.get(within);
    while (entry && !methods.has(entry)) {
      entry = entry.parentId && byId.get(entry.parentId);
    }
    return entry && { param: [entry.id, 0] };
  }

  // A colon method's implicit `self` has no binding of its own; a parameter named self does.
  const isMethodSelf = node => node.type === 'Identifier' && node.name === 'self' && !bindings.get(node);
  const fnAtom = entry => ({ atom: `function@${entry.file}:${entry.line}`, fn: entry.id });
  const fnValue = node => fnAtom(functions.get(node));

  /**
   * The owner of `base.name`: the class whose method or constructor names `base` self, or the file's entities.
   * Undefined for any other table.
   */
  function fieldOwner(base, within) {
    if (base.type === 'Identifier' && base.name === 'self') {
      let own;
      for (let entry = within && functions.get(within); entry; entry = entry.parentId && byId.get(entry.parentId)) {
        // `function self:IsReady()` in a constructor is a method of the constructor's class.
        if (entry.owner && entry.owner !== 'self') {
          return `${entry.file}:${entry.owner}`;
        }
        own ??= entry.owner && `${entry.file}:self`;
      }
      if (own) {
        return own;
      }
      // A local function's `self` parameter, `local function SetBoat(self, boat)`, is the instance of the one class
      // the file declares.
      return onlyOwner;
    }
    // `inst.components.combat` in components/combat.lua: an instance of the file's class.
    if (componentOf(base) && fileOf(within) === `components/${componentOf(base)}.lua` && onlyOwner) {
      return onlyOwner;
    }
    return entity(base, bindings) ? `${fileOf(within)}:entity` : undefined;
  }
  /** `X.components.<name>`: the component's name. */
  const componentOf = base =>
    base.type === 'MemberExpression' &&
    base.base.type === 'MemberExpression' &&
    base.base.identifier.name === 'components'
      ? base.identifier.name
      : undefined;
  const owners = new Set(
    [...functions.values()].filter(entry => entry.owner).map(entry => `${entry.file}:${entry.owner}`),
  );
  const onlyOwner = owners.size === 1 ? [...owners][0] : undefined;
  const fileOf = within => (within ? functions.get(within).file : [...functions.values()][0]?.file);

  function describe(node, within, depth = 0) {
    if (!node) {
      return null;
    }
    switch (node.type) {
      case 'NilLiteral':
        return { atom: 'nil' };
      case 'BooleanLiteral':
        return { atom: 'boolean' };
      case 'NumericLiteral':
        return { atom: 'number' };
      case 'StringLiteral':
        return { atom: 'string' };
      case 'FunctionDeclaration':
        return fnValue(node);
      case 'TableConstructorExpression': {
        if (depth >= MAX_DEPTH) {
          return { atom: 'table' };
        }
        const fields = {};
        const items = [];
        for (const field of node.fields) {
          if (field.type === 'TableKeyString') {
            fields[field.key.name] = describe(field.value, within, depth + 1);
          } else if (field.type === 'TableValue') {
            items.push(describe(field.value, within, depth + 1));
          } else {
            return { atom: 'table' };
          }
        }
        return { table: { fields, items } };
      }
      case 'Identifier': {
        if (isMethodSelf(node)) {
          return selfOf(within) ?? null;
        }
        if (!node.isLocal) {
          const id = globals.get(node.name);
          // `PI`, `TWOPI` and the other angle constants are numbers.
          return id ? fnAtom(byId.get(id)) : angleConstant(node) ? { atom: 'number' } : null;
        }
        const value = initializer(node, bindings);
        if (value?.type === 'FunctionDeclaration') {
          return fnValue(value);
        }
        // A local the code never assigns again holds its literal, also where the file's chunk declares it
        // (`local MAX_WANDER_DIST = 20`).
        if (value && value !== node && LITERALS.has(value.type)) {
          return describe(value, within, depth);
        }
        const binding = bindings.get(node);
        const param = binding && parameters.get(binding.value);
        if (param) {
          return { param, ...readOf(node) };
        }
        const owner = binding?.slot && slotOwners.get(binding.slot);
        return owner ? { local: [owner, binding.slot.key], ...readOf(node) } : null;
      }
      case 'MemberExpression': {
        if (entity(node, bindings)) {
          // An entity, by its uses too (`data.target.Transform`): what is required of it still reaches the field or the
          // table it is of.
          const field = node.indexer === '.' && fieldOwner(node.base, within);
          if (field) {
            return { atom: 'EntityScript', field: [field, node.identifier.name] };
          }
          const base = node.indexer === '.' ? describe(node.base, within, depth) : null;
          const held = base && (base.param || base.local || base.member);
          return held ? { atom: 'EntityScript', member: [base, node.identifier.name] } : { atom: 'EntityScript' };
        }
        // A field of a table of constants, `TUNING.PIG_HEALTH`, that the file does not assign.
        const path = globalPath(node);
        if (path && /^[A-Z][A-Z0-9_]*\./.test(path) && !assignsConstant(path)) {
          return { constant: path };
        }
        const state = worldStateResult(node, bindings);
        if (state) {
          return { declared: state };
        }
        // A net variable of a classified entity (classified.mjs), also through a local that holds it.
        const holder = node.indexer === '.' && initializer(node.base, bindings);
        const holderName =
          holder?.type === 'MemberExpression'
            ? holder.identifier.name
            : node.base.type === 'Identifier' && node.base.name;
        const netvar =
          sourceRoot && holderName && isClassified(holderName)
            ? classifiedNetvars(sourceRoot).get(node.identifier.name)
            : undefined;
        if (netvar) {
          return { atom: `netvar:${netvar}` };
        }
        // A component's field: what its TS class declares.
        const component = node.indexer === '.' && componentOf(node.base);
        const own = component && fileOf(within) === `components/${component}.lua` && onlyOwner;
        if (component && !own && componentClass(component)) {
          const { types } = componentMember(component, node.identifier.name) ?? {};
          return types ? { declared: types.join(' | ') } : null;
        }
        const owner = node.indexer === '.' && fieldOwner(node.base, within);
        if (!owner) {
          // A field of the table a parameter or local holds.
          const base = node.indexer === '.' ? describe(node.base, within, depth) : null;
          return base && (base.param || base.local || base.member) ? { member: [base, node.identifier.name] } : null;
        }
        // An entity field the project declares has that type wherever it is written.
        const declared = owner.endsWith(':entity') && entityField(node.identifier.name);
        if (declared) {
          return { declared: declared.type + (declared.optional ? ' | undefined' : '') };
        }
        return { field: [owner, node.identifier.name] };
      }
      case 'CallExpression': {
        // `x.entity:GetParent()` is an entity; `x.Transform:GetRotation()` its rotation in degrees.
        if (entity(node, bindings) || childOfGetParent(node)) {
          return { atom: 'EntityScript' };
        }
        if (entityOfGetRotation(node)) {
          return { atom: 'number' };
        }
        const callee = calleeOf(node, within);
        if (callee?.fn) {
          return { result: [callee.fn, 0] };
        }
        const types = apiResults(node, bindings);
        if (types) {
          return { declared: types[0] };
        }
        const component = componentCall(node, 0);
        if (component) {
          return component;
        }
        // `x:GetPosition()` gives a vector; a vector3.lua method's result is known once its receiver is a vector.
        if (node.base.type === 'MemberExpression' && node.base.indexer === ':') {
          if (node.base.identifier.name === 'GetPosition' && !node.arguments.length) {
            return { atom: 'Vector3' };
          }
          const result = VECTOR_RESULTS.get(node.base.identifier.name);
          // A method only a vector has: its receiver is one (`(a - b):LengthSq()`).
          if (result && ONLY_VECTOR.has(node.base.identifier.name)) {
            return { declared: result };
          }
          const receiver = result && describe(node.base.base, within, depth);
          if (receiver) {
            return { vectorMethod: [receiver, result] };
          }
          // A method of what may be an entity, or of its engine object (`self.target.sg:HasStateTag(x)`): what TS
          // declares, once the solution makes it an entity.
          const method = node.base.identifier.name;
          const handle = node.base.base;
          const owned = handle.type === 'MemberExpression' && handle.indexer === '.';
          for (const [held, of] of [
            [handle, 'EntityScript'],
            ...(owned ? [[handle.base, handle.identifier.name]] : []),
          ]) {
            const types = receiverResults(of, method, node.arguments.length);
            const desc = types && describe(held, within, depth);
            if (desc) {
              return { entityMethod: [desc, types[0]] };
            }
          }
        }
        const path = globalPath(node.base);
        if (LIBRARY_RESULTS.has(path)) {
          return { declared: LIBRARY_RESULTS.get(path) };
        }
        if (NETVAR_VALUES.has(path)) {
          return { atom: `netvar:${path}` };
        }
        // A function a field, parameter or local holds: what it returns.
        if (callee && !callee.method) {
          return { callResult: callee };
        }
        // `x:value()` of a net variable: what its constructor holds.
        if (
          node.base.type === 'MemberExpression' &&
          node.base.indexer === ':' &&
          node.base.identifier.name === 'value'
        ) {
          return { netValue: describe(node.base.base, within, depth) };
        }
        // A global another file defines: a class or a global function (globals.mjs).
        return node.base.type === 'Identifier' && !node.base.isLocal ? { global: node.base.name } : null;
      }
      case 'BinaryExpression':
        if (ARITHMETIC.has(node.operator)) {
          return {
            arithmetic: [describe(node.left, within, depth), describe(node.right, within, depth)],
            operator: node.operator,
          };
        }
        if (node.operator === '..') {
          return { atom: 'string' };
        }
        return COMPARISON.has(node.operator) ? { atom: 'boolean' } : null;
      case 'UnaryExpression':
        // `-v` of a vector is a vector; `#t` a number, `not x` a boolean.
        if (node.operator === '-') {
          return { arithmetic: [describe(node.argument, within, depth)], operator: '-' };
        }
        return { atom: node.operator === 'not' ? 'boolean' : 'number' };
      case 'LogicalExpression':
        return { [node.operator]: [describe(node.left, within, depth), describe(node.right, within, depth)] };
      default:
        return null;
    }
  }

  /** What a component's method gives at a result position by the component's own file, for one TS does not declare. */
  function componentCall(call, position) {
    const component = call.base.indexer === ':' ? componentFileOf(call.base.base, bindings) : undefined;
    const method = component && call.base.identifier.name;
    if (!method) {
      return undefined;
    }
    const file = `components/${component}.lua`;
    // A method of this very file is a function the solution types.
    return byId.values().next().value?.file === file
      ? position === 0
        ? { callResult: { method: [file, method] } }
        : undefined
      : { componentResult: [component, method, position] };
  }

  /** What a call invokes: a function value, a same-file method of `self` or of a class, or a component method. */
  function calleeOf(call, within) {
    const { base } = call;
    if (base.type === 'Identifier') {
      return describe(base, within);
    }
    if (base.type !== 'MemberExpression') {
      return null;
    }
    const method = base.identifier.name;
    const receiver = base.base;
    // A function in a field, `self.fn(x)` or `inst.fn(x)`: what the field holds.
    const held = () => {
      const value = base.indexer === '.' ? describe(base, within) : null;
      return value && (value.field || value.member) ? value : null;
    };
    if (isMethodSelf(receiver)) {
      const self = selfOf(within);
      const owner = self && byId.get(self.param[0]).owner;
      const id = owner && members.get(`${owner}.${method}`);
      return id ? { fn: id } : held();
    }
    if (receiver.type === 'Identifier' && receiver.isLocal && base.indexer === '.') {
      const id = members.get(`${receiver.name}.${method}`);
      return id ? { fn: id } : held();
    }
    if (
      base.indexer === ':' &&
      receiver.type === 'MemberExpression' &&
      receiver.base.type === 'MemberExpression' &&
      receiver.base.identifier.name === 'components'
    ) {
      // Only an entity has a `components` table, whatever names it.
      return { method: [`components/${receiver.identifier.name}.lua`, method] };
    }
    return held();
  }

  /**
   * Whether `node` is wrapped in parentheses, which the parser drops: `(f())` gives only f's first value. Parentheses
   * after a name, call or index are an argument list (`g(f())`), not a wrap.
   */
  const parenthesized = node => {
    const before = /(\S*)\s*\(\s*$/.exec(source.slice(0, node.range[0]));
    const word = before?.[1].match(/[\w\])'"]+$/)?.[0];
    const keyword = /^(return|and|or|not|in|then|do|else|elseif|until)$/;
    return Boolean(before) && (!word || keyword.test(word)) && /^\s*\)/.test(source.slice(node.range[1]));
  };
  const multi = node =>
    ['CallExpression', 'StringCallExpression', 'VarargLiteral'].includes(node?.type) && !parenthesized(node);
  // The function each node is in, for describing any expression of the file afterwards.
  const withinOf = new Map();
  walkLua(chunk, (node, within) => {
    withinOf.set(node, within);
    const entry = within && functions.get(within);
    // What the node's uses require of the expressions it uses (uses.mjs).
    if (entry) {
      for (const use of usesOf(node, sourceRoot, bindings)) {
        const line = node.loc.start.line;
        if (use.same) {
          const same = use.same.map(side => describe(side, within));
          if (same.every(Boolean)) {
            entry.flow.uses.push({ same, line });
          }
        } else {
          const desc = describe(use.node, within);
          if (desc) {
            entry.flow.uses.push({ desc, type: use.type, line });
          }
        }
      }
    }
    if (node.type === 'CallExpression' && entry) {
      const callee = calleeOf(node, within);
      if (callee) {
        const args = node.arguments.map(arg => describe(arg, within));
        if (node.base.indexer === ':') {
          args.unshift(describe(node.base.base, within));
        }
        const last = node.arguments.at(-1);
        const tail = last?.type === 'CallExpression' ? calleeOf(last, within)?.fn : undefined;
        entry.flow.calls.push({
          callee,
          args,
          multi: multi(last),
          ...(tail ? { tail } : {}),
          line: node.loc.start.line,
        });
      }
    }
    // A field that table.insert or table.remove changes, or whose length is taken, is a list.
    const listed =
      node.type === 'CallExpression' && ['table.insert', 'table.remove'].includes(globalPath(node.base))
        ? node.arguments[0]
        : node.type === 'UnaryExpression' && node.operator === '#'
          ? node.argument
          : undefined;
    const listOwner = listed?.type === 'MemberExpression' && listed.indexer === '.' && fieldOwner(listed.base, within);
    if (listOwner && entry) {
      entry.flow.lists.push([listOwner, listed.identifier.name]);
    }
    // A field whose table has a named key (`self.keyed.name`, `self.keyed["name"]`) is no list.
    const keyed =
      (node.type === 'MemberExpression' && node.indexer === '.') ||
      (node.type === 'IndexExpression' && node.index.type === 'StringLiteral')
        ? node.base
        : undefined;
    const keyedOwner = keyed?.type === 'MemberExpression' && keyed.indexer === '.' && fieldOwner(keyed.base, within);
    if (keyedOwner && entry) {
      entry.flow.keyed.push([keyedOwner, keyed.identifier.name]);
    }
    if (node.type === 'AssignmentStatement' && entry) {
      node.variables.forEach((variable, i) => {
        const owner =
          variable.type === 'MemberExpression' && variable.indexer === '.' && fieldOwner(variable.base, within);
        if (owner) {
          // A later variable takes a final call's next result, or nil; as for locals, only a known call types it.
          const value = i < node.init.length ? describe(node.init[i], within) : null;
          entry.flow.fields.push({ field: [owner, variable.identifier.name], value, line: variable.loc.start.line });
        }
      });
    }
    if ((node.type === 'LocalStatement' || node.type === 'AssignmentStatement') && entry) {
      const last = node.init.at(-1);
      const callee = last?.type === 'CallExpression' ? calleeOf(last, within) : null;
      node.variables.forEach((variable, i) => {
        const binding = bindings.get(variable);
        const param = binding && parameters.get(binding.value);
        const owner = param?.[0] ?? (binding?.slot && slotOwners.get(binding.slot));
        if (!owner) {
          return;
        }
        // Lua expands only the final call: a later variable takes its next result, from the function or the TS
        // contract of an engine call (`local x, y, z = inst.Transform:GetWorldPosition()`).
        const offset = i - (node.init.length - 1);
        const declared =
          i >= node.init.length && !callee?.fn && multi(last) ? apiResults(last, bindings)?.[offset] : undefined;
        const further =
          i >= node.init.length && !callee?.fn && !declared && multi(last) && last.type === 'CallExpression'
            ? componentCall(last, offset)
            : undefined;
        const value =
          i < node.init.length
            ? describe(node.init[i], within)
            : callee?.fn
              ? { result: [callee.fn, offset] }
              : declared
                ? { declared }
                : further
                  ? further
                  : multi(last)
                    ? null
                    : { atom: 'nil' };
        // A closure can assign a local of an enclosing function: the evidence belongs to the local's owner.
        const key = param ? `#${param[1]}` : binding.slot.key;
        byId.get(owner).flow.assigns.push({ key, value, version: defs.get(variable), line: variable.loc.start.line });
      });
    }
    if (node.type === 'FunctionDeclaration' && node.isLocal && entry) {
      const slot = bindings.get(node.identifier)?.slot;
      const owner = slot && slotOwners.get(slot);
      if (owner) {
        byId.get(owner).flow.assigns.push({
          key: slot.key,
          value: fnValue(node),
          version: defs.get(node.identifier),
          line: node.loc.start.line,
        });
      }
    }
    if ((node.type === 'ForGenericStatement' || node.type === 'ForNumericStatement') && entry) {
      const iterator = node.iterators?.[0];
      const over =
        iterator?.type === 'CallExpression' && iterator.base.type === 'Identifier' && !iterator.base.isLocal
          ? iterator.base.name
          : undefined;
      const table = iterator?.arguments?.[0] && describe(iterator.arguments[0], within);
      const variables = node.type === 'ForNumericStatement' ? [node.variable] : node.variables;
      variables.forEach((variable, i) => {
        const slot = bindings.get(variable)?.slot;
        const owner = slot && slotOwners.get(slot);
        let value = null;
        if (node.type === 'ForNumericStatement') {
          value = { atom: 'number' };
        } else if (over === 'ipairs' && table) {
          value = i === 0 ? { atom: 'number' } : { items: table };
        } else if (over === 'pairs' && table) {
          value = i === 0 ? { keys: table } : { values: table };
        }
        if (owner) {
          // Every assignment is a version, also one without a static type.
          byId
            .get(owner)
            .flow.assigns.push({ key: slot.key, value, version: defs.get(variable), line: node.loc.start.line });
        }
      });
    }
    if (node.type === 'ReturnStatement' && entry) {
      const values = node.arguments.map(arg => describe(arg, within));
      const last = node.arguments.at(-1);
      const callee = last?.type === 'CallExpression' ? calleeOf(last, within) : null;
      entry.flow.returns.push({
        values,
        ...(callee?.fn ? { tail: callee.fn } : {}),
        multi: multi(last),
        line: node.loc.start.line,
      });
    }
  });
  // A body that can reach its end returns no values there.
  for (const [node, entry] of functions) {
    if (!alwaysReturns(node.body)) {
      entry.flow.returns.push({ values: [], multi: false, line: node.loc.end.line });
    }
  }
  return node => describe(node, withinOf.get(node));
}
