// Facts of the static solver: what one walk of a unit (units.mjs) says of a slot. A fact is keyed by the unit that
// produced it, the node it came from, the slot it is about, whether it is a candidate (a value the slot may hold) or a
// constraint (what a use requires of it), and its position among the values of the node (`local x, y, z = f()`).
//
// A walk replaces every fact its unit produced before, at once. A walk that finds the same facts schedules
// nothing, and an early guess that a later walk no longer makes is gone.
import { sameType, union } from './types.mjs';

/** The key of a fact: { producer, node, target, kind, index }. */
const factKey = ({ producer, node, target, kind, index = 0 }) => [producer, node, target, kind, index].join('\u0000');

/**
 * A store of facts. `slot(target, kind)` is the union of the facts about a slot, undefined while there is none
 * (pending). `replace(producer, facts)` swaps the producer's facts for `facts` ([{ node, target, kind, index, type }])
 * and returns the `target\0kind` keys with a changed fact, each with whether its candidate union or individual
 * constraints changed: what one producer alone made of a slot can change without its union.
 */
export function createFacts() {
  // producer → (fact key → fact)
  const byProducer = new Map();
  // `target\0kind` → (fact key → fact, with its producer)
  const bySlot = new Map();
  // `target\0kind` → the union of its facts
  const unions = new Map();

  const slotKey = (target, kind) => `${target}\u0000${kind}`;

  function recompute(key) {
    const facts = bySlot.get(key);
    const value = facts?.size
      ? [...facts.values()].reduce((into, fact) => union(into, fact.type), undefined)
      : undefined;
    // Readers intersect the individual constraints. Adding number to number | string narrows the intersection
    // without changing the union. Only slots with a changed fact reach recompute.
    const changed = key.endsWith('\u0000constraint') || !sameType(unions.get(key), value);
    if (value) {
      unions.set(key, value);
    } else {
      unions.delete(key);
    }
    return changed;
  }

  return {
    slot(target, kind = 'candidate') {
      return unions.get(slotKey(target, kind));
    },

    /** The union of the facts about a slot that another producer than `producer` made. */
    slotExcept(target, producer, kind = 'candidate') {
      const prefix = `${producer}\u0000`;
      const facts = bySlot.get(slotKey(target, kind)) ?? new Map();
      return [...facts]
        .filter(([key]) => !key.startsWith(prefix))
        .reduce((into, [, fact]) => union(into, fact.type), undefined);
    },

    /** The types of the facts about a slot, but those `producer` made. */
    typesOf(target, kind = 'candidate', producer = undefined) {
      const prefix = `${producer}\u0000`;
      const facts = bySlot.get(slotKey(target, kind)) ?? new Map();
      return [...facts]
        .filter(([key]) => producer === undefined || !key.startsWith(prefix))
        .map(([, fact]) => fact.type);
    },

    /** The facts about a slot: [{ producer, fnId, node, index, type }]. */
    factsAbout(target, kind = 'candidate') {
      return [...(bySlot.get(slotKey(target, kind))?.values() ?? [])];
    },

    /** The slots with facts, as [target, kind]. */
    slots() {
      return [...unions.keys()].map(key => key.split('\u0000'));
    },

    /** The facts a producer made, as given to replace. */
    factsOf(producer) {
      return [...(byProducer.get(producer)?.values() ?? [])];
    },

    replace(producer, facts) {
      const before = byProducer.get(producer) ?? new Map();
      const after = new Map();
      for (const fact of facts) {
        const key = factKey({ ...fact, producer });
        // Two facts of one walk with the same key merge.
        const old = after.get(key);
        after.set(key, old ? { ...fact, type: union(old.type, fact.type) } : fact);
      }
      const touched = new Set();
      for (const [key, fact] of before) {
        if (!after.has(key) || !sameType(after.get(key).type, fact.type)) {
          const slot = slotKey(fact.target, fact.kind);
          bySlot.get(slot)?.delete(key);
          touched.add(slot);
        }
      }
      for (const [key, fact] of after) {
        if (!before.has(key) || !sameType(before.get(key).type, fact.type)) {
          const slot = slotKey(fact.target, fact.kind);
          if (!bySlot.has(slot)) {
            bySlot.set(slot, new Map());
          }
          bySlot.get(slot).set(key, { ...fact, producer });
          touched.add(slot);
        }
      }
      if (after.size) {
        byProducer.set(producer, after);
      } else {
        byProducer.delete(producer);
      }
      return new Map([...touched].map(key => [key, recompute(key)]));
    },
  };
}
