// One walk of a function: its calls, assignments, field writes and returns (`fn.flow`, which collectFlow in flow.mjs
// compiled from its AST once) evaluated against what the solver knows now, as facts (facts.mjs) about the slots they
// give a value to. The walk reads the solver only through `context`, which records what it read, so the solver knows
// which walks a change of a slot affects; it writes nothing itself.
//
// A slot is named by a target string:
//   p|<function id>|<index>  a parameter's value on entry   r|<function id>|<index>  a return value
//   v|<function id>|<key>|<n> version n of a local, or of a parameter the function assigns (key `#<index>`)
//   f|<owner>.<name>          a field
//
// `context` gives:
//   read(kind, id, key, versions)
//                         the type of a parameter, local or result ('param' | 'local' | 'result') at the given
//                         versions (versions.mjs; all without), undefined without evidence yet
//   readHeld(kind, …)     the same for a value put in a table: not the fields that only its uses give it, which would come
//                         back to the same uses through a loop over the table as evidence.
//   field(key)            the type of a field, undefined without evidence yet; isList(key) whether its uses make a list
//   otherWrites(key, node) what a field holds by its writes other than the walking function's at `node`
//   settled               whether a slot without evidence is unknown (true) or pending (false)
//   paramCount(id)        how many parameters a function declares, 0 for one the solver does not know
//   method(file, name)    the function of a component method; functionAt(`<file>:<line>`) of a function value
//   globalResult(name)    what calling a global of another file returns; constantType(path) the type of a constant
//   componentResult(component, method, position)
//                         what a method of another file's component returns by its Lua (component-results.mjs)
//   constraint(target)    what the uses of a slot require of it, undefined for nothing
//   narrowable(desc)      the targets a constraint on the value of `desc` narrows: the versions of a parameter or local
//                         that reach the read; none for any other value
import { unionParts } from '../lua-extractor/return-types.mjs';

import { NETVAR_VALUES } from './builtins.mjs';
import { typing, useType } from './uses.mjs';
import { declaredType, sameType, tableOf, typeOf, typeText, union, without } from './types.mjs';

/** A reference to a slot without evidence yet: its value gives no fact until the solution settles. */
const PENDING = Symbol('pending');

const unknown = () => typeOf('unknown');
/** The kinds one side of `a - b` or `x > 0` passes to the other. */
const PLAIN = new Set(['number', 'Vector3', 'string']);
/** The types of entities: the runtime's, the project's and the instance classes of its prefabs. */
const ENTITY = /^(EntityScript|PrefabInstance|\w*Entity|\w+Instance)$/;
/** The kinds a field passes to what is written to it. */
const HELD = new Set([...PLAIN, 'boolean', 'EntityScript']);
/** What is known of a value, without nil and unknown, where all of it is of the given kinds. */
function known(value, kinds) {
  const kind = value && value !== PENDING ? without(value, 'nil', 'unknown') : undefined;
  return kind?.atoms.length && kind.atoms.every(atom => kinds.has(atom)) ? kind : undefined;
}

/** The slot a target string names, as [kind, id, key]. */
export function parseTarget(target) {
  const [kind, ...rest] = target.split('|');
  if (kind === 'f') {
    return ['field', rest.join('|')];
  }
  if (kind === 'v') {
    const [id, key, version] = rest;
    return ['version', id, key, Number(version)];
  }
  const key = rest.pop();
  return [{ p: 'param', r: 'result' }[kind], rest.join('|'), Number(key)];
}

/** The value `type` has where a condition narrowed it (versions.mjs): no nil, no falsy value, or one Lua type. */
function narrowType(type, narrow) {
  if (!narrow || !type || type === PENDING) {
    return type;
  }
  if (narrow === 'nonnil' || narrow === 'truthy') {
    const kept = without(type, ...(narrow === 'truthy' ? ['nil', 'false'] : ['nil']));
    // A value that can only be nil there says nothing of the branch.
    return kept.atoms.length ? kept : type;
  }
  const luaType = narrow.slice('type:'.length);
  if (['string', 'number', 'boolean'].includes(luaType)) {
    return declaredType(luaType);
  }
  const isTable = atom => atom === '{}' || atom === 'Vector3' || atom === 'EntityScript' || atom.endsWith('[]');
  const matches = { function: atom => atom.startsWith('function@'), table: isTable }[luaType];
  const kept = matches && type.atoms.filter(atom => matches(atom) || atom === 'unknown');
  return kept?.length ? { ...type, atoms: kept, ...(kept.includes('{}') ? {} : { shape: undefined }) } : type;
}

