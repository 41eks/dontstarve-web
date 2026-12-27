/**
 * The module-level `local PIG_TOKEN_PREFAB = "pig_token"` of a Lua file, which a scaffold declares as a `const` of the
 * same name so that its functions can use it. Only strings: a number may be a DST length, which the port converts.
 */
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { jsName } from './scaffold-js-syntax.mjs';
import { luaComment } from './stickhead-scaffold.mjs';
import { variableOf } from './lua-bindings.mjs';

/** Constants of a solved chunk by variable: `{ name, kind, value, statement }`. `taken` are the names declared in TS. */
export function moduleConstants(chunk, taken) {
  const found = new Map();
  const declared = new Map();
  for (const statement of chunk.body) {
    if (statement.type !== 'LocalStatement') {
      continue;
    }
    statement.variables.forEach((variable, index) => {
      const { name } = variable;
      declared.set(name, (declared.get(name) ?? 0) + 1);
      const value = stringValue(statement.init[index]);
      if (value !== undefined && jsName(name) === name && !taken.has(name)) {
        found.set(variableOf(variable), { name, kind: 'string', value, statement });
      }
    });
  }
  walkLua(chunk, node => {
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(target => found.delete(variableOf(target)));
    }
  });
  return new Map([...found].filter(([, { name }]) => declared.get(name) === 1));
}

/**
 * The declarations of the constants that the code in `texts` reads, and the Lua statements they port completely. The
 * type is `string`, as TS would reject comparing two different literals.
 */
export function constantDeclarations(source, constants, texts) {
  const words = new Set(
    texts
      .join('\n')
      .replace(/^\s*\/\/.*$/gm, '')
      .match(/[\w$]+/g),
  );
  const used = [...constants.values()].filter(({ name }) => words.has(name));
  const ported = new Set(used.map(({ statement }) => statement).filter(({ variables }) => variables.length === 1));
  const text = used
    .map(({ name, value, statement }) => {
      const declaration = `const ${name}: string = ${JSON.stringify(value)};`;
      return `${luaComment(source, statement)}\n${declaration}`;
    })
    .join('\n');
  return { text, ported };
}
