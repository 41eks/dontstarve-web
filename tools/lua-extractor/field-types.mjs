import { componentClass, componentRead } from './ts-components.mjs';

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
    return { typeSource: 'ts', types: read ? knownTypes(read.types.join(' | ')) : knownTypes(declared, optional) };
  }
  return lua && lua !== 'unknown' ? { typeSource: 'lua', types: knownTypes(lua) } : {};
}
