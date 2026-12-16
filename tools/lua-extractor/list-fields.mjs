/** Fields of entities that hold a list, as `inst.debris` in `#inst.debris`. */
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
