/**
 * The CommonStates and CommonHandlers builders of packages/stategraphs/src/commonstates.ts, with what their TS
 * parameters take, and the parameters and states that commonstates.lua gives them.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

import { parseLua, stringValue } from './lua-eval.mjs';
import { luaParameterNames } from './lua-source.mjs';

let ported;
/** The builders by Lua name, `CommonStates.AddIdle`: `{ parameters: [{ name, type, optional }], typeArguments }`. */
function portedBuilders() {
  if (ported) {
    return ported;
  }
  ported = new Map();
  const path = new URL('../../packages/stategraphs/src/commonstates.ts', import.meta.url);
  const source = ts.createSourceFile('commonstates.ts', readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const functions = new Map(source.statements.filter(ts.isFunctionDeclaration).map(node => [node.name.text, node]));
  for (const statement of source.statements.filter(ts.isVariableStatement)) {
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!['CommonStates', 'CommonHandlers'].includes(name.text) || !ts.isObjectLiteralExpression(initializer)) {
        continue;
      }
      for (const member of initializer.properties) {
        const fn = ts.isShorthandPropertyAssignment(member) ? functions.get(member.name.text) : member.initializer;
        if (fn?.parameters && fn.typeParameters) {
          ported.set(`${name.text}.${member.name.text}`, {
            parameters: fn.parameters.map(parameter => ({
              // `_softstop` is a parameter that the port takes no value for.
              name: parameter.name.text.replace(/^_/, ''),
              type: parameter.type ?? parameter.initializer,
              optional: !!parameter.questionToken || !!parameter.initializer,
            })),
            typeArguments: ['Context', 'StateName', 'DefaultStateGraphSpec'].slice(0, fn.typeParameters.length),
          });
        }
      }
    }
  }
  return ported;
}

export const portedBuilder = name => portedBuilders().get(name);

const sources = new Map();
/** The builders of commonstates.lua by name: `{ parameters, states }`, each state a literal name or `{ parameter }`. */
function luaBuilders(luaRoot) {
  if (!sources.has(luaRoot)) {
    const found = new Map();
    const path = luaRoot && join(luaRoot, 'stategraphs/commonstates.lua');
    for (const statement of path && existsSync(path) ? parseLua(readFileSync(path, 'utf8')).body : []) {
      const [target] = statement.variables ?? [];
      const fn = statement.init?.[0];
      if (target?.type === 'MemberExpression' && fn?.type === 'FunctionDeclaration') {
        const parameters = luaParameterNames(fn);
        found.set(`${target.base.name}.${target.identifier.name}`, { parameters, states: statesOf(fn, parameters) });
      }
    }
    sources.set(luaRoot, found);
  }
  return sources.get(luaRoot);
}

function statesOf(fn, parameters) {
  const names = [];
  const visit = node => {
    if (!node || typeof node !== 'object') {
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node.type === 'TableCallExpression' && node.base.name === 'State') {
      const name = node.arguments.fields.find(({ key }) => key?.name === 'name')?.value;
      const index = name?.type === 'Identifier' ? parameters.indexOf(name.name) : -1;
      names.push(index >= 0 ? { parameter: index } : stringValue(name));
    }
    Object.entries(node).forEach(([key, value]) => key !== 'loc' && key !== 'range' && visit(value));
  };
  visit(fn.body);
  return names.filter(name => name !== undefined);
}

export const luaBuilder = (name, luaRoot) => luaBuilders(luaRoot).get(name);

/** The names of the states that a call of a builder adds, and of those that its arguments name. */
export function builtStates(name, args, luaRoot) {
  const builder = luaBuilder(name, luaRoot);
  return [
    ...(builder?.states ?? []).map(state => (typeof state === 'string' ? state : stringValue(args[state.parameter]))),
    ...(builder?.parameters ?? []).map((parameter, index) =>
      /state$/.test(parameter) ? stringValue(args[index]) : undefined,
    ),
  ].filter(Boolean);
}
