/** Calls that change a list, as code. */
import { knownArgument } from './entity-calls.mjs';
import { insertion, removal, tableInsert, tableRemove } from './scaffold-js-api.mjs';

/** The code of a list index, or undefined when it needs a hole. */
function writeNumber(node, context) {
  const known = knownArgument(node, 'number', context);
  if (known !== undefined) {
    return { code: known };
  }
  const number = context.hole.number(node);
  return number.named || number.literal ? number : undefined;
}

/**
 * `{ code, open }` of `table.remove(list, i)` for a known list, with a hole for an index that is not known. `isValue`
 * says that its result is read: `list.splice(i - 1, 1)[0]`. Undefined for another call.
 */
export function listRemove(node, context, isValue) {
  const { bindingOf, read, hole } = context;
  const removed = tableRemove(node);
  const list = removed && bindingOf(removed.list);
  if (list?.kind !== 'list') {
    return undefined;
  }
  const { position } = removed;
  const index =
    position && (writeNumber(position, context) ?? { code: hole(position.loc.start.line, 'number'), open: true });
  return { code: removal(read(list), index?.code, isValue), open: !!index?.open };
}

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
  const write = (part, type) => {
    const known = knownArgument(part, type, context);
    return (
      (known === undefined ? undefined : { code: known }) ??
      listRemove(part, context, true) ??
      writeNumber(part, context) ?? { code: hole(part.loc.start.line, type), open: true }
    );
  };
  const value = write(insert.value, 'unknown');
  const position = insert.position && write(insert.position, 'number');
  return {
    code: `${insertion(read(list), value.code, position?.code)};`,
    open: !!(value.open || position?.open),
  };
}