/** The type a descriptor of flow.mjs has now: a type, undefined for a value without evidence, or PENDING. */
export function evaluate(desc, context) {
  const reference = type => type ?? (context.settled ? unknown() : PENDING);
  const ofEach = descs => {
    const values = descs.map(value => evaluate(value, context));
    return values.includes(PENDING) ? PENDING : values;
  };
  if (!desc) {
    return undefined;
  }
  if (desc.atom) {
    return typeOf(desc.atom);
  }
  if (desc.declared) {
    return declaredType(desc.declared);
  }
  if (desc.constant) {
    const type = context.constantType?.(desc.constant);
    return ['number', 'string', 'boolean', 'number[]', 'string[]'].includes(type) ? declaredType(type) : undefined;
  }
  if (desc.arithmetic) {
    // A vector stays a vector when added, scaled or negated; numbers give a number, and so do `%` and `^`. In a sum or
    // difference an operand of no known type is of the kind of the other (`count + 1`). A product is a number where
    // its left operand can be one (`math.random() * PI`); with a left operand of no known type (`dir * radius`) it has
    // none, as it scales a vector by a number too. A quotient of operands of no known type is a ratio
    // (`self.current / self.max`), as DST divides a vector only where it is known to be one.
    const operands = ofEach(desc.arithmetic);
    if (operands === PENDING) {
      return PENDING;
    }
    const known = type => type && !type.atoms.includes('unknown');
    const vector = operands.some(type => type?.atoms.includes('Vector3'));
    const numeric = ['%', '^'].includes(desc.operator);
    const sum = ['+', '-'].includes(desc.operator) && operands.length === 2;
    const number =
      numeric ||
      (sum
        ? operands.some(type => type?.atoms.includes('number')) &&
          operands.every(type => !known(type) || type.atoms.some(atom => atom !== 'Vector3'))
        : (desc.operator === '/' || Boolean(operands[0]?.atoms.includes('number'))) &&
          operands.every(type => !known(type) || type.atoms.some(atom => atom !== 'Vector3')));
    if (!vector && !number) {
      return undefined;
    }
    return declaredType([...(number ? ['number'] : []), ...(vector ? ['Vector3'] : [])].join(' | '));
  }
  if (desc.vectorMethod) {
    const receiver = evaluate(desc.vectorMethod[0], context);
    if (receiver === PENDING) {
      return PENDING;
    }
    const vector = receiver && without(receiver, 'nil');
    return vector?.atoms.length === 1 && vector.atoms[0] === 'Vector3' ? declaredType(desc.vectorMethod[1]) : undefined;
  }
  if (desc.entityMethod) {
    const receiver = evaluate(desc.entityMethod[0], context);
    if (receiver === PENDING) {
      return PENDING;
    }
    const entity = receiver && without(receiver, 'nil');
    return entity?.atoms.length && entity.atoms.every(atom => ENTITY.test(atom))
      ? declaredType(desc.entityMethod[1])
      : undefined;
  }
  if (desc.netValue) {
    const variable = evaluate(desc.netValue, context);
    if (variable === PENDING) {
      return PENDING;
    }
    const [only, ...rest] = (variable?.atoms ?? []).filter(atom => atom.startsWith('netvar:'));
    return only && !rest.length ? declaredType(NETVAR_VALUES.get(only.slice('netvar:'.length))) : undefined;
  }
  if (desc.field) {
    const key = desc.field.join('.');
    const type = context.field(key);
    // A field its uses make a list, which the writes leave unknown or an empty table: a list of unknown elements, and
    // nil where a write clears it (`self.list = nil`).
    const held = type && without(type, 'nil');
    const isList = context.isList(key) && held && ['{}', 'unknown'].includes(typeText(held));
    return isList
      ? type.atoms.includes('nil')
        ? union(declaredType('(unknown)[]'), typeOf('nil'))
        : declaredType('(unknown)[]')
      : reference(type);
  }
  if (desc.global) {
    const type = context.globalResult?.(desc.global);
    return type ? declaredType(type) : undefined;
  }
  if (desc.componentResult) {
    const type = context.componentResult?.(...desc.componentResult);
    return type ? unionParts(type).map(declaredType).reduce(union) : undefined;
  }
  if (desc.param) {
    return narrowType(reference(context.read('param', ...desc.param, desc.versions)), desc.narrow);
  }
  if (desc.local) {
    return narrowType(reference(context.read('local', ...desc.local, desc.versions)), desc.narrow);
  }
  if (desc.result) {
    return reference(context.read('result', ...desc.result));
  }
  if (desc.member) {
    const base = evaluate(desc.member[0], context);
    if (base === PENDING) {
      return PENDING;
    }
    const [, name] = desc.member;
    const field = base?.shape?.fields[name];
    // A field only some of the tables have can be nil.
    return field && base.shape.optional.includes(name) ? union(field, typeOf('nil')) : field;
  }
  if (desc.callResult) {
    const ids = targets(desc.callResult, context);
    if (!ids) {
      return PENDING;
    }
    const results = ids.map(id => context.read('result', id, 0));
    // Some of the functions have no result yet: the others give what is known.
    return results.some(Boolean)
      ? results.filter(Boolean).reduce(union)
      : ids.length
        ? reference(undefined)
        : undefined;
  }
  if (desc.table) {
    let isPending = false;
    const typeOfPart = part => {
      const type = evaluate(part, context);
      isPending ||= type === PENDING;
      return !type || type === PENDING ? unknown() : type;
    };
    const all = (parts = []) => parts.map(typeOfPart).reduce(union, undefined);
    const fields = Object.fromEntries(
      Object.entries(desc.table.fields).map(([name, part]) => [name, typeOfPart(part)]),
    );
    // An item without evidence yet is left out.
    const items = desc.table.items
      .map(part => evaluate(part, context))
      .reduce((into, item) => {
        isPending ||= item === PENDING;
        return item === PENDING ? into : union(into, item ?? unknown());
      }, undefined);
    const type = tableOf(fields, items, all(desc.table.keys), all(desc.table.values));
    // Code that takes a table out of a list and puts it back would keep a field that is unknown only so far.
    return isPending && !context.settled ? PENDING : type;
  }
  if (desc.or || desc.and) {
    const sides = ofEach(desc.or ?? desc.and);
    if (sides === PENDING) {
      return PENDING;
    }
    // A side of no known type is unknown, and the other side still adds what it can be (`x or 0`).
    const [left, right] = sides.map(side => side ?? unknown());
    if (desc.or) {
      // `a or b` is a when a is truthy: a's nil and false go to b.
      return union(without(left, 'nil', 'false'), right);
    }
    // `a and b` is b, or a's falsy value: nil, or false where a can be a boolean. A value of no known type can be nil.
    const falsy = [
      ...(left.atoms.includes('nil') || left.atoms.includes('unknown') ? ['nil'] : []),
      ...(left.atoms.some(atom => atom === 'boolean' || atom === 'false') ? ['false'] : []),
    ];
    return union(right, falsy.length ? typeOf(...falsy) : undefined);
  }
  const part = ['items', 'keys', 'values', 'element'].find(name => desc[name]);
  return part && partOf(desc, part, context);
}

