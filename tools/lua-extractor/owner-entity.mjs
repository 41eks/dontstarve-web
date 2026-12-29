/** The entity that a component is on: the `inst` of its constructor and of `self.inst`. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { walkLua } from './lua-source.mjs';

/** What a scaffold knows of it. */
export const OWNER = Object.freeze({
  kind: 'entity',
  type: 'PrefabInstance',
  optional: false,
  methods: new Map(),
  isOwner: true,
});

const worlds = new Map();

/** The components that only the prefabs of a world add (`MakeWorld` files): their `inst` is TheWorld or its network. */
function worldComponents(root) {
  if (!worlds.has(root)) {
    const folder = join(root, 'prefabs');
    const added = { world: new Set(), entity: new Set() };
    for (const file of existsSync(folder) ? readdirSync(folder).filter(name => name.endsWith('.lua')) : []) {
      const text = readFileSync(join(folder, file), 'utf8');
      const found = /\bMakeWorld/.test(text) ? added.world : added.entity;
      for (const [, name] of text.matchAll(/:AddComponent\(\s*["'](\w+)["']/g)) {
        found.add(name);
      }
    }
    worlds.set(root, added.world.difference(added.entity));
  }
  return worlds.get(root);
}

export const isOwnInst = node =>
  node?.type === 'MemberExpression' &&
  node.base.type === 'Identifier' &&
  node.base.name === 'self' &&
  node.identifier.name === 'inst';

/**
 * Whether the constructor parameter `inst` is the entity that the component is on: the constructor keeps it as
 * `self.inst`, which the file never changes, and the component is not one of the world's.
 */
export function ownsEntity(chunk, ctor, file, luaRoot) {
  if (
    !ctor.parameters.slice(1).some(({ type, name }) => type === 'Identifier' && name === 'inst') ||
    (luaRoot && worldComponents(luaRoot).has(basename(file, '.lua')))
  ) {
    return false;
  }
  const writes = [];
  walkLua(chunk, node => {
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach((target, index) => {
        if (isOwnInst(target)) {
          writes.push(node.init[index]);
        }
      });
    }
  });
  const isKept = ctor.body.some(
    ({ type, variables }) => type === 'AssignmentStatement' && variables.length === 1 && isOwnInst(variables[0]),
  );
  return isKept && writes.every(value => value?.type === 'Identifier' && value.name === 'inst');
}
