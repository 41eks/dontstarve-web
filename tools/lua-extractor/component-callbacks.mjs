/**
 * Which callbacks a Lua component calls with its own entity first, read from the component's source:
 * `werebeast:SetOnNormalFn(fn)` stores `self.onsetnormalfn = fn`, and werebeast.lua only ever calls
 * `self.onsetnormalfn(self.inst)`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseLua } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';

const isSelfField = (node, name) =>
  node?.type === 'MemberExpression' &&
  node.base.type === 'Identifier' &&
  node.base.name === 'self' &&
  (name === undefined || node.identifier.name === name);

/** `root` → `component.field` of every field another file reads or calls through `components.<component>`. */
const outsideReads = new Map();
function readsOutside(root) {
  if (!outsideReads.has(root)) {
    const found = new Set();
    for (const file of readdirSync(root, { recursive: true }).filter(name => name.endsWith('.lua'))) {
      const source = readFileSync(join(root, file), 'utf8');
      for (const [, component, field] of source.matchAll(/\bcomponents\.(\w+)\.(\w+)\b(?!\s*=(?!=))/g)) {
        found.add(`${component}.${field}`);
      }
    }
    outsideReads.set(root, found);
  }
  return outsideReads.get(root);
}

/** `file` → `{ setters: method name → its parameter index → field, entityFirst: Set of fields }`. */
const components = new Map();
function componentOf(root, component) {
  const path = join(root, 'components', `${component}.lua`);
  if (!components.has(path)) {
    components.set(path, existsSync(path) ? analyze(parseLua(readFileSync(path, 'utf8'))) : undefined);
  }
  return components.get(path);
}

function analyze(chunk) {
  const setters = new Map();
  const called = new Set();
  const escaped = new Set();
  walkLua(chunk, (node, within, parent) => {
    if (node.type === 'FunctionDeclaration' && node.identifier?.indexer === ':') {
      // Every use of the parameter has to be the assignment, or the method may call or pass it on itself.
      const stored = node.parameters.map(({ name }) => {
        const uses = [];
        walkLua(node, (use, _, user) => {
          const isFieldName = user?.type === 'MemberExpression' && user.identifier === use;
          if (use.type === 'Identifier' && use.name === name && user !== node && !isFieldName) {
            uses.push(user);
          }
        });
        const [use] = uses;
        return uses.length === 1 &&
          use.type === 'AssignmentStatement' &&
          use.variables.length === 1 &&
          use.init.length === 1 &&
          isSelfField(use.variables[0])
          ? use.variables[0].identifier.name
          : undefined;
      });
      const name = node.identifier.identifier.name;
      setters.set(name, setters.has(name) ? [] : stored);
    }
    if (node.type !== 'MemberExpression') {
      return;
    }
    const field = node.identifier.name;
    if (parent.type === 'CallExpression' && parent.base === node) {
      if (isSelfField(node) && isSelfField(parent.arguments[0], 'inst')) {
        called.add(field);
      } else {
        escaped.add(field);
      }
    } else if (!isTest(node, parent) && !(parent.type === 'AssignmentStatement' && parent.variables.includes(node))) {
      escaped.add(field);
    }
  });
  return { setters, entityFirst: new Set([...called].filter(field => !escaped.has(field))) };
}

/** Uses that only test the field, as `if self.fn ~= nil` and `self.fn and self.fn(self.inst)` do. */
function isTest(node, parent) {
  return (
    parent.type === 'IfClause' ||
    parent.type === 'ElseifClause' ||
    (parent.type === 'LogicalExpression' && parent.operator === 'and' && parent.left === node) ||
    (parent.type === 'UnaryExpression' && parent.operator === 'not') ||
    (parent.type === 'BinaryExpression' && ['==', '~='].includes(parent.operator))
  );
}

function entityFirst(root, component, field) {
  return (
    field !== undefined &&
    !!componentOf(root, component)?.entityFirst.has(field) &&
    !readsOutside(root).has(`${component}.${field}`)
  );
}

/** The entity and name of `inst.components.<name>`. */
function componentAccess(node) {
  return node?.type === 'MemberExpression' &&
    node.base.type === 'MemberExpression' &&
    node.base.identifier.name === 'components'
    ? { entity: node.base.base, component: node.identifier.name }
    : undefined;
}

/**
 * The entity a component passes first to a function given to it, as `inst` in `inst.components.x:SetFn(fn)` and
 * `inst.components.x.fn = fn`. `parent` is the node that holds `node`, the function. Undefined without proof.
 */
export function componentCallbackEntity(node, parent, root) {
  if (root === undefined) {
    return undefined;
  }
  if (parent.type === 'CallExpression' && parent.base.indexer === ':') {
    const access = componentAccess(parent.base.base);
    const fields = access && componentOf(root, access.component)?.setters.get(parent.base.identifier.name);
    return fields && entityFirst(root, access.component, fields[parent.arguments.indexOf(node)])
      ? access.entity
      : undefined;
  }
  if (parent.type === 'AssignmentStatement') {
    const target = parent.variables[parent.init.indexOf(node)];
    const access = target?.type === 'MemberExpression' ? componentAccess(target.base) : undefined;
    return access && entityFirst(root, access.component, target.identifier.name) ? access.entity : undefined;
  }
  return undefined;
}
