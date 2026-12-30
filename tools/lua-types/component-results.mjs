// What the methods of a component return by its own Lua file: the type of `inst.components.rider:IsRiding()` where no TS
// class declares it.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { indexDeclarations } from './declarations.mjs';

/**
 * How many component files a result is followed through: rider.lua's own methods call those of other components, whose
 * files call others in turn, and some call back. A fixed depth ends that at the same place whichever file is typed
 * first, where stopping at a file that is being solved would make its types depend on the order.
 */
export const COMPONENT_DEPTH = 2;

const files = new Map();
const results = new Map();

/** The methods of a component by name, and the declarations of its file. */
function componentMethods(sourceRoot, component) {
  const path = join(sourceRoot, `components/${component}.lua`);
  if (!files.has(path)) {
    const methods = new Map();
    let functions = [];
    if (/^\w+$/.test(component) && existsSync(path)) {
      ({ functions } = indexDeclarations(`components/${component}.lua`, readFileSync(path, 'utf8'), { sourceRoot }));
      for (const fn of functions) {
        // `function Rider:IsRiding()`, or `function self:IsRiding()` and `self.IsRiding = function` in a constructor.
        const name = /^\w+[:.](\w+)$/.exec(fn.name ?? '')?.[1];
        if (name) {
          // Of two definitions of a name, one of which a condition picks, neither is the method's.
          methods.set(name, methods.has(name) ? null : fn.id);
        }
      }
    }
    files.set(path, { methods, functions });
  }
  return files.get(path);
}

/**
 * The type text of what a component's method returns at `position`; undefined for a method the file does not define and
 * a value its code leaves unknown, or gives only as nil, as a field that other files set (`return self.target`). A
 * function or a table with fields is left out too: another file cannot call the one, and OnSave fills the other later.
 */
export function componentResult(sourceRoot, component, method, position, { depth, slotType }) {
  if (depth < 1) {
    return undefined;
  }
  const { methods, functions } = componentMethods(sourceRoot, component);
  const id = methods.get(method);
  if (!id) {
    return undefined;
  }
  const key = `${sourceRoot}\0${id}\0${position}\0${depth}`;
  if (!results.has(key)) {
    const slot = { kind: 'result', id, key: position };
    results.set(key, slotType(functions, slot, { sourceRoot, componentDepth: depth - 1 }));
  }
  const type = results.get(key);
  return type && !['unknown', 'undefined'].includes(type) && !/function|netvar:|\{/.test(type) ? type : undefined;
}
