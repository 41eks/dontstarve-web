/** Statements that change a list, as code. */
import { knownArgument } from './entity-calls.mjs';
import { insertion, tableInsert } from './scaffold-js-api.mjs';

/**
 * `{ code, open }` of `table.insert(list, value)` for a known list: `list.push(value);`, with a hole for a value that is
 * not known. `context` is that of entityCall. Undefined for another statement.
 */
export function listInsert(node, context) {
  const { bindingOf, read, hole } = context;
  const insert = tableInsert(node);
  const list = insert && bindingOf(insert.list);
  if (list?.kind !== 'list') {
    return undefined;
  }
  let open = false;
  const write = (part, type) => {
    const known = knownArgument(part, type, context);
    if (known !== undefined) {
      return known;
    }
    const number = hole.number(part);
    if (number.named || number.literal) {
      open ||= !!number.open;
      return number.code;
    }
    open = true;
    return hole(part.loc.start.line, type ?? 'unknown');
  };
  const position = insert.position && write(insert.position, 'number');
  return { code: `${insertion(read(list), write(insert.value), position)};`, open };
}
