import { parseLua, stringValue } from '../lua-extractor/lua-eval.mjs';
import {
  luaFunctionName,
  luaFunctionNames,
  luaParameterNames,
  luaText,
  walkLua,
} from '../lua-extractor/lua-source.mjs';

const isBrainModule = path => /^(?:brains|behaviours)\/[\w-]+(?:\/[\w-]+)*\.lua$/.test(path);

function literalRequire(node) {
  if (node.base?.type !== 'Identifier' || node.base.name !== 'require' || node.base.isLocal) {
    return undefined;
  }
  const name = node.type === 'StringCallExpression' ? node.argument : node.arguments?.[0];
  const path = stringValue(name);
  return path && `${path}.lua`;
}

function position(file, node) {
  const { start, end } = node.loc;
  return { file, startLine: start.line, startColumn: start.column, endLine: end.line, endColumn: end.column };
}

function callback(file, source, node, names) {
  return {
    name: luaFunctionName(source, node, names),
    parameters: luaParameterNames(node),
    ...position(file, node),
  };
}

/** Only unique assignments made directly in OnStart are expanded. Branch-dependent roots stay expressions. */
function localBindings(body) {
  const bindings = new Map();
  const assigned = new Set();
  for (const statement of body) {
    walkLua(statement, (node, within) => {
      if (within || !['LocalStatement', 'AssignmentStatement'].includes(node.type)) {
        return;
      }
      node.variables.forEach((variable, index) => {
        if (variable.type !== 'Identifier') {
          return;
        }
        if (assigned.has(variable.name) || node !== statement) {
          bindings.delete(variable.name);
        } else {
          bindings.set(variable.name, node.init[index]);
        }
        assigned.add(variable.name);
      });
    });
  }
  return bindings;
}

/** BT's tree expression, preserving Lua argument and table order and leaving dynamic expressions visible. */
function describeTree(file, source, root, bindings, functions, names) {
  const active = new Set();
  function describe(node) {
    if (active.has(node)) {
      return { expression: luaText(source, node) };
    }
    active.add(node);
    let result;
    if (node.type === 'FunctionDeclaration') {
      result = { callback: callback(file, source, node, names) };
    } else if (node.type === 'CallExpression') {
      result = {
        call: luaText(source, node.base),
        ...position(file, node),
        arguments: node.arguments.map(describe),
      };
    } else if (node.type === 'TableConstructorExpression') {
      result = {
        entries: node.fields.map(field => ({
          ...(field.key ? { key: luaText(source, field.key) } : {}),
          value: describe(field.value),
        })),
      };
    } else if (node.type === 'Identifier' && bindings.get(node.name)) {
      result = describe(bindings.get(node.name));
    } else if (node.type === 'Identifier' && functions.has(node.name)) {
      result = { callback: callback(file, source, functions.get(node.name), names) };
    } else {
      result = { expression: luaText(source, node) };
    }
    active.delete(node);
    return result;
  }
  return describe(root);
}

/** Scan the source of recorded brain modules and their literal brain/behaviour dependencies. */
export function readBrainDeclarations(roots, readSource, globals = []) {
  const modules = new Map();
  function scan(file) {
    if (modules.has(file)) {
      return;
    }
    if (!isBrainModule(file)) {
      throw new Error(`Invalid brain module path: ${file}`);
    }
    const source = readSource(file);
    const chunk = parseLua(source);
    const names = luaFunctionNames(source, chunk);
    const dependencies = new Set();
    const functions = new Map();
    const callbacks = [];
    const startMethods = [];
    walkLua(chunk, (node, within) => {
      const dependency = !within && literalRequire(node);
      if (dependency && isBrainModule(dependency)) {
        dependencies.add(dependency);
      }
      if (node.type !== 'FunctionDeclaration' || within) {
        return;
      }
      if (node.identifier) {
        const name = luaFunctionName(source, node, names);
        callbacks.push(callback(file, source, node, names));
        if (node.isLocal) {
          functions.set(name, node);
        }
        if (name.endsWith(':OnStart') || name.endsWith('.OnStart')) {
          startMethods.push(node);
        }
      }
    });

    const trees = [];
    for (const method of startMethods) {
      const bindings = localBindings(method.body);
      walkLua(method, (node, within) => {
        if (within === method && node.type === 'CallExpression' && node.base.name === 'BT' && node.arguments[1]) {
          trees.push({
            onStart: callback(file, source, method, names),
            root: describeTree(file, source, node.arguments[1], bindings, functions, names),
          });
        }
      });
    }
    modules.set(file, { file, dependencies: [...dependencies], callbacks, ...(trees.length ? { trees } : {}) });
    for (const dependency of dependencies) {
      scan(dependency);
    }
  }
  for (const file of [...roots, ...globals]) {
    scan(file);
  }
  return { roots, ...(globals.length ? { globals } : {}), modules: [...modules.values()] };
}
