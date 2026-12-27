import { childNodes } from './lua-eval.mjs';
import { luaText, walkLua } from './lua-source.mjs';

/**
 * What a component's property setter does decides how to port it (packages/componets/AGENTS.md, Property setters):
 * `tags` only adds and removes tags of its own inst, `replica` only copies the value to the client's copy, and
 * `effects` does anything else.
 */

const TAG_CALLS = new Set(['AddTag', 'RemoveTag', 'AddOrRemoveTag']);
/** Functions and methods that only read, named as the scripts name their queries. */
const QUERY_CALL = /^(?:Is|Has|Get|Can|Should)[A-Z]|^(?:value|GetPercent)$/;
const PURE_FUNCTIONS = new Set([
  'assert',
  'error',
  'tostring',
  'tonumber',
  'type',
  'ipairs',
  'pairs',
  'next',
  'unpack',
]);
/** replica.<component>, player_classified and the other classified entities hold what the server tells clients. */
const REPLICA = /\.replica\b|_replica\b|classified\b/;
/** Methods of a net variable, such as `self._petskin:set(petskin)`. */
const NETVAR_CALLS = new Set(['set', 'set_local']);

const isCall = node => ['CallExpression', 'StringCallExpression', 'TableCallExpression'].includes(node.type);
const rootName = node => (node.base ? rootName(node.base) : node.name);

export function setterKind(source, chunk, setter) {
  const functions = new Map();
  for (const node of chunk.body) {
    if (node.type === 'FunctionDeclaration' && node.identifier?.type === 'Identifier') {
      functions.set(node.identifier.name, node);
    }
  }
  const fn = setter.type === 'FunctionDeclaration' ? setter : functions.get(setter.name);
  if (!fn) {
    return 'effects';
  }
  const found = new Set();
  const seen = new Set();
  /** `args`: what the caller passes for each parameter, so a helper given the replica still writes to the replica. */
  const visit = (current, args = []) => {
    const key = current.range[0] + ':' + args.join();
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    // Locals stand for what they were read from, such as `local classified = self.inst.player_classified`.
    const locals = new Map();
    current.parameters.forEach(({ name }, i) => locals.set(name, args[i] ?? name));
    for (const statement of current.body) {
      walkLua(statement, node => {
        if (node.type === 'LocalStatement') {
          node.variables.forEach((variable, i) => {
            locals.set(variable.name, node.init[i] ? luaText(source, node.init[i]) : variable.name);
          });
        }
      });
    }
    const origin = node => {
      const text = luaText(source, node);
      const name = rootName(node);
      return locals.has(name) ? locals.get(name) + text.slice(name.length) : text;
    };
    const classify = node => {
      if (node.type === 'AssignmentStatement') {
        for (const variable of node.variables) {
          if (variable.type !== 'Identifier' || !locals.has(variable.name)) {
            found.add(REPLICA.test(origin(variable)) ? 'replica' : 'effects');
          }
        }
      } else if (isCall(node)) {
        const { base } = node;
        if (base.type === 'Identifier') {
          if (functions.has(base.name) && !locals.has(base.name)) {
            visit(functions.get(base.name), node.arguments?.map(origin));
          } else if (!PURE_FUNCTIONS.has(base.name)) {
            found.add('effects');
          }
        } else if (base.type === 'MemberExpression' && base.indexer === ':') {
          const receiver = origin(base.base);
          if (TAG_CALLS.has(base.identifier.name) && receiver === 'self.inst') {
            found.add('tags');
          } else if (REPLICA.test(receiver) || NETVAR_CALLS.has(base.identifier.name)) {
            found.add('replica');
          } else if (!QUERY_CALL.test(base.identifier.name)) {
            found.add('effects');
          }
        } else if (!['math', 'string', 'table'].includes(rootName(base))) {
          found.add('effects');
        }
      }
      childNodes(node).forEach(classify);
    };
    current.body.forEach(classify);
  };
  visit(fn);
  // Replication beside another kind needs no port, so the other kind decides.
  return ['effects', 'tags', 'replica'].find(kind => found.has(kind)) ?? 'effects';
}
