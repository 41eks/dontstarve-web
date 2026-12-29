/**
 * Which prefabs an entity query may find: `TheSim:FindEntities(x, y, z, 30, { "monkey" })` finds the prefabs whose files
 * add the tag. Their factories run abstractly (prefab-construction.mjs), without a profile. The answer is a list of
 * candidates, not a type: a tag that Lua adds by a computed name is not seen, so only comments may rely on it.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { bindLua, variableOf } from './lua-bindings.mjs';
import { parseLua, stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { constructPrefabs, isGlobalCall } from './prefab-construction.mjs';

/** Where scripts add tags to entities; the empty name is the root. */
const FOLDERS = ['', 'prefabs', 'components', 'stategraphs', 'brains'];
const ADDS_TAG = /:Add(?:OrRemove)?Tag\(\s*(["'])([^"'\n]+)\1/g;
/** A tag that more files add says too little to run them all. */
const MAX_FILES = 20;

const adders = new Map();
/** tag → the files that add it by name, read once per scripts directory. */
function tagAdders(root) {
  if (!adders.has(root)) {
    const found = new Map();
    for (const folder of FOLDERS) {
      for (const name of readdirSync(join(root, folder))) {
        if (name.endsWith('.lua')) {
          const file = folder ? `${folder}/${name}` : name;
          for (const [, , tag] of readFileSync(join(root, file), 'utf8').matchAll(ADDS_TAG)) {
            found.set(tag, (found.get(tag) ?? new Set()).add(file));
          }
        }
      }
    }
    adders.set(root, found);
  }
  return adders.get(root);
}

const isMethod = (node, ...names) =>
  node.type === 'CallExpression' && node.base.indexer === ':' && names.includes(node.base.identifier.name);

const files = new Map();
/**
 * What a prefab file makes: `prefabs`, the results of constructPrefabs; `later` and `added`, the tags and the
 * components that code outside construction adds, to an entity not followed here; `players`, the characters of
 * MakePlayerCharacter (a local that requires player_common.lua), whose shared construction is not followed; and `unnamed`, whether a prefab has a computed ID.
 */
function prefabFile(root, file) {
  const key = join(root, file);
  if (!files.has(key)) {
    const chunk = parseLua(readFileSync(key, 'utf8'));
    bindLua(chunk);
    const prefabs = constructPrefabs(chunk, root);
    const found = { prefabs, later: new Set(), added: new Set(), players: new Set(), unnamed: false };
    walkLua(chunk, (node, within) => {
      const name = stringValue(node.arguments?.[0]);
      const adds = isMethod(node, 'AddTag', 'AddOrRemoveTag')
        ? found.later
        : isMethod(node, 'AddComponent')
          ? found.added
          : undefined;
      if (adds) {
        if (![...prefabs.values()].some(({ walked }) => walked.has(within))) {
          adds.add(name);
        }
      } else if (node.base?.name === 'MakePlayerCharacter' && name) {
        found.players.add(name);
      } else if (isGlobalCall(node, 'Prefab') && !name) {
        found.unnamed = true;
      }
    });
    files.set(key, found);
  }
  return files.get(key);
}

/** The prefabs of one file that may have the tag: `{ file, id, lacks(component) }`, without `id` for a computed one. */
function taggedPrefabs(root, file, tag) {
  const { prefabs, later, added, players, unnamed } = prefabFile(root, file);
  const known = [...prefabs].filter(([, { tags }]) => !tags || tags.has(tag) || later.has(tag));
  const unknown = [...players, ...(unnamed || !(prefabs.size || players.size) ? [undefined] : [])];
  return [
    ...known.map(([id, { components, open }]) => ({
      file,
      id,
      // Only a construction that is followed to its end, in a file that does not add the component later, rules it out.
      lacks: name => !!components && !open && !components.has(name) && !added.has(name),
    })),
    ...unknown.map(id => ({ file, id, lacks: () => false })),
  ];
}

/**
 * The candidates of a query for entities with all of `must` or, without any, one of `oneOf`. Undefined when the tags do
 * not say: a component, stategraph or shared helper adds them too, as entityreplica.lua does `_combat`, or no file does.
 */
export function queriedPrefabs(root, must, oneOf = []) {
  if (root === undefined || !(must.length || oneOf.length)) {
    return undefined;
  }
  const filesOf = tag => {
    const found = [...(tagAdders(root).get(tag) ?? [])];
    const isTelling = !tag.startsWith('_') && found.length > 0 && found.every(file => file.startsWith('prefabs/'));
    return isTelling ? found.map(file => ({ file, tag })) : undefined;
  };
  // The rarest of the required tags; every one of the alternatives.
  const [rarest] = must
    .map(filesOf)
    .filter(Boolean)
    .sort((a, b) => a.length - b.length);
  const alternatives = oneOf.map(filesOf);
  const adding = must.length ? rarest : alternatives.includes(undefined) ? undefined : alternatives.flat();
  if (!adding || adding.length > MAX_FILES) {
    return undefined;
  }
  const found = new Map();
  for (const { file, tag } of adding) {
    for (const prefab of taggedPrefabs(root, file, tag)) {
      found.set(`${file}:${prefab.id}`, prefab);
    }
  }
  return found.size ? [...found.values()].sort((a, b) => a.file.localeCompare(b.file)) : undefined;
}

/**
 * Reads the tags of the FindEntities calls in a file: a list of names, written in the call or in a local of the file that
 * is never assigned again. The returned function gives the candidates of a call.
 */
export function entityQueries(chunk, root) {
  let lists;
  function listOf(node) {
    if (node?.type !== 'Identifier') {
      return node;
    }
    if (!lists) {
      lists = new Map();
      const reassigned = new Set();
      walkLua(chunk, ({ type, variables, init }) => {
        if (type === 'LocalStatement') {
          variables.forEach((variable, index) => lists.set(variableOf(variable), init[index]));
        } else if (type === 'AssignmentStatement') {
          variables.forEach(variable => reassigned.add(variableOf(variable)));
        }
      });
      reassigned.forEach(variable => lists.delete(variable));
      lists.delete(undefined);
    }
    return lists.get(variableOf(node));
  }
  /** The names in a list; undefined for one that is not all names. */
  function tagsOf(node) {
    if (!node || node.type === 'NilLiteral') {
      return [];
    }
    const list = listOf(node);
    const tags =
      list?.type === 'TableConstructorExpression'
        ? list.fields.map(({ type, value }) => (type === 'TableValue' ? stringValue(value) : undefined))
        : [undefined];
    return tags.includes(undefined) ? undefined : tags;
  }
  return call => {
    const [must, oneOf] = [tagsOf(call.arguments[4]), tagsOf(call.arguments[6])];
    // What is not known of the required tags would only narrow the others.
    return must && (must.length || oneOf) ? queriedPrefabs(root, must, oneOf) : undefined;
  };
}

/** The `[name, component]` pairs that hold where a condition is true: `v ~= inst and v.components.combat ~= nil`. */
export function testedComponents(condition) {
  if (condition?.type === 'LogicalExpression' && condition.operator === 'and') {
    return [...testedComponents(condition.left), ...testedComponents(condition.right)];
  }
  const isPresence =
    condition?.type === 'BinaryExpression' && condition.operator === '~=' && condition.right.type === 'NilLiteral';
  const tested = isPresence ? condition.left : condition;
  const components = tested?.type === 'MemberExpression' && tested.indexer === '.' ? tested.base : undefined;
  return components?.type === 'MemberExpression' &&
    components.identifier.name === 'components' &&
    components.base.type === 'Identifier'
    ? [[components.base.name, tested.identifier.name]]
    : [];
}
