import { componentClass, componentRead, isOpaqueAlias } from './ts-components.mjs';

/** The members of a type's text: those of its outermost union, so that `Map<string | number, X>` is one. */
export function typeParts(text) {
  const parts = [];
  let depth = 0;
  let quote;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === '\\') {
        i++;
      } else if (char === quote) {
        quote = undefined;
      }
    } else if (['"', "'", '`'].includes(char)) {
      quote = char;
    } else if (char === '=' && text[i + 1] === '>') {
      // The union after an arrow is what the function returns.
      if (depth === 0) {
        return [...parts, text.slice(start).trim()];
      }
      i++;
    } else if ('([{<'.includes(char)) {
      depth++;
    } else if (')]}>'.includes(char)) {
      depth--;
    } else if (char === '|' && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  return [...parts, text.slice(start).trim()].filter(Boolean);
}

/**
 * The types in a text of TS or of a `// State:` hint, with Lua's nil as `undefined` and without units. Undefined when
 * one of them is unknown.
 */
export function knownTypes(text, optional = false) {
  const parts = typeParts(text).map(type => (type === 'nil' ? 'undefined' : type.replace(/^number \(.*\)$/, 'number')));
  const types = [...new Set(optional ? [...parts, 'undefined'] : parts)];
  return types.includes('unknown') ? undefined : types;
}

/** The fact of a type that the TS class of a component declares, without `types` when an alias hides what it holds. */
export function declaredTypes(className, text, optional) {
  const types = knownTypes(text, optional);
  const isOpaque = className && types?.some(type => isOpaqueAlias(className, type));
  return { typeSource: 'ts', types: isOpaque ? undefined : types };
}

/**
 * What a retained field holds: `types`, whose `null` and `undefined` are how TS writes its nil, and `typeSource`, where
 * they come from. The first source that says anything answers, also when its type is unknown, which leaves `types` out:
 * - `mapping`: the state-api.mjs entry of the field.
 * - `ts`: its declaration in the ported class.
 * - `lua`: what the scripts assign to it, which does not say that nothing else is.
 */
export function fieldTypes({ component, name, mapped, declared, optional, lua }) {
  if (mapped) {
    return { typeSource: 'mapping', types: knownTypes(mapped) };
  }
  if (declared) {
    const className = component && componentClass(component)?.className;
    // A public field resolves the unions it names.
    const read = className && componentRead(className, name);
    return declaredTypes(className, read ? read.types.join(' | ') : declared, !read && optional);
  }
  return lua && lua !== 'unknown' ? { typeSource: 'lua', types: knownTypes(lua) } : {};
}

const FALSY = new Set(['undefined', 'null', 'false']);

/** The types of an analysed value: those of a field, else of a call, a parameter, a constant or an entity. */
export function typesOfValue(value) {
  if (value?.types || value?.typeSource) {
    return value.types;
  }
  const known = value?.valueType ?? value?.tsType ?? value?.luaType;
  if (known !== undefined) {
    return knownTypes(known);
  }
  return ['EntityScript', 'component', 'Task', 'sg'].includes(value?.receiver)
    ? [value.receiver, 'undefined']
    : undefined;
}

/** The types of several values together, or undefined when those of one are not known. */
export function unionTypes(lists) {
  if (lists.includes(undefined)) {
    return undefined;
  }
  const types = [...new Set(lists.flat())];
  return types.includes('boolean') ? types.filter(type => type !== 'true' && type !== 'false') : types;
}

/** The types of `left and right` or `left or right`: one side's own value, which is never made a boolean. */
export function logicalTypes(operator, left, right) {
  if (operator === 'and') {
    // Nil or false stops it, whatever else the left side may be.
    const stops = left ? left.flatMap(type => (type === 'boolean' ? 'false' : FALSY.has(type) ? type : [])) : undefined;
    return unionTypes([stops ?? ['false', 'undefined'], right]);
  }
  const kept = left?.flatMap(type => (type === 'boolean' ? 'true' : FALSY.has(type) ? [] : type));
  return unionTypes([kept, right]);
}

/**
 * Whether a JS condition on a value of these types is written as Lua's: by a test for nil where 0 or "" is possible,
 * else by the value itself. A type parameter or an indexed type does not say what it holds.
 */
export const isTestable = types =>
  types !== undefined && !types.some(type => /^(?:T(?:[A-Z]\w*)?|any|unknown|void)$|\[["']/.test(type));

const KINDS = [
  ['boolean', /^(?:boolean|true|false)$/],
  ['number', /^-?\d|^number$/],
  ['string', /^(?:string$|["'`])/],
  ['nil', /^(?:undefined|null)$/],
  ['object', /^(?:EntityScript|component|Task|sg|table|function|Vector3)(?:$|\()|^\{/],
];
const kindOfType = type => KINDS.find(([, pattern]) => pattern.test(type))?.[0];

/**
 * Whether a value of the types `given` may be one that `wanted` takes. Only what cannot fit is refused: a type that
 * neither list spells out, such as an alias, may be anything, and so may an unknown one.
 */
export function mayAccept(wanted, given) {
  const taken = wanted?.map(kindOfType);
  const passed = given?.filter(type => kindOfType(type) !== 'nil').map(kindOfType);
  if (!taken || !given || taken.includes(undefined) || passed.includes(undefined)) {
    return true;
  }
  return passed.length ? passed.some(kind => taken.includes(kind)) : taken.includes('nil');
}

/** Whether a value of the types `given` is null where `wanted` takes only undefined for nil. */
export const needsUndefined = (wanted, given) =>
  !!given?.includes('null') && !!wanted?.includes('undefined') && !wanted.includes('null');

/** Whether a value of these types is only ever a boolean or nil. */
export const isBooleanOrNil = types =>
  types !== undefined && types.every(type => type === 'boolean' || type === 'true' || FALSY.has(type));
