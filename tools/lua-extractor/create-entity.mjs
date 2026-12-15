/** Lua's `local inst = CreateEntity()` in a prefab file as code, with the type of the prefab that the function makes. */
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { variableOf } from './type-solver.mjs';

const isCreateEntity = node =>
  node.type === 'CallExpression' &&
  node.base.type === 'Identifier' &&
  node.base.name === 'CreateEntity' &&
  !node.base.isLocal &&
  node.arguments.length === 0;

/** Whether the function adds inventoryitem to the entity, and nothing that makes it a heavy object. */
function addsInventoryItem(fn, variable) {
  const added = new Set();
  walkLua(fn, node => {
    if (
      node.type === 'CallExpression' &&
      node.base.indexer === ':' &&
      node.base.identifier.name === 'AddComponent' &&
      variableOf(node.base.base) === variable
    ) {
      added.add(stringValue(node.arguments[0]));
    }
  });
  return added.has('inventoryitem') && !added.has('heavyobstaclephysics');
}

/**
 * `{ code, binding }` of the entity that `value` creates for the local `target` of `fn`, or undefined for another value.
 * `instance` is the type of its prefabs (prefab-callbacks.mjs), if known. CreateEntity() makes a plain PrefabInstance: an
 * item or a prefab with a class is made by that class's constructor, which the port calls in the hole. The binding is
 * `unbound`: the manager gives the entity its world and position after the prefab's fn returns.
 */
export function createdEntity(fn, target, value, instance, hole) {
  if (!isCreateEntity(value)) {
    return undefined;
  }
  const item = !instance && addsInventoryItem(fn, variableOf(target));
  const type = instance?.type ?? (item ? 'ItemEntity' : 'PrefabInstance');
  const binding = {
    kind: 'entity',
    type,
    members: instance?.members,
    fields: instance?.fields,
    optional: false,
    unbound: true,
  };
  if (item || instance?.members.some(member => member.from || member.item)) {
    return { code: hole(value.loc.start.line, type), binding };
  }
  return { code: `CreateEntity()${instance ? ` as ${type}` : ''}`, binding };
}
