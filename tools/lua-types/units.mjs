// The units the solver evaluates (solver.mjs): what one function says of one slot, its values or what its uses require.
// A parameter, a local and a return value of a function are so solved apart, each with only what it reads.
//
// Slots whose rules in a function read each other are one unit (`a = b`, `b = a` in a loop, or `local x = self.x`,
// `self.x = x`), which the solver settles from nothing each time: evaluated apart, each would hold up what the other no
// longer gives.
import { rulesOf } from './visitor.mjs';

/** The strongly connected components of a graph, each after those it points to. `edges(node)` gives indices. */
function components(count, edges) {
  const found = [];
  const index = new Array(count);
  const low = new Array(count);
  const onStack = new Array(count).fill(false);
  const stack = [];
  let next = 0;
  for (let root = 0; root < count; root++) {
    if (index[root] !== undefined) {
      continue;
    }
    // [node, its edges, the next of them], as a chain of locals can be longer than the call stack.
    const path = [];
    const enter = node => {
      index[node] = low[node] = next++;
      stack.push(node);
      onStack[node] = true;
      path.push([node, edges(node), 0]);
    };
    enter(root);
    while (path.length) {
      const frame = path.at(-1);
      const [node, to] = frame;
      if (frame[2] < to.length) {
        const other = to[frame[2]++];
        if (index[other] === undefined) {
          enter(other);
        } else if (onStack[other]) {
          low[node] = Math.min(low[node], index[other]);
        }
        continue;
      }
      path.pop();
      if (path.length) {
        const [parent] = path.at(-1);
        low[parent] = Math.min(low[parent], low[node]);
      }
      if (low[node] === index[node]) {
        const members = stack.splice(stack.lastIndexOf(node));
        members.forEach(member => (onStack[member] = false));
        found.push(members);
      }
    }
  }
  return found;
}

/**
 * The units of a function, each after those of its own it reads: { id, fnId, rules, writes, isDynamic, own }.
 * `writes` has the slotKeys it can write, but for the parameters that a call whose callee only a value tells (`isDynamic`)
 * gives. `own` has the slotKeys that
 * the rules of a unit both read and write, empty for one that does not read what it says.
 */
export function unitsOf(fn, context) {
  const slots = [...Map.groupBy(rulesOf(fn, context), ({ key }) => key)].map(([key, rules]) => ({
    key,
    rules,
    reads: new Set(rules.flatMap(({ reads }) => reads)),
    writes: new Set(rules.flatMap(({ writes }) => writes)),
  }));
  const writers = new Map();
  slots.forEach(({ writes }, i) =>
    writes.forEach(key => (writers.has(key) ? writers.get(key).push(i) : writers.set(key, [i]))),
  );
  return components(slots.length, i => [...slots[i].reads].flatMap(key => writers.get(key) ?? [])).map(members => {
    const parts = members.sort((a, b) => a - b).map(i => slots[i]);
    const reads = new Set(parts.flatMap(part => [...part.reads]));
    return {
      id: `${fn.id}\u0001${parts[0].key.replace('\u0000', ' ')}`,
      fnId: fn.id,
      rules: parts.flatMap(({ rules }) => rules),
      writes: new Set(parts.flatMap(part => [...part.writes])),
      isDynamic: parts.some(({ key }) => key.startsWith('call:')),
      own: new Set(parts.flatMap(part => [...part.writes]).filter(key => reads.has(key))),
    };
  });
}
