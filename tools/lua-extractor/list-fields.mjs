/** Fields that hold a list: of entities, as `inst.debris` in `#inst.debris`, and of a component, as `self.list`. */
import { nodeKind } from './node-types.mjs';
import { walkLua } from './lua-source.mjs';
import { entityMemberNames } from './ts-components.mjs';
import { chunkOf } from './lua-bindings.mjs';

/** What a scaffold knows of such a field. */
export const LIST_FIELD = Object.freeze({ kind: 'list', type: 'unknown[]', optional: true });

const found = new WeakMap();

/** Whether the type table makes every read and write of a field of these nodes that it types a list, and one so. */
const holdsList = nodes => {
  const kinds = nodes.map(nodeKind).filter(Boolean);
  return kinds.length > 0 && kinds.every(kind => kind === 'list');
};

/**
 * The names of the fields of a file that hold a list: those the type table makes a list (`#inst.debris`,
 * `table.insert(inst.debris, x)` with `inst.debris = {}`) and no other kind. PrefabInstance declares none of them.
 */
export function listFields(chunk) {
  if (!found.has(chunk)) {
    const fields = new Map();
    walkLua(chunk, node => {
      if (node.type === 'MemberExpression' && node.indexer === '.') {
        const { name } = node.identifier;
        fields.set(name, [...(fields.get(name) ?? []), node]);
      }
    });
    const names = [...fields].filter(([name, nodes]) => !entityMemberNames().has(name) && holdsList(nodes));
    found.set(chunk, new Set(names.map(([name]) => name)));
  }
  return found.get(chunk);
}

const ownField = node =>
  node?.type === 'MemberExpression' && node.base.type === 'Identifier' && node.base.name === 'self'
    ? node.identifier.name
    : undefined;

/**
 * The fields of a component class that hold a list, name → what a scaffold knows of it: those of `self` that its
 * functions `fns` use and that the type table makes a list. A field that the constructor `ctor` sets and that only ever
 * gets tables is not optional.
 */
export function ownListFields(chunk, ctor, fns, memberNames) {
  const reads = new Map();
  const writes = new Map();
  walkLua(chunk, node => {
    const name = ownField(node);
    if (name !== undefined) {
      reads.set(name, [...(reads.get(name) ?? []), node]);
    }
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach((target, index) => {
        const field = ownField(target);
        if (field !== undefined) {
          writes.set(field, [...(writes.get(field) ?? []), node.init[index]]);
        }
      });
    }
  });
  const used = new Set();
  fns.forEach(fn => walkLua(fn, node => used.add(ownField(node))));
  const made = new Set(
    ctor.body.filter(({ type }) => type === 'AssignmentStatement').flatMap(({ variables }) => variables.map(ownField)),
  );
  const fields = new Map();
  for (const name of used) {
    if (name !== undefined && !memberNames.includes(name) && holdsList(reads.get(name) ?? [])) {
      const values = writes.get(name) ?? [];
      const isSet = made.has(name) && values.every(value => value?.type === 'TableConstructorExpression');
      fields.set(name, { ...LIST_FIELD, optional: !isSet });
    }
  }
  return fields;
}

/** The list fields that the code in `nodes` reads or writes of the name `lua`, declared by `node`. */
export function listFieldsOf(node, lua, nodes) {
  const chunk = chunkOf(node);
  const names = new Set();
  if (chunk && listFields(chunk).size) {
    nodes.forEach(statement =>
      walkLua(statement, ({ type, base, identifier }) => {
        if (type === 'MemberExpression' && base.type === 'Identifier' && base.name === lua) {
          if (listFields(chunk).has(identifier.name)) {
            names.add(identifier.name);
          }
        }
      }),
    );
  }
  return names;
}
