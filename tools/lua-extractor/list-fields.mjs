/** Fields that hold a list: of entities, as `inst.debris` in `#inst.debris`, and of a component, as `self.list`. */
import { walkLua } from './lua-source.mjs';
import { tableInsert, tableRemove } from './scaffold-js-api.mjs';
import { entityMemberNames } from './ts-components.mjs';
import { chunkOf, kindOf } from './type-solver.mjs';

/** What a scaffold knows of such a field. */
export const LIST_FIELD = Object.freeze({ kind: 'list', type: 'unknown[]', optional: true });

const found = new WeakMap();

const isList = value =>
  kindOf(value) === 'list' ||
  (value.type === 'TableConstructorExpression' && value.fields.every(({ type }) => type === 'TableValue'));
/** Whether a value says that a field is no list. A call, name or field may be anything. */
const isOther = value => value.type !== 'NilLiteral' && !isList(value) && !/^(?:Call|Member|Ident)/.test(value.type);

/**
 * The names of the fields of a file that hold a list: those it takes `#` of or changes with
 * table.insert or table.remove, gives a table without keys, and never a
 * value of another kind. PrefabInstance declares none of them.
 */
export function listFields(chunk) {
  if (!found.has(chunk)) {
    const counted = new Set();
    const writes = new Map();
    walkLua(chunk, node => {
      if (node.type === 'UnaryExpression' && node.operator === '#' && node.argument.type === 'MemberExpression') {
        counted.add(node.argument.identifier.name);
      }
      const changed = (tableInsert(node) ?? tableRemove(node))?.list;
      if (changed?.type === 'MemberExpression') {
        counted.add(changed.identifier.name);
      }
      if (node.type === 'AssignmentStatement') {
        node.variables.forEach((target, index) => {
          if (target.type === 'MemberExpression') {
            const { name } = target.identifier;
            writes.set(name, [...(writes.get(name) ?? []), node.init[index]]);
          }
        });
      }
    });
    const holdsList = name => {
      const values = writes.get(name) ?? [];
      return (
        !entityMemberNames().has(name) && !values.includes(undefined) && values.some(isList) && !values.some(isOther)
      );
    };
    found.set(chunk, new Set([...counted].filter(holdsList)));
  }
  return found.get(chunk);
}

const ownField = node =>
  node?.type === 'MemberExpression' && node.base.type === 'Identifier' && node.base.name === 'self'
    ? node.identifier.name
    : undefined;

/**
 * The fields of a component class that hold a list, name → what a scaffold knows of it: those of `self` that its
 * functions `fns` use and that listFields would take, unless the file gives them a named key too. A field that the
 * constructor `ctor` sets and that only ever gets tables is not optional.
 */
export function ownListFields(chunk, ctor, fns, memberNames) {
  const counted = new Set();
  const keyed = new Set();
  const writes = new Map();
  walkLua(chunk, node => {
    if (node.type === 'UnaryExpression' && node.operator === '#') {
      counted.add(ownField(node.argument));
    }
    counted.add(ownField((tableInsert(node) ?? tableRemove(node))?.list));
    if (
      (node.type === 'MemberExpression' && node.indexer === '.') ||
      (node.type === 'IndexExpression' && node.index.type === 'StringLiteral')
    ) {
      keyed.add(ownField(node.base));
    }
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach((target, index) => {
        const name = ownField(target);
        if (name !== undefined) {
          writes.set(name, [...(writes.get(name) ?? []), node.init[index]]);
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
    const values = writes.get(name) ?? [];
    const holdsList =
      counted.has(name) &&
      !keyed.has(name) &&
      !memberNames.includes(name) &&
      !values.includes(undefined) &&
      values.some(isList) &&
      !values.some(isOther);
    if (name !== undefined && holdsList) {
      const isSet = made.has(name) && values.every(({ type }) => type === 'TableConstructorExpression');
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
