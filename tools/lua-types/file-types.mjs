// The type table of one file from its code alone: what a scaffold of the file reads, keyed by where each function starts.
import { walkLua } from '../lua-extractor/lua-source.mjs';

import { indexDeclarations } from './declarations.mjs';
import { recent } from './recent.mjs';
import { mergeTables } from './table.mjs';

/**
 * How many files' tables are kept. Each holds the syntax tree and the facts of its solve, which add up to gigabytes over
 * the scripts; one scaffold reads its own file and a few others.
 */
const MAX_FILES = 8;
const tables = recent(MAX_FILES, () => ({}));

/**
 * The static type table of `file` (path below `sourceRoot`, the DST scripts) with `source` as its text:
 * `returns(fn)` gives the return types of the function node that starts at `fn.loc.start`, null when it returns nothing,
 * undefined when the file has no function there; `typeOf(node)` the settled type (types.mjs) of an expression node of the
 * file, undefined where its code gives none.
 */
export function fileTypes(file, source, sourceRoot) {
  const key = `${sourceRoot}\0${file}`;
  const cached = tables(key);
  if (cached.source === source) {
    return cached.types;
  }
  const index = indexDeclarations(file, source, { sourceRoot });
  let evaluateDesc;
  const table = mergeTables(index.functions, [], { sourceRoot, solver: { onSolved: fn => (evaluateDesc = fn) } });
  const byStart = new Map(table.map(fn => [`${fn.line}:${fn.column}`, fn]));
  // The scaffolds parse the file themselves: a node is the one of the same kind at the same place.
  const nodes = new Map();
  walkLua(index.chunk, node => nodes.set(`${node.type}:${node.range}`, node));
  const typeOf = new Map();
  const types = {
    returns: fn => byStart.get(`${fn.loc.start.line}:${fn.loc.start.column}`)?.returns,
    typeOf: node => {
      const key = `${node.type}:${node.range}`;
      if (!typeOf.has(key)) {
        const own = nodes.get(key);
        typeOf.set(key, own ? evaluateDesc(index.describe(own)) : undefined);
      }
      return typeOf.get(key);
    },
  };
  cached.source = source;
  cached.types = types;
  return types;
}