/** A declared TS array's element type, such as FindEntities' `PrefabInstance[]`; undefined for any other atom. */
function elementAtom(atom) {
  const match = /^(?:\((.+)\)|(\w+))\[\]$/.exec(atom);
  return match ? (match[1] ?? match[2]) : undefined;
}

/**
 * What the table of a descriptor gives for a part of it: its items, keys or values as a loop takes them, or the element
 * under a computed key, which is nil where the table has no such key. That is what its type says and what the file puts
 * in it under computed keys, of which a table the file did not make, or that has a value of no known type, tells nothing.
 */
function partOf(desc, part, context) {
  const table = evaluate(desc[part], context);
  if (table === PENDING) {
    return PENDING;
  }
  const isWritten = Boolean(desc.content || desc.also);
  let own;
  for (const atom of table?.atoms ?? ['unknown']) {
    const element = elementAtom(atom);
    if (atom === 'nil' || atom === '{}' || (isWritten && element === 'unknown')) {
      continue;
    }
    // Not the keys of an array: Lua may key the same table by its elements too (`ents[ents[i]] = true`).
    if (element === undefined || part === 'keys') {
      // What a loop takes from a value that is a table or something unknown is what the table has.
      if (table?.shape && part !== 'element') {
        continue;
      }
      return undefined;
    }
    own = union(own, declaredType(element));
  }
  const { shape } = table;
  if (shape?.wide) {
    return undefined;
  }
  const key = part === 'element' && desc.key ? evaluate(desc.key, context) : undefined;
  const only = key && key !== PENDING && key.atoms.length === 1 ? key.atoms[0] : undefined;
  if (shape && part === 'keys') {
    own = union(
      Object.keys(shape.fields).length ? typeOf('string') : undefined,
      union(shape.keys, shape.items && typeOf('number')),
    );
  } else if (shape && part === 'items') {
    own = union(own, shape.items);
  } else if (shape?.items && desc.literal && without(shape.items, 'nil').atoms.length > 1) {
    // `offset[1]` of `{ x, y, false }`: which of the kinds is there its position says.
    return undefined;
  } else if (shape) {
    const named = only === 'number' ? [] : Object.values(shape.fields);
    own = named.reduce(union, union(own, union(shape.values, only === 'string' ? undefined : shape.items)));
  }
  // `parts = { ring = false, box = false }`, `parts[name] = x`: the values it was made with say what x is.
  const isPlain = known(own, new Set(['number', 'string', 'boolean']))?.atoms.length === 1;
  const added = value =>
    isPlain && value?.atoms.includes('unknown') ? without(value, 'unknown') : (value ?? unknown());
  let type = own;
  if (desc.content) {
    const content = context.field(`${desc.content}.${part === 'keys' ? '[key]' : '[]'}`);
    if (!content && !context.settled) {
      return PENDING;
    }
    type = union(type, isPlain && !content ? undefined : added(content));
  }
  for (const pair of desc.also ?? []) {
    const value = evaluate(pair[part === 'keys' ? 0 : 1] ?? (part === 'keys' ? { atom: 'number' } : null), context);
    if (value === PENDING) {
      return PENDING;
    }
    type = union(type, isPlain && !value ? undefined : added(value));
  }
  if (!type || part !== 'element') {
    // A loop never gives nil.
    return isWritten && type ? without(type, 'nil') : type;
  }
  return desc.present ? without(type, 'nil') : union(type, typeOf('nil'));
}

