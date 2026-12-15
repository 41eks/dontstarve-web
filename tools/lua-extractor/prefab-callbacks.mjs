import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';

import { persistRegistrations } from './config-helpers.mjs';
import { scalarFields } from './event-types.mjs';
import { stringValue } from './lua-eval.mjs';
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

/** Resolve the callback by lexical binding. Only the entity the factory returns has its specific prefab type. */
export function prefabCallbacks(chunk, file, listenerSources) {
  const functions = new Map();
  const created = new Set();
  const factories = new Map();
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
    if (globalCall(parent, 'Prefab') && parent.arguments[1] === node) {
      const ids = factories.get(id) ?? new Set();
      factories.set(id, ids.add(stringValue(parent.arguments[0])));
    } else if (parent.type === 'AssignmentStatement' && parent.init.includes(node)) {
      const target = parent.variables[parent.init.indexOf(node)];
      if (target?.type === 'MemberExpression' && slots.has(target.identifier.name)) {
        const uses = registrations.get(id) ?? [];
        uses.push({ receiver: variableOf(target.base), slot: target.identifier.name });
        registrations.set(id, uses);
      } else {
        otherUses.add(id);
      }
    } else if (parent.identifier !== node && !parent.variables?.includes(node)) {
      otherUses.add(id);
    }
  });

  const instances = new Map();
  for (const [id, ids] of factories) {
    const end = functions.get(id)?.body.at(-1);
    if (end?.type !== 'ReturnStatement' || reassigned.has(id) || otherUses.has(id)) {
      continue;
    }
    const receiver = variableOf(end.arguments[0]);
    if (created.has(receiver) && !reassigned.has(receiver)) {
      instances.set(receiver, instances.has(receiver) || ids.size !== 1 ? undefined : instanceOf(file, [...ids][0]));
    }
  }
  const callbacks = new Map();
  for (const [id, uses] of registrations) {
    const fn = functions.get(id);
    const [{ receiver, slot }] = uses;
    if (
      factories.has(id) ||
      otherUses.has(id) ||
      reassigned.has(id) ||
      !fn.parameters.length ||
      uses.some(
        use =>
          use.receiver === undefined || !created.has(use.receiver) || reassigned.has(use.receiver) || use.slot !== slot,
      ) ||
      fn.parameters.slice(0, 2).some(param => param.type !== 'Identifier' || reassigned.has(variableOf(param)))
    ) {
      continue;
    }
    const instance = uses.every(use => use.receiver === receiver) ? instances.get(receiver) : undefined;
    callbacks.set(fn, { instance, slot });
    instances.set(variableOf(fn.parameters[0]), instance);
  }

  // OnLoad or a listener may itself register a listener. Propagate concrete owners only
  // after every registration resolves to the same class. Cycles keep the base type.
  for (const fn of listenerSources.keys()) {
    callbacks.set(fn, { slot: 'ListenForEvent' });
  }
  let changed;
  do {
    changed = false;
    for (const [fn, sources] of listenerSources) {
      const callback = callbacks.get(fn);
      if (callback.instance) {
        continue;
      }
      const owners = [...sources].map(id => (!reassigned.has(id) ? instances.get(id) : undefined));
      const [owner] = owners;
      if (owner && owners.every(other => other === owner)) {
        callback.instance = owner;
        instances.set(variableOf(fn.parameters[0]), owner);
        changed = true;
      }
    }
  } while (changed);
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
