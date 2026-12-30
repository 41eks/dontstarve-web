/**
 * `inst:ListenForEvent("attacked", OnAttacked)` and `inst:RemoveEventCallback(...)` on a known entity as code. The listener
 * is a function of the scaffold, and the event's name gives the type of its data.
 */
import { knownArgument } from './entity-calls.mjs';
import { eventPort } from './event-ports.mjs';
import { stringValue } from './lua-eval.mjs';
import { isInstance } from './scaffold-types.mjs';
import { isWorld } from './lua-source.mjs';

/**
 * `{ code, open }` of the statement, or undefined for one that keeps its hole: an event that TS reports in another way
 * (event-ports.mjs), and a source that is TheWorld, whose events go through `TheWorld.ListenForEvent`. `context` is that of entityCall
 * and `functionName(node)` the TS name of the function that a Lua name holds, which can listen to an event.
 */
export function listenCall(node, context, functionName) {
  const { bindingOf, read, hole } = context;
  const method = node.type === 'CallExpression' && node.base.indexer === ':' ? node.base.identifier.name : undefined;
  const [event, listener, source, ...others] = node.arguments ?? [];
  if (!['ListenForEvent', 'RemoveEventCallback'].includes(method) || !listener || others.length) {
    return undefined;
  }
  const entity = bindingOf(node.base.base);
  const hasSource = source && source.type !== 'NilLiteral';
  if (!isInstance(entity) || (hasSource && isWorld(source)) || eventPort(stringValue(event))) {
    return undefined;
  }
  let open = false;
  const unknown = (arg, type) => {
    open = true;
    return hole(arg.loc.start.line, type);
  };
  const name = knownArgument(event, 'string', context) ?? unknown(event, 'string');
  // Lua passes the method itself. An arrow made for it could not be found again to remove it.
  const isRemove =
    listener.type === 'MemberExpression' &&
    listener.indexer === '.' &&
    listener.identifier.name === 'Remove' &&
    isInstance(bindingOf(listener.base)) &&
    method === 'ListenForEvent';
  const fn = isRemove ? 'inst => inst.remove()' : (functionName(listener) ?? unknown(listener, 'EntityEventListener'));
  const pusher = hasSource ? bindingOf(source) : undefined;
  const from = hasSource ? [isInstance(pusher) ? read(pusher) : unknown(source, 'PrefabInstance')] : [];
  // TS cannot call an overload with a `this` type on a union of classes.
  const isUnion = entity.members?.length > 1 && method === 'ListenForEvent';
  const target = isUnion ? `(${read(entity)} as PrefabInstance)` : read(entity);
  return { code: `${target}.${method}(${[name, fn, ...from].join(', ')});`, open };
}