/**
 * The functions a callee can be: its function value, the functions its slot held, or a component method; null while
 * the slot has no evidence.
 */
function targets(callee, context) {
  if (callee.method) {
    const id = context.method(...callee.method);
    return id ? [id] : [];
  }
  if (callee.fn) {
    return [callee.fn];
  }
  const type = evaluate(callee, context);
  if (type === PENDING) {
    return null;
  }
  return (type?.atoms ?? [])
    .filter(atom => atom.startsWith('function@'))
    .map(atom => context.functionAt(atom.slice('function@'.length)))
    .filter(Boolean);
}

/**
 * The facts one walk of `fn` gives: [{ node, target, kind, index, type }]. A value that reads a slot without evidence
 * gives none while the solution is not settled; one without a type is unknown.
 */
export function walkFunction(fn, context) {
  const facts = [];
  const emit = (node, target, index, value) => {
    if (value !== PENDING) {
      facts.push({ node, target, kind: 'candidate', index, type: value ?? unknown() });
    }
  };
  const flow = fn.flow ?? { calls: [], assigns: [], returns: [], fields: [], uses: [] };
  // What a use requires of a value, sent back to the versions of the parameter or local it reads; what the field of a
  // table must be, `data.position`, to the table as a table with that field. `need()` gives the requirement.
  const send = (node, index, desc, need) => {
    // What a sum or difference must be, both operands must be; what a product or quotient must be, the value it scales
    // (vector3.lua takes the vector first). Either side of `a or b` and the last of `a and b` give the value.
    if (desc?.arithmetic) {
      const [left, right] = desc.arithmetic;
      send(node, `${index}<`, left, need);
      if (right && ['+', '-'].includes(desc.operator)) {
        send(node, `${index}>`, right, need);
      }
      return;
    }
    // `target or inst`: either side; `x or 0` a default, which the uses of the two sides relate (uses.mjs).
    if (desc?.or) {
      const literal = side => !side || side.table || ['nil', 'boolean', 'number', 'string'].includes(side.atom);
      if (!desc.or.some(literal)) {
        desc.or.forEach((side, i) => send(node, `${index}|${i}`, side, need));
      }
      return;
    }
    if (desc?.and) {
      send(node, `${index}&`, desc.and[1], need);
      return;
    }
    const names = [];
    while (desc?.member) {
      names.unshift(desc.member[1]);
      desc = desc.member[0];
    }
    const found = desc ? context.narrowable(desc) : [];
    let type = found.length ? need() : undefined;
    if (!type || type.atoms.includes('conflict')) {
      return;
    }
    // The field of a table takes what its uses type it as: `#data.names` a list, `-data.x` nothing.
    if (names.length) {
      type = typing(type);
    }
    for (const name of names.reverse()) {
      type = type && tableOf({ [name]: type });
    }
    if (type) {
      found.forEach(target => facts.push({ node, target, kind: 'constraint', index: `${index}:${target}`, type }));
    }
  };
  // What a slot's uses require, sent back to the value it holds.
  const require = (node, index, desc, from) => send(node, index, desc, () => context.constraint(from));
  flow.fields.forEach(({ field, value, isContent }, n) => {
    const key = field.join('.');
    const target = `f|${key}`;
    // A write that reads its own field, `self.x = self.x or y`, reads what the field's other writes give, nil for none:
    // what it gave itself before would hold up a value its later walks no longer give.
    const own = {
      ...context,
      field: read => (read === key ? (context.otherWrites(key, `field:${n}`) ?? typeOf('nil')) : context.field(read)),
    };
    emit(`field:${n}`, target, 0, evaluate(value, isContent ? { ...own, read: context.readHeld } : own));
    // A field of a class (`self.damage`) is one value: what is written to it is what the uses of the field require,
    // and of the kind its other writes give it (`self.damage = 0`), not its own, which would hold up whatever it was
    // first. The fields of the entities of a file (`inst.variation`) are those of all its prefabs, which differ.
    // What a table has under its computed keys may differ too.
    if (!field[0].endsWith(':entity') && !isContent) {
      require(`field:${n}`, 0, value, target);
      send(`field:${n}`, 1, value, () => known(context.otherWrites(key, `field:${n}`), HELD));
    }
  });
  flow.calls.forEach((call, n) => {
    for (const id of targets(call.callee, context) ?? []) {
      for (let i = 0; i < context.paramCount(id); i++) {
        // A final call to a known function gives the later arguments its next results.
        const desc =
          i < call.args.length
            ? call.args[i]
            : call.tail
              ? { result: [call.tail, i - call.args.length + 1] }
              : call.multi
                ? null
                : { atom: 'nil' };
        emit(`call:${n}`, `p|${id}|${i}`, i, evaluate(desc, context));
        // An argument is what the parameter's uses require.
        if (i < call.args.length) {
          require(`call:${n}`, `${id}:${i}`, desc, `p|${id}|${i}`);
        }
      }
    }
  });
  flow.assigns.forEach(({ key, value, version }, n) => {
    const target = `v|${fn.id}|${key}|${version}`;
    emit(`assign:${n}`, target, 0, evaluate(value, context));
    // An assignment's value is what the uses of its version require, a call's result too.
    require(`assign:${n}`, 0, value, target);
    const type = value?.result && context.constraint(target);
    if (type) {
      facts.push({
        node: `assign:${n}`,
        target: `r|${value.result[0]}|${value.result[1]}`,
        kind: 'constraint',
        index: 1,
        type,
      });
    }
  });
  const width = Math.max(0, ...flow.returns.map(({ values }) => values.length));
  flow.returns.forEach(({ values, tail, multi }, n) => {
    for (let i = 0; i < width; i++) {
      // A final call can give the later positions too: they are typed only from a known function's results.
      const last = values.length - 1;
      const desc =
        i < last || (i === last && !tail)
          ? values[i]
          : tail
            ? { result: [tail, i - last] }
            : multi
              ? null
              : { atom: 'nil' };
      emit(`return:${n}`, `r|${fn.id}|${i}`, i, evaluate(desc, context));
      // A returned value is what the uses of the result require.
      require(`return:${n}`, i, desc, `r|${fn.id}|${i}`);
    }
  });
  // What the code's own uses require (uses.mjs): `v:LengthSq()` a vector. The sides of `a - b` or `x > 0` are of one
  // kind: each is what the other's known values are, where those are numbers, vectors or strings, else what its uses
  // require.
  (flow.uses ?? []).forEach(({ desc, type, same }, n) => {
    if (desc) {
      send(`use:${n}`, 0, desc, () => useType(type));
      return;
    }
    same.forEach((side, i) => {
      const other = same[1 - i];
      send(`use:${n}`, i, side, () => {
        const value = evaluate(other, context);
        // What is known of it: `total` of `0` and a value of no known type is a number to compare with.
        const kind = known(value, PLAIN);
        if (kind) {
          return kind;
        }
        const required = context.narrowable(other).map(target => context.constraint(target));
        return required.length && required.every(type => type && sameType(type, required[0])) ? required[0] : undefined;
      });
    });
  });
  return facts;
}
