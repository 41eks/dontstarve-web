import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';

import { persistRegistrations } from './config-helpers.mjs';
import { scalarFields } from './event-types.mjs';
import { entityFlow } from './entity-flow.mjs';
import { walkLua } from './lua-source.mjs';
import { queryCall } from './scaffold-types.mjs';
import { variableOf } from './type-solver.mjs';

const slots = new Set(persistRegistrations('PrefabInstance').map(rule => rule.name));
const moduleRoot = new URL('../../packages/prefab/src/', import.meta.url);
function parseModule(path) {
  return ts.createSourceFile(path.href, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest);
}

let fields;
function persistFields() {
  if (!fields) {
    const source = parseModule(new URL('saveRecord.ts', moduleRoot));
    const data = source.statements.find(
      node => ts.isInterfaceDeclaration(node) && node.name.text === 'EntityPersistData',
    );
    fields = scalarFields(data.members);
  }
  return fields;
}

// A file may export several entities. Match the literal Prefab id, preserving the actual TS capitalization.
function instanceOf(file, id) {
  const module = /^prefabs\/([\w-]+)\.lua$/.exec(file)?.[1];
  if (!module || !id) {
    return undefined;
  }
  const path = new URL(module + '.ts', moduleRoot);
  if (!existsSync(path)) {
    return undefined;
  }
  const key = name => name.replaceAll('_', '').toLowerCase();
  const matches = parseModule(path).statements.filter(
    node =>
      ts.isClassDeclaration(node) &&
      node.name &&
      !node.typeParameters &&
      node.modifiers?.some(token => token.kind === ts.SyntaxKind.ExportKeyword) &&
      !node.modifiers.some(token => token.kind === ts.SyntaxKind.DefaultKeyword) &&
      node.heritageClauses?.some(
        clause =>
          clause.token === ts.SyntaxKind.ExtendsKeyword &&
          ['PrefabInstance', 'ItemEntity'].includes(clause.types[0].expression.text),
      ) &&
      [id, id + 'Instance', id + 'Entity'].some(candidate => key(node.name.text) === key(candidate)),
  );
  return matches.length === 1 ? { name: matches[0].name.text, from: './' + module } : undefined;
}

function globalCall(node, name) {
  return (
    node?.type === 'CallExpression' && node.base.type === 'Identifier' && !node.base.isLocal && node.base.name === name
  );
}

/**
 * What is known of the first parameter of each local function: the class of the entity, when every caller passes one of
 * the same class (entity-flow.mjs), and the `slot` that calls it, for an entity field such as OnSave or a listener.
 */
export function prefabCallbacks(chunk, file, listenerSources, luaRoot) {
  const functions = new Map();
  const created = new Set();
  const registrations = new Map();
  const reassigned = new Set();
  const otherUses = new Set();
  walkLua(chunk, (node, within, parent) => {
    if (node.type === 'FunctionDeclaration' && node.identifier) {
      if (node.isLocal) {
        functions.set(variableOf(node.identifier), node);
      } else {
        reassigned.add(variableOf(node.identifier));
      }
    }
    if (node.type === 'LocalStatement') {
      node.variables.forEach((variable, index) => {
        const init = node.init[index];
        if (globalCall(init, 'CreateEntity')) {
          created.add(variableOf(variable));
        } else if (init?.type === 'FunctionDeclaration') {
          functions.set(variableOf(variable), init);
        }
      });
    }
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(target => reassigned.add(variableOf(target)));
    }
    const id = variableOf(node);
    if (id === undefined || !functions.has(id)) {
      return;
    }
    const target = parent.type === 'AssignmentStatement' ? parent.variables[parent.init.indexOf(node)] : undefined;
    if (target?.type === 'MemberExpression' && slots.has(target.identifier.name)) {
      const uses = registrations.get(id) ?? [];
      uses.push({ receiver: variableOf(target.base), slot: target.identifier.name });
      registrations.set(id, uses);
    } else if (parent.identifier !== node && !parent.variables?.includes(node)) {
      otherUses.add(id);
    }
  });

  const flow = entityFlow(chunk, { slots, luaRoot });
  const classes = new Map();
  const classOf = id => {
    if (!classes.has(id)) {
      classes.set(id, instanceOf(file, id));
    }
    return classes.get(id);
  };
  const callbacks = new Map();
  for (const [id, fn] of functions) {
    const [first] = fn.parameters;
    if (reassigned.has(id) || first?.type !== 'Identifier' || reassigned.has(variableOf(first))) {
      continue;
    }
    const [owner, ...others] = (flow.prefabsOf(variableOf(first)) ?? []).map(classOf);
    const instance = owner && others.every(other => other?.name === owner.name) ? owner : undefined;
    const uses = registrations.get(id);
    const data = fn.parameters[1];
    const saved =
      uses &&
      !otherUses.has(id) &&
      uses.every(({ receiver, slot }) => created.has(receiver) && !reassigned.has(receiver) && slot === uses[0].slot) &&
      (!data || (data.type === 'Identifier' && !reassigned.has(variableOf(data))));
    const slot = saved ? uses[0].slot : listenerSources.has(fn) ? 'ListenForEvent' : undefined;
    if (instance || slot) {
      callbacks.set(fn, { instance, slot });
    }
  }
  return callbacks;
}

export function bindPrefabCallback(scope, parameters, callback) {
  const [inst, data] = parameters;
  const owner = scope.get(inst?.name);
  if (owner) {
    owner.kind = 'entity';
    owner.type = callback.instance?.name ?? 'PrefabInstance';
    owner.optional = false;
  }
  const record = scope.get(data?.name);
  if (record && slots.has(callback.slot)) {
    scope.set(data.name, {
      name: record.name,
      kind: 'persist',
      type: 'EntityPersistData',
      fields: persistFields(),
      slot: callback.slot,
    });
  }
}

/** Optional booleans saved as true or nil must disappear from the record when false. */
export function saveFlag(target, value, bindingOf, read) {
  if (
    target.type !== 'MemberExpression' ||
    value.type !== 'LogicalExpression' ||
    value.operator !== 'or' ||
    value.right.type !== 'NilLiteral'
  ) {
    return undefined;
  }
  const data = bindingOf(target.base);
  const field = target.identifier.name;
  const property = data?.fields?.get(field);
  if (data?.slot !== 'OnSave' || property?.kind !== 'boolean' || !property.optional) {
    return undefined;
  }
  const query = queryCall(value.left, bindingOf, read);
  const key = data.name + '.' + field;
  return query && `if (${query}) { ${key} = true; } else { delete ${key}; }`;
}
